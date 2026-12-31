#![windows_subsystem = "windows"]
use axum::{
    body::Body,
    extract::{Request, State},
    response::{IntoResponse, Response},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value as V};
use std::{
    collections::BTreeMap,
    fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
};
mod agent;
mod contract;
mod dashboard;
mod history;
mod project;
use project::*;
mod captions;
mod composition;
mod media;
mod portable;
mod sequence;
mod workflow;
type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
#[derive(Clone, Default)]
struct Project {
    manifest: Option<PathBuf>,
    name: String,
    video: PathBuf,
    template: Option<PathBuf>,
    hidden: bool,
    tracked: bool,
    history_stamp: Option<String>,
    rows: Vec<V>,
    state: V,
    fps: f64,
    duration: f64,
    event: V,
    live: V,
}
struct App {
    access: Mutex<agent::Access>,
    start: String,
    home: PathBuf,
    dir: PathBuf,
    host: String,
    token: String,
    cookie: String,
    db: Mutex<BTreeMap<String, Project>>,
    activate: Mutex<Option<(String, std::time::Instant)>>,
    jobs: Mutex<BTreeMap<String, media::Job>>,
}
fn id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
fn num(v: &V) -> R<f64> {
    Ok(v.as_f64().ok_or("缺少数字")?)
}
fn atomic(p: &Path, data: impl AsRef<[u8]>) -> R<()> {
    let tmp = p.with_extension(format!("{}.tmp", id()));
    fs::write(&tmp, data)?;
    fs::rename(tmp, p)?;
    Ok(())
}
fn ok(v: V) -> Response {
    Json(v).into_response()
}
fn err(code: u16, msg: &str) -> Response {
    Response::builder()
        .status(code)
        .header("Content-Type", "application/json")
        .body(Body::from(json!({"error":msg}).to_string()))
        .unwrap()
}
fn raw(t: &str, data: impl Into<Body>) -> Response {
    Response::builder()
        .header("Content-Type", t)
        .body(data.into())
        .unwrap()
}
fn open(p: &Path) -> R<Response> {
    fs::create_dir_all(p)?;
    Command::new("explorer.exe").arg(p).spawn()?;
    Ok(ok(json!({})))
}
async fn handle(State(s): State<Arc<App>>, req: Request) -> Response {
    let start = std::time::Instant::now();
    let method = req.method().clone();
    let log = if req.headers().contains_key("authorization")
        && req.uri().path().starts_with("/api/v1/")
    {
        contract::operation(req.uri().path(), method.as_str())
            .and_then(|v| v["operationId"].as_str())
    } else {
        None
    };
    let mut res = match route(s.clone(), req).await {
        Ok(r) => r,
        Err(e) => err(400, &e.to_string()),
    };
    if let Some(op) = log {
        s.access
            .lock()
            .unwrap()
            .record(op, method.as_str(), res.status().as_u16(), start)
    }
    for (k, v) in [
        ("cache-control", "no-store"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
    ] {
        res.headers_mut().insert(k, v.parse().unwrap());
    }
    res
}
async fn route(s: Arc<App>, req: Request) -> R<Response> {
    let path = req.uri().path().to_owned();
    let query = req.uri().query().unwrap_or("").to_owned();
    let headers = req.headers().clone();
    let h = |k: &str| headers.get(k).and_then(|v| v.to_str().ok()).unwrap_or("");
    if h("host") != s.host
        || (!h("origin").is_empty() && h("origin") != format!("http://{}", s.host))
    {
        return Ok(err(403, "拒绝跨站请求"));
    }
    let get = req.method() == "GET";
    if !get && req.method() != "POST" {
        return Ok(err(405, "仅支持 GET 和 POST"));
    }
    if get {
        if let Some(response) = agent::docs(&path)? {
            return Ok(response);
        }
    }
    if get && path == "/health" {
        return Ok(ok(
            json!({"app":"Cloudframe","version":env!("CARGO_PKG_VERSION")}),
        ));
    }
    if get && path == "/start" && req.uri().query() == Some(s.cookie.as_str()) {
        return Ok(Response::builder()
            .status(303)
            .header(
                "set-cookie",
                format!("yf2={}; HttpOnly; Path=/; SameSite=Strict", s.cookie),
            )
            .header("location", &s.start)
            .body(Body::empty())?);
    }
    let ui = !req.headers().contains_key("authorization")
        && !req.headers().contains_key("x-cloudframe-client")
        && h("cookie")
            .split("; ")
            .any(|c| c == format!("yf2={}", s.cookie));
    if !ui && h("authorization") != format!("Bearer {}", s.token) {
        return Ok(err(401, "需要本机令牌"));
    }
    if !ui && path != "/api/v1" {
        let Some(op) = contract::operation(&path, req.method().as_str()) else {
            return Ok(err(403, "仅限工作台或接口未开放"));
        };
        if !s.access.lock().unwrap().allows(op) {
            return Ok(err(403, "当前 Agent 权限不允许此操作"));
        }
    }
    if !ui && path == "/api/v1" && (!get || s.access.lock().unwrap().mode_off()) {
        return Ok(err(403, "Agent 已停用"));
    }

    if let Some(k) = path
        .strip_prefix("/media/")
        .and_then(|p| p.strip_suffix("/video"))
    {
        let file = s.db.lock().unwrap().get(k).ok_or("无此工程")?.playback();
        let range = h("range").to_owned();
        return media::video(file, &range).await;
    }
    if get && ui && path.starts_with("/media/") && path.ends_with("/asset") {
        let k = path.split('/').nth(2).ok_or("工程 ID")?;
        let params = axum::extract::Query::<BTreeMap<String, String>>::try_from_uri(req.uri())?;
        let file = {
            let db = s.db.lock().unwrap();
            let p = db.get(k).ok_or("工程不存在")?;
            let key = params.get("file").ok_or("缺少素材路径")?;
            if params.get("scope").is_some_and(|x| x == "user") {
                sequence::asset(&s.home.join("Library"), key)?
            } else if key == "@source" {
                p.video.clone()
            } else {
                sequence::asset(p.root(&s.home), key)?
            }
        };
        return media::video(file, h("range")).await;
    }
    let body: V = if get {
        V::Null
    } else {
        if !h("content-type").starts_with("application/json") {
            return Ok(err(415, "需要 JSON"));
        }
        serde_json::from_slice(&axum::body::to_bytes(req.into_body(), 52000000).await?)?
    };
    if ui && path == "/agent-settings" {
        return s.access.lock().unwrap().settings(&s.home, get, &body);
    }
    if !ui && !get {
        contract::validate(&path, &body)?;
    }
    tokio::task::spawn_blocking(move || dispatch(s, &path, get, ui, body, &query)).await?
}
fn load_publication(home: &Path, k: &str, p: &Project) -> R<V> {
    let path = p.file(home, k, "publication.json");
    let current: V = if path.exists() {
        serde_json::from_slice(&fs::read(&path)?)?
    } else {
        json!({"rev":0,"description":"","pinned":""})
    };
    Ok(current)
}
fn publication(
    home: &Path,
    k: &str,
    p: &mut Project,
    ui: bool,
    get: bool,
    body: &V,
) -> R<Response> {
    let current = load_publication(home, k, p)?;
    if get {
        return Ok(ok(current));
    }
    if current["rev"] != body["rev"] {
        return Ok(err(409, "文案已有更新，请先复制当前草稿，再重新载入"));
    }
    let mut next = current.clone();
    for key in ["description", "pinned"] {
        if let Some(val) = body.get(key) {
            let text = val.as_str().ok_or("文案必须为文本")?;
            if text.len() > 512000 {
                return Err("文案过长".into());
            }
            next[key] = json!(text)
        }
    }
    next["rev"] = json!(current["rev"].as_u64().ok_or("版本无效")? + 1);
    history::save(home, k, p, ui, "publication", &next, "编辑发布文案")?;
    Ok(ok(next))
}

fn listing(home: &Path, db: &BTreeMap<String, Project>, all: bool) -> V {
    json!(db
        .iter()
        .filter(|(_, p)| all || !p.hidden)
        .map(|(k, p)| {
            json!({
                "id": k,
                "name": p.name,
                "rev": p.state["rev"],
                "duration": p.length(&p.state),
                "fps": p.fps,
                "cues": p.rows.len(),
                "builtin": p.template.is_some(),
                "hidden": p.hidden,
                "updated": updated(home,k,p),
                "video": p.video,"manifest":p.manifest,"offline":!p.video.is_file(),
                "wave": p.file(home,k,"wave").exists(),
            })
        })
        .collect::<Vec<_>>())
}
fn home(s: &App, db: &BTreeMap<String, Project>) -> V {
    let mut cues = 0usize;
    let mut bytes = 0u64;
    let mut edits = 0usize;
    for (k, p) in db.iter() {
        cues += p.rows.len();
        if p.file(&s.home, k, "json").exists() {
            edits += 1
        }
        for ext in [
            "json",
            "bak",
            "publication.json",
            "publication.bak",
            "cues",
            "wave",
        ] {
            bytes += fs::metadata(p.file(&s.home, k, ext))
                .map(|m| m.len())
                .unwrap_or(0)
        }
    }
    let mut ex: Vec<(f64, String, u64)> = vec![];
    let mut dirs = std::collections::BTreeSet::from([s.home.join("Exports")]);
    dirs.extend(
        db.values()
            .filter(|p| !p.hidden)
            .map(|p| p.root(&s.home).join("Exports")),
    );
    for rd in dirs.into_iter().filter_map(|d| fs::read_dir(d).ok()) {
        for f in rd.flatten() {
            if let Ok(m) = f.metadata() {
                if m.is_file() {
                    let at = m
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs_f64())
                        .unwrap_or(0.);
                    ex.push((at, f.file_name().to_string_lossy().to_string(), m.len()))
                }
            }
        }
    }
    ex.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let exports: Vec<V> = ex
        .iter()
        .take(5)
        .map(|(at, name, size)| json!({"name":name,"size":size,"at":at}))
        .collect();
    json!({
        "projects": db.values().filter(|p| !p.hidden).count(),
        "hidden": db.values().filter(|p| p.hidden).count(),
        "cues": cues,
        "edits": edits,
        "bytes": bytes,
        "exports": exports,
        "exportsTotal": ex.len(),
        "api": format!("http://{}/api/v1", s.host),
        "dataDir": s.home,
        "tokenPath": s.home.join("agent.token"),
        "version": env!("CARGO_PKG_VERSION"),
    })
}
fn manage(s: &App, db: &mut BTreeMap<String, Project>, k: &str, op: &str, b: &V) -> R<Response> {
    let builtin = db.get(k).ok_or("未知工程")?.template.is_some();
    let mut ov = overrides(&s.home)?;
    match op {
        "rename" => {
            let raw = b["name"].as_str().ok_or("缺少名称")?;
            let name: String = raw.trim().chars().filter(|c| !c.is_control()).collect();
            let n = name.chars().count();
            if n == 0 || n > 80 {
                return Err("名称需为 1–80 个字符".into());
            }
            if !ov[k].is_object() {
                ov[k] = json!({});
            }
            if let Some(f) = &db[k].manifest {
                let mut m: V = serde_json::from_slice(&fs::read(f)?)?;
                m["name"] = json!(name);
                atomic(f, serde_json::to_vec_pretty(&m)?)?;
            } else {
                ov[k]["name"] = json!(name);
            }
            save_overrides(&s.home, &ov)?;
            db.get_mut(k).unwrap().name = name.clone();
            if !builtin {
                save_library(&s.home, db)?;
            }
            Ok(ok(json!({"id":k,"name":name})))
        }
        "delete" => {
            if media::busy_for(s, k) {
                return Ok(err(409, "正在导出，请先结束任务"));
            }
            if builtin {
                if !ov[k].is_object() {
                    ov[k] = json!({});
                }
                ov[k]["hidden"] = json!(true);
                save_overrides(&s.home, &ov)?;
                db.get_mut(k).unwrap().hidden = true;
                return Ok(ok(json!({"id":k,"hidden":true})));
            }
            db.remove(k);
            if ov
                .as_object_mut()
                .map(|m| m.remove(k).is_some())
                .unwrap_or(false)
            {
                save_overrides(&s.home, &ov)?;
            }
            save_library(&s.home, db)?;
            for ext in [
                "json",
                "bak",
                "publication.json",
                "publication.bak",
                "history.sqlite3",
                "history.sqlite3-journal",
                "wave",
                "cues",
            ] {
                let f = s.home.join(format!("{k}.{ext}"));
                if f.exists() {
                    fs::remove_file(&f)?;
                }
            }
            Ok(ok(json!({"id":k,"deleted":true})))
        }
        _ => {
            if ov[k].is_object() {
                if let Some(m) = ov[k].as_object_mut() {
                    m.remove("hidden");
                }
                if ov[k].as_object().map(|m| m.is_empty()).unwrap_or(false) {
                    ov.as_object_mut().unwrap().remove(k);
                }
                save_overrides(&s.home, &ov)?;
            }
            db.get_mut(k).unwrap().hidden = false;
            Ok(ok(json!({"id":k,"hidden":false})))
        }
    }
}
fn dispatch(s: Arc<App>, path: &str, get: bool, ui: bool, b: V, q: &str) -> R<Response> {
    if let Some((k, op)) = path
        .strip_prefix("/api/v1/projects/")
        .and_then(|x| x.split_once('/'))
    {
        if matches!(
            op,
            "timeline" | "batch" | "tracks" | "chapters" | "settings"
        ) {
            if get {
                let db = s.db.lock().unwrap();
                return Ok(ok(composition::snapshot(db.get(k).ok_or("工程不存在")?)));
            }
            if op != "batch" && b.get(op).is_none() {
                return Err("缺少对应字段".into());
            }
            return composition::edit(&s, k, ui, &b);
        }
    }
    if let Some(k) = path
        .strip_prefix("/api/v1/projects/")
        .and_then(|x| x.strip_suffix("/sequence"))
    {
        return if get {
            sequence::catalog(&s, k)
        } else {
            sequence::edit(&s, k, ui, &b)
        };
    }
    if ui && get && path == "/user-library" {
        return Ok(ok(json!({"assets":sequence::media_items(&s.home.join("Library"))})));
    }
    if ui && !get {
        if let Some(k) = path.strip_prefix("/api/v1/projects/").and_then(|x| x.strip_suffix("/transfer-media")) {
            return workflow::transfer(&s, k, &b);
        }
        if let Some(k) = path
            .strip_prefix("/api/v1/projects/")
            .and_then(|x| x.strip_suffix("/pick-media"))
        {
            let output=media::cmd("powershell.exe").args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;$d=New-Object Windows.Forms.OpenFileDialog;$d.Filter='Media|*.mp4;*.mov;*.m4v;*.png;*.jpg;*.jpeg;*.webp;*.mp3;*.wav;*.flac;*.m4a;*.aac';if($d.ShowDialog() -eq 'OK'){$d.FileName}"#]).output()?;
            let value = String::from_utf8(output.stdout)?;
            let file = value.trim().trim_start_matches('\u{feff}');
            if file.is_empty() {
                return Ok(ok(json!({})));
            }
            if b["scope"] == "user" {
                return workflow::user_import(&s.home, file);
            }
            return workflow::asset(&s, k, &json!({"path":file}));
        }
    }
    if let Some(response) = workflow::dispatch(&s, path, get, ui, &b)? {
        return Ok(response);
    }
    let html = "text/html; charset=utf-8";
    let text = "text/plain; charset=utf-8";
    match path {
        "/dashboard.css" => {
            return Ok(raw(
                "text/css; charset=utf-8",
                include_str!("../../src/dashboard.css"),
            ))
        }
        "/" | "/projects" => return Ok(raw(html, include_str!("../../src/projects.html"))),
        "/studio.js" => {
            return Ok(raw(
                "text/javascript; charset=utf-8",
                include_str!("../../dist/studio.js"),
            ))
        }
        "/worker.js" => {
            let mut r = raw(
                "text/javascript; charset=utf-8",
                include_str!("../../src/worker.js"),
            );
            r.headers_mut().insert(
                "content-security-policy",
                "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'".parse()?,
            );
            return Ok(r);
        }
        "/studio.css" => {
            return Ok(raw(
                "text/css; charset=utf-8",
                include_str!("../../src/studio.css"),
            ))
        }
        "/api/v1" => return Ok(raw(text, fs::read(s.dir.join("API.md"))?)),
        "/folder" if ui && !get => return open(&s.home),
        "/exports" if ui && !get => {
            let last = fs::read_to_string(s.home.join("last")).unwrap_or_default();
            let db = s.db.lock().unwrap();
            return open(
                &db.get(&last)
                    .map(|p| p.root(&s.home))
                    .unwrap_or(&s.home)
                    .join("Exports"),
            );
        }
        "/docs" if ui && !get => return open(&s.dir),
        "/open-project" if ui && !get => {
            let out=Command::new("powershell.exe").creation_flags(0x08000000).args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;$d=New-Object Windows.Forms.OpenFileDialog;$d.Filter='Cloudframe|*.cloudframe';if($d.ShowDialog() -eq 'OK'){$d.FileName}"#]).output()?;
            let path = String::from_utf8(out.stdout)?;
            let path = path.trim().trim_start_matches('\u{feff}');
            if path.is_empty() {
                return Ok(ok(json!({})));
            }
            let k = portable::register(&s.home, &mut s.db.lock().unwrap(), Path::new(path))?;
            return Ok(ok(json!({"id":k})));
        }
        "/import" if ui && !get => return media::import(&s),
        "/quit" if ui && !get => {
            if media::busy(&s) {
                return Ok(err(409, "请先结束导出"));
            }
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(220));
                std::process::exit(0)
            });
            return Ok(ok(json!({})));
        }
        _ => {}
    }
    if get {
        if let Some(k) = path
            .strip_prefix("/api/v1/projects/")
            .and_then(|x| x.strip_suffix("/thumbnail"))
        {
            return dashboard::thumbnail(&s, k, q);
        }
    }
    let mut b = b;
    if ui && !get && path.ends_with("/card-image") && b["path"].is_null() {
        let out=Command::new("powershell.exe").creation_flags(0x08000000).args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;$d=New-Object Windows.Forms.OpenFileDialog;$d.Filter='Images|*.jpg;*.jpeg;*.png;*.gif;*.webp;*.svg';if($d.ShowDialog() -eq 'OK'){$d.FileName}"#]).output()?;
        let path = String::from_utf8(out.stdout)?;
        let path = path.trim().trim_start_matches('\u{feff}');
        if path.is_empty() {
            return Ok(ok(json!({"cancelled":true})));
        }
        b["path"] = json!(path);
    }
    let mut db = s.db.lock().unwrap();
    if path == "/api/v1/projects" {
        return Ok(ok(listing(
            &s.home,
            &db,
            q.split('&').any(|x| x == "all=1"),
        )));
    }
    if path == "/api/v1/last" {
        let last = fs::read_to_string(s.home.join("last")).unwrap_or_default();
        return Ok(ok(
            json!({"id": if db.contains_key(&last) { last } else { String::new() }}),
        ));
    }
    if get && path == "/api/v1/dashboard" {
        return Ok(ok(dashboard::summary(&s.home, &db)?));
    }
    if path == "/api/v1/home" {
        return Ok(ok(home(&s, &db)));
    }
    if let Some(k) = path.strip_prefix("/edit/") {
        let p = db.get_mut(k).ok_or("未知工程")?;
        history::sync(&s.home, k, p)?;
        let p = &db[k];
        atomic(&s.home.join("last"), k)?;
        return Ok(raw(html, page(&s, k, p, listing(&s.home, &db, true))?));
    }
    if let Some(k) = path
        .strip_prefix("/media/")
        .and_then(|p| p.strip_suffix("/jp"))
    {
        return Ok(raw(
            text,
            srt(&db.get(k).ok_or("未知工程")?.rows, false, 0., 86400.),
        ));
    }
    let (k, op) = path
        .strip_prefix("/api/v1/projects/")
        .and_then(|v| v.split_once('/'))
        .ok_or("未知接口")?;
    if matches!(op, "rename" | "delete" | "restore") {
        if get || !ui {
            return Ok(err(403, "仅限工作台"));
        }
        return manage(&s, &mut db, k, op, &b);
    }
    let p = db.get_mut(k).ok_or("未知工程")?;
    if !get && op == "activate" {
        *s.activate.lock().unwrap() = Some((k.to_owned(), std::time::Instant::now()));
        return Ok(ok(json!({"queued":true})));
    }
    if !get && op == "export" {
        if b["rev"] != p.state["rev"] {
            return Ok(err(409, "剪辑版本冲突"));
        }
        return media::submit(&s, k, p, &b);
    }
    if op == "organize" && !get {
        return dashboard::organize(&s.home, k, p, &b);
    }
    if op == "history" || op.starts_with("history/") {
        return history::handle_history(&s, k, p, ui, op, get, &b);
    }
    if !p.tracked || (matches!(op, "poll" | "cards") && card_version(p) != p.history_stamp) {
        history::sync(&s.home, k, p)?;
    }
    let d = &p.state;
    let rev = &d["rev"];
    Ok(match (get, op) {
        (true, "state") => ok(d.clone()),
        (true, "preview-data") if ui => ok(json!({
            "rev":rev,
            "wave":fs::read_to_string(p.wave(&s.home,k)).unwrap_or_default(),
            "layers":composition::layers(&json!({"tracks":d["tracks"]}), true, true)
        })),
        (true, "cards") => ok(card_snapshot(p)?),
        (true, "card-images") if p.manifest.is_some() => {
            ok(json!({"version":card_version(p),"images":portable::references(p)?["creditImages"]}))
        }
        (false, "card-image") => portable::change_image(&s.home, k, p, &b, ui)?,
        (true, "wave") => {
            let f = p.wave(&s.home, k);
            let peaks: Vec<u8> = if f.exists() {
                let raw = STANDARD.decode(fs::read_to_string(&f)?.trim())?;
                let step = (raw.len() / 160).max(1);
                raw.chunks(step)
                    .take(160)
                    .map(|c| c.iter().copied().max().unwrap_or(0))
                    .collect()
            } else {
                vec![]
            };
            ok(json!({"peaks":peaks}))
        }
        (_, "publication") => publication(&s.home, k, p, ui, get, &b)?,
        (true, "motion") => ok(json!({"rev":rev,"layers":d["layers"],"code":d["code"]})),
        (true, "status") => {
            let mut live = p.live.clone();
            live["rev"] = rev.clone();
            ok(live)
        }
        (true, "srt") => raw(text, srt(&resolve(p, d)?, true, 0., 86400.)),
        (true, "cues") => ok(json!({"rev":rev,"cues":resolve(p,d)?})),
        (false, "poll") if ui => {
            p.live = json!({"time":b["time"],"playing":b["playing"],"gpu":b["gpu"],"cards":b["cards"],"cardVersion":b["cardVersion"],"draft":b["draft"],"updated":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs_f64()});
            ok(json!({"rev":rev,"event":p.event.take(),"cardVersion":card_version(p)}))
        }
        (false, "transport") => {
            if !matches!(b["action"].as_str(), Some("play" | "pause" | "seek")) {
                return Err("无效指令".into());
            }
            p.event = json!({"action":b["action"],"time":b["time"].as_f64().unwrap_or(0.).clamp(0.,p.length(&p.state))});
            ok(json!({"queued":true}))
        }
        (false, "exports") if ui => open(&p.root(&s.home).join("Exports"))?,
        (false, "render") if ui => media::render(&s, k, p, b)?,
        (false, "motion" | "state" | "cues") => {
            if b["rev"] != *rev {
                return Ok(err(409, "版本冲突，请先刷新"));
            }
            let mut next = d.clone();
            match op {
                "motion" => {
                    next["layers"] = b["layers"].clone();
                    next["code"] = json!(b["code"].as_str().unwrap_or(""))
                }
                "state" if ui => {
                    for field in ["edit", "code", "layers", "cut"] {
                        next[field] = b[field].clone()
                    }
                }
                "cues" => {
                    for r in b["changes"].as_array().ok_or("缺少 changes")? {
                        let i = r["id"]
                            .as_u64()
                            .filter(|n| *n > 0 && *n <= p.rows.len() as u64)
                            .ok_or("无效字幕序号")?
                            - 1;
                        if let Some(style) = r.get("style") {
                            if style.is_null() {
                                if let Some(m) = next["edit"]["fx"].as_object_mut() {
                                    m.remove(&i.to_string());
                                }
                            } else {
                                for (key, value) in style.as_object().ok_or("需要字幕样式对象")?
                                {
                                    let valid = match key.as_str() {
                                        "preset" => value.as_u64().is_some_and(|v| v < 5),
                                        "size" => (70.0..=155.0).contains(&num(value)?),
                                        "bottom" => (2.0..=75.0).contains(&num(value)?),
                                        "x" => (0.0..=100.0).contains(&num(value)?),
                                        "outMs" => (50.0..=600.0).contains(&num(value)?),
                                        "anim" => matches!(
                                            value.as_str(),
                                            Some("rise" | "glow" | "pop" | "none")
                                        ),
                                        "outFx" => matches!(
                                            value.as_str(),
                                            Some("fade" | "float" | "shrink" | "blur" | "none")
                                        ),
                                        "color" => value.as_str().is_some_and(|s| {
                                            s.len() == 7
                                                && s.starts_with('#')
                                                && s[1..].bytes().all(|v| v.is_ascii_hexdigit())
                                        }),
                                        _ => false,
                                    };
                                    if !valid {
                                        return Err("字幕样式参数不正确".into());
                                    }
                                    next["edit"]["fx"][i.to_string()][key] = value.clone();
                                }
                            }
                        }
                        for (key, field) in [("zh", "zh"), ("original", "edits"), ("ms", "times")] {
                            if let Some(x) = r.get(key) {
                                next["edit"][field][i.to_string()] = x.clone()
                            }
                        }
                    }
                }
                _ => return Ok(err(403, "仅限工作台")),
            }
            check(p, &next)?;
            next["rev"] = json!(rev.as_u64().unwrap() + 1);
            let label = match op {
                "cues" => format!("编辑字幕 · {} 条", b["changes"].as_array().unwrap().len()),
                _ if next["layers"] != d["layers"] || next["code"] != d["code"] => {
                    "编辑 Motion".into()
                }
                _ if next["cut"] != d["cut"] => "调整剪辑区间".into(),
                _ if next["edit"]["times"] != d["edit"]["times"] => "调整字幕时间".into(),
                _ if next["edit"]["edits"] != d["edit"]["edits"]
                    || next["edit"]["zh"] != d["edit"]["zh"] =>
                {
                    "编辑字幕".into()
                }
                _ => "调整特效与设置".into(),
            };
            history::save(&s.home, k, p, ui, op, &next, &label)?;
            ok(json!({"rev":p.state["rev"]}))
        }
        _ => err(404, "接口不存在"),
    })
}
fn run(base: &Path) -> R<()> {
    let test = std::env::args().any(|x| x == "--test");
    let home = base.join(if test { "Cloudframe/qa" } else { "Cloudframe" });
    let dir = std::env::current_exe()?.parent().unwrap().to_owned();
    fs::create_dir_all(&home)?;
    let host = format!("127.0.0.1:{}", if test { 18763 } else { 18762 });
    let listener = std::net::TcpListener::bind(&host)?;
    listener.set_nonblocking(true)?;
    // Migration is local and one-way. Never write to the previous installation.
    let legacy = base.join("YunframeStudio2");
    if !test && !home.join("migration-v5").exists() {
        if legacy.is_dir() {
            for entry in fs::read_dir(legacy)? {
                let entry = entry?;
                let dst = home.join(entry.file_name());
                if entry.file_type()?.is_file() && !dst.exists() {
                    fs::copy(entry.path(), dst)?;
                }
            }
        }
        let store = "EBWebView/Default/Local Storage/leveldb";
        let src = base.join("app.yunframe.studio").join(store);
        let dst = base.join("studio.tissue.cloudframe").join(store);
        if src.is_dir() && !dst.exists() {
            let stage = dst.with_file_name("leveldb-migration");
            fs::create_dir_all(&stage)?;
            for f in fs::read_dir(src)? {
                let f = f?;
                if f.file_type()?.is_file() && f.file_name() != "LOCK" {
                    fs::copy(f.path(), stage.join(f.file_name()))?;
                }
            }
            fs::rename(stage, dst)?;
        }
        atomic(&home.join("migration-v5"), "1")?;
    }
    let old = base.join("YunframeStudio");
    if !test && !home.join("migrated").exists() && old.exists() {
        for f in fs::read_dir(old)? {
            let f = f?.path();
            let name = f.file_name().unwrap().to_string_lossy();
            let dest = home.join(name.as_ref());
            if (name == "last"
                || matches!(
                    f.extension().and_then(|s| s.to_str()),
                    Some("json" | "wave" | "cues")
                ))
                && !dest.exists()
            {
                fs::copy(f, dest)?;
            }
        }
        atomic(&home.join("migrated"), "1")?
    }
    let tokenfile = home.join("agent.token");
    if !tokenfile.exists() {
        atomic(&tokenfile, format!("{}{}", id(), id()))?
    }
    let cookie = id();
    let url = format!("http://{host}/start?{cookie}");
    if test {
        atomic(&home.join("session"), &cookie)?
    }
    let mut projects = load(&home, &dir)?;
    let mut start = "/".to_string();
    if let Some(file) = std::env::args_os().skip(1).find(|v| v != "--test") {
        if file == "--agent" {
            start = "/#bot".into();
        } else {
            let k = portable::register(&home, &mut projects, &std::path::absolute(file)?)?;
            start = format!("/edit/{k}");
        }
    }
    let db = Mutex::new(projects);
    let app = Arc::new(App {
        access: Mutex::new(agent::Access::load(&home)?),
        start,
        dir,
        host,
        token: fs::read_to_string(tokenfile)?,
        home,
        cookie,
        db,
        activate: Mutex::default(),
        jobs: Mutex::default(),
    });
    let rt = tokio::runtime::Runtime::new()?;
    let s = app.clone();
    rt.spawn(async move {
        axum::serve(
            tokio::net::TcpListener::from_std(listener).unwrap(),
            Router::new().fallback(handle).with_state(s),
        )
        .await
        .unwrap()
    });
    if test {
        std::thread::park();
        return Ok(());
    }
    tauri::Builder::default()
        .setup(move |a| {
            tauri::WebviewWindowBuilder::new(a, "main", tauri::WebviewUrl::External(url.parse()?))
                .title("Cloudframe 0.9.0")
                .theme(Some(tauri::Theme::Dark))
                .inner_size(1440., 910.)
                .min_inner_size(1024., 720.)
                .maximized(true)
                .build()?;
            Ok(())
        })
        .on_window_event(move |_, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if media::busy(&app) {
                    api.prevent_close()
                }
            }
        })
        .run(tauri::generate_context!())?;
    Ok(())
}
fn main() {
    let base = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap());
    if let Err(e) = run(&base) {
        let _ = fs::write(base.join("Cloudframe/start-error.log"), e.to_string());
    }
}
