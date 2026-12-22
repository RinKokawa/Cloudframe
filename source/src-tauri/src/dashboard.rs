use super::*;
use rusqlite::{Connection, OpenFlags};
use std::time::UNIX_EPOCH;

fn activity(path: &Path) -> R<Vec<V>> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut stmt =
        db.prepare("SELECT id,stamp,actor,label,kind FROM versions ORDER BY id DESC LIMIT 12")?;
    let rows = stmt.query_map([], |r| {
        Ok(json!({
        "id":r.get::<_,i64>(0)?,
        "time":r.get::<_,i64>(1)?,
        "actor":r.get::<_,String>(2)?,
        "label":r.get::<_,String>(3)?,
        "kind":r.get::<_,String>(4)?
        }))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}
fn read_meta(path: &Path) -> R<V> {
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}
pub fn summary(home: &Path, db: &BTreeMap<String, Project>) -> R<V> {
    let ov = overrides(home)?;
    let mut data = json!({});
    for (k, p) in db.iter().filter(|(_, p)| !p.hidden) {
        let f = p.file(home, k, "history.sqlite3");
        let entries = activity(&f).unwrap_or_default();
        let meta = if let Some(m) = &p.manifest {
            read_meta(m).unwrap_or_default()
        } else {
            ov[k].clone()
        };
        let cards = p
            .manifest
            .as_ref()
            .and_then(|_| read_meta(p.template.as_ref()?).ok())
            .and_then(|v| v["creditSlots"].as_array().map(Vec::len));
        data[k] = json!({"status":meta["status"],"favorite":meta["favorite"],"entries":entries,"cards":cards,"layers":p.state["layers"].as_array().map(Vec::len),"historyBytes":fs::metadata(f).map(|m|m.len()).unwrap_or_default()});
    }
    Ok(data)
}
pub fn organize(home: &Path, k: &str, p: &Project, b: &V) -> R<Response> {
    let mut meta = if let Some(f) = &p.manifest {
        read_meta(f)?
    } else {
        overrides(home)?
    };
    let target = if p.manifest.is_some() {
        &mut meta
    } else {
        &mut meta[k]
    };
    if let Some(status) = b.get("status") {
        let label = status.as_str().ok_or("状态应为文字")?.trim();
        if label.chars().count() > 16 || label.chars().any(char::is_control) {
            return Err("状态最多 16 个字".into());
        }
        target["status"] = json!(label);
    }
    if let Some(fav) = b.get("favorite") {
        target["favorite"] = json!(fav.as_bool().ok_or("收藏标记无效")?);
    }
    if let Some(f) = &p.manifest {
        atomic(f, serde_json::to_vec_pretty(&meta)?)?
    } else {
        save_overrides(home, &meta)?
    }
    Ok(ok(json!({"ok":true})))
}
// Keep only a cover and the latest resume frame. Never hold the project lock during decoding.
pub fn thumbnail(s: &App, k: &str, q: &str) -> R<Response> {
    static DECODER: Mutex<()> = Mutex::new(());
    let (video, dir, duration) = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("未知工程")?;
        (p.video.clone(), p.root(&s.home).join("Cache"), p.duration)
    };
    let t = q
        .strip_prefix("t=")
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|t| t.is_finite() && *t >= 0.);
    if t.is_none() {
        if let Some(root) = dir.parent() {
            for (name, kind) in [("cover.jpg", "image/jpeg"), ("cover.png", "image/png")] {
                let f = root.join("Assets").join(name);
                if f.is_file()
                    && f.metadata()?.len() < 16 * 1024 * 1024
                    && f.canonicalize()?.starts_with(root.canonicalize()?)
                {
                    let bytes = fs::read(&f)?;
                    if bytes.starts_with(&[255, 216, 255]) || bytes.starts_with(&[137, 80, 78, 71])
                    {
                        return Ok(raw(kind, bytes));
                    }
                }
            }
        }
    }
    let pos = t
        .unwrap_or((duration * 0.1).min(90.))
        .min((duration - 0.25).max(0.));
    let stem = format!("{}-{}", k, if t.is_some() { "resume" } else { "cover" });
    let jpeg = dir.join(format!("{stem}.jpg"));
    let stamp = dir.join(format!("{stem}.stamp"));
    let info = fs::metadata(&video)?;
    let signature = format!(
        "{}-{}-{pos:.3}",
        info.len(),
        info.modified()?.duration_since(UNIX_EPOCH)?.as_nanos()
    );
    let _guard = DECODER.lock().unwrap();
    if fs::read_to_string(&stamp).ok().as_ref() == Some(&signature) {
        if let Ok(bytes) = fs::read(&jpeg) {
            if bytes.starts_with(&[255, 216, 255]) {
                return Ok(raw("image/jpeg", bytes));
            }
        }
    }
    let scaled = if t.is_some() {
        "scale=1120:630:force_original_aspect_ratio=decrease"
    } else {
        "scale=640:360:force_original_aspect_ratio=decrease"
    };
    let out = media::cmd("ffmpeg")
        .creation_flags(0x08000000)
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-threads",
            "2",
            "-ss",
            &format!("{pos:.3}"),
            "-i",
        ])
        .arg(&video)
        .args([
            "-frames:v",
            "1",
            "-an",
            "-vf",
            scaled,
            "-threads",
            "2",
            "-q:v",
            "3",
            "-f",
            "image2pipe",
            "-vcodec",
            "mjpeg",
            "pipe:1",
        ])
        .output()?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err("缩略图不可用".into());
    }
    if fs::create_dir_all(dir).is_ok() && atomic(&jpeg, &out.stdout).is_ok() {
        let _ = atomic(&stamp, signature);
    }
    Ok(raw("image/jpeg", out.stdout))
}
