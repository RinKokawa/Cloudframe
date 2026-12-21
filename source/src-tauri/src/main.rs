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
mod history;
mod project;
use project::*;
mod media;
type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
#[derive(Default)]
struct Project {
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
    home: PathBuf,
    dir: PathBuf,
    host: String,
    token: String,
    cookie: String,
    db: Mutex<BTreeMap<String, Project>>,
    jobs: Mutex<BTreeMap<String, media::Job>>,
}
fn id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
fn num(v: &V) -> R<f64> {
    Ok(v.as_f64().ok_or("缺少数字")?)
}
fn atomic(p: &Path, data: impl AsRef<[u8]>) -> R<()> {
    let tmp = p.with_extension("tmp");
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
    let mut res = match route(s, req).await {
        Ok(r) => r,
        Err(e) => err(400, &e.to_string()),
    };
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
    if path == "/health" {
        return Ok(ok(json!({"app":"Yunframe","version":"0.2.0"})));
    }
    if path == "/start" && req.uri().query() == Some(s.cookie.as_str()) {
        return Ok(Response::builder()
            .status(303)
            .header(
                "set-cookie",
                format!("yf2={}; HttpOnly; Path=/; SameSite=Strict", s.cookie),
            )
            .header("location", "/")
            .body(Body::empty())?);
    }
    let ui = h("cookie")
        .split("; ")
        .any(|c| c == format!("yf2={}", s.cookie));
    if !ui && h("authorization") != format!("Bearer {}", s.token) {
        return Ok(err(401, "需要本机令牌"));
    }
    let get = req.method() == "GET";
    if let Some(k) = path
        .strip_prefix("/media/")
        .and_then(|p| p.strip_suffix("/video"))
    {
        let file = s.db.lock().unwrap().get(k).ok_or("无此工程")?.video.clone();
        let range = h("range").to_owned();
        return media::video(file, &range).await;
    }
    let body: V = if get {
        V::Null
    } else {
        if !h("content-type").starts_with("application/json") {
            return Ok(err(415, "需要 JSON"));
        }
        serde_json::from_slice(&axum::body::to_bytes(req.into_body(), 16000000).await?)?
    };
    tokio::task::spawn_blocking(move || dispatch(s, &path, get, ui, body, &query)).await?
}
fn load_publication(home: &Path, k: &str) -> R<V> {
    let path = home.join(format!("{k}.publication.json"));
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
    let current = load_publication(home, k)?;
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
                "duration": p.duration,
                "fps": p.fps,
                "cues": p.rows.len(),
                "builtin": p.template.is_some(),
                "hidden": p.hidden,
                "updated": updated(home, k),
                "video": p.video,
                "wave": home.join(format!("{k}.wave")).exists(),
            })
        })
        .collect::<Vec<_>>())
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
            ov[k]["name"] = json!(name);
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
    let html = "text/html; charset=utf-8";
    let text = "text/plain; charset=utf-8";
    match path {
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
        "/docs" if ui && !get => return open(&s.dir),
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
        (true, "cards") => ok(card_snapshot(p)?),
        (true, "wave") => {
            let f = s.home.join(format!("{k}.wave"));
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
            p.event = json!({"action":b["action"],"time":b["time"].as_f64().unwrap_or(0.).clamp(0.,p.duration)});
            ok(json!({"queued":true}))
        }
        (false, "exports") if ui => open(&s.home.join("Exports"))?,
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
    let home = base.join(if test {
        "YunframeStudio2/qa"
    } else {
        "YunframeStudio2"
    });
    let dir = std::env::current_exe()?.parent().unwrap().to_owned();
    fs::create_dir_all(&home)?;
    let host = format!("127.0.0.1:{}", if test { 18763 } else { 18762 });
    let listener = std::net::TcpListener::bind(&host)?;
    listener.set_nonblocking(true)?;
    let old = base.join("YunframeStudio");
    if !home.join("migrated").exists() && old.exists() {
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
    let db = Mutex::new(load(&home, &dir)?);
    let app = Arc::new(App {
        dir,
        host,
        token: fs::read_to_string(tokenfile)?,
        home,
        cookie,
        db,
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
                .title("云帧 Studio 0.2")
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
        let _ = fs::write(base.join("YunframeStudio2/start-error.log"), e.to_string());
    }
}
