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
mod project;
use project::*;
mod media;
type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
#[derive(Default)]
struct Project {
    name: String,
    video: PathBuf,
    template: Option<PathBuf>,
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
    tokio::task::spawn_blocking(move || dispatch(s, &path, get, ui, body)).await?
}
fn dispatch(s: Arc<App>, path: &str, get: bool, ui: bool, b: V) -> R<Response> {
    let html = "text/html; charset=utf-8";
    let text = "text/plain; charset=utf-8";
    match path {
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
    let listing = || {
        json!(db
            .iter()
            .map(|(k, p)| json!({"id":k,"name":p.name,"rev":p.state["rev"]}))
            .collect::<Vec<_>>())
    };
    if path == "/api/v1/projects" {
        return Ok(ok(listing()));
    }
    if path == "/" {
        let last = fs::read_to_string(s.home.join("last")).unwrap_or_default();
        if db.is_empty() {
            return Ok(raw(html, include_str!("../../src/welcome.html")));
        }
        let k = if db.contains_key(&last) {
            &last
        } else if db.contains_key("bCBLdvLw7zI") {
            "bCBLdvLw7zI"
        } else {
            db.keys().next().unwrap()
        };
        return Ok(Response::builder()
            .status(302)
            .header("location", format!("/edit/{k}"))
            .body(Body::empty())?);
    }
    if let Some(k) = path.strip_prefix("/edit/") {
        let p = db.get(k).ok_or("未知工程")?;
        atomic(&s.home.join("last"), k)?;
        return Ok(raw(html, page(&s, k, p, listing())?));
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
    let p = db.get_mut(k).ok_or("未知工程")?;
    let d = &p.state;
    let rev = &d["rev"];
    Ok(match (get, op) {
        (true, "state") => ok(d.clone()),
        (true, "motion") => ok(json!({"rev":rev,"layers":d["layers"],"code":d["code"]})),
        (true, "status") => {
            let mut live = p.live.clone();
            live["rev"] = rev.clone();
            ok(live)
        }
        (true, "srt") => raw(text, srt(&resolve(p, d)?, true, 0., 86400.)),
        (true, "cues") => ok(json!({"rev":rev,"cues":resolve(p,d)?})),
        (false, "poll") if ui => {
            p.live = json!({"time":b["time"],"playing":b["playing"],"gpu":b["gpu"],"updated":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs_f64()});
            ok(json!({"rev":rev,"event":p.event.take()}))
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
            let file = s.home.join(format!("{k}.json"));
            if file.exists() {
                fs::copy(&file, file.with_extension("bak"))?;
            }
            atomic(&file, serde_json::to_vec(&next)?)?;
            p.state = next;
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
