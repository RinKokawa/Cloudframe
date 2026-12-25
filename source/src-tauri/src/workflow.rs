use super::*;

fn local(path: &str) -> R<&Path> {
    let p = Path::new(path);
    if !p.is_absolute()
        || !matches!(p.components().next(),Some(std::path::Component::Prefix(c)) if matches!(c.kind(),std::path::Prefix::Disk(_)))
        || path[2..].contains(':')
    {
        return Err("请使用本地盘符绝对路径".into());
    }
    Ok(p)
}
fn source(path: &str, extensions: &str) -> R<&'static str> {
    let file = local(path)?;
    let ext = file
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if !file.is_file() || !extensions.split_whitespace().any(|e| e == ext) {
        return Err("文件不存在或扩展名不支持".into());
    }
    Ok(match ext.as_str() {
        "mp4" | "mov" | "m4v" => "Videos",
        "wav" | "mp3" | "m4a" | "flac" | "aac" => "Audio",
        "srt" => "Subtitles",
        _ => "Images",
    })
}
fn create(s: &App, b: &V) -> R<Response> {
    let name = b["name"].as_str().ok_or("缺少工程名")?;
    if name.is_empty()
        || name.trim() != name
        || name.ends_with('.')
        || name.chars().count() > 100
        || name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
    {
        return Err("工程名无效".into());
    }
    let root = local(b["directory"].as_str().ok_or("缺少父目录")?)?;
    if !root.is_dir() {
        return Err("请选择已存在的父目录".into());
    }
    let dir = root.join(name);
    let sub = b["srt"].as_str();
    if let Some(path) = sub {
        source(path, "srt")?;
    }
    let video = b["video"].as_str();
    let mode = b["mode"].as_str().unwrap_or("video");
    let duration = b["duration"].as_f64().unwrap_or(10.);
    match (mode, video) {
        ("video", Some(path)) => {
            source(path, "mp4 mov m4v")?;
        }
        ("blank" | "motion", None) if (0.1..=600.).contains(&duration) => (),
        _ => return Err("video 需要视频路径，blank/motion 仅接受 0.1–600 秒底片".into()),
    }
    if let Err(e) = fs::create_dir(&dir) {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            return Ok(err(409, "同名目录已存在，请打开现有工程或换名"));
        }
        return Err(e.into());
    }
    let result = (|| -> R<Response> {
        if let Some(path) = video {
            return media::create(s, &dir, name, path, sub, path, &b["settings"]);
        }
        let relative = "Assets/Videos/background.mp4";
        let file = dir.join(relative);
        fs::create_dir_all(file.parent().unwrap())?;
        if !media::cmd("ffmpeg")
            .args([
                "-nostdin",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                &format!("color=black:s=1920x1080:r=30:d={duration}"),
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(&file)
            .status()?
            .success()
        {
            return Err("生成底片失败".into());
        }
        media::create(
            s,
            &dir,
            name,
            file.to_str().ok_or("路径编码")?,
            sub,
            relative,
            &b["settings"],
        )
    })();
    if result.is_err() {
        // Only discard our own empty directory or generated black clip.
        if video.is_none() {
            let _ = fs::remove_file(dir.join("Assets/Videos/background.mp4"));
            for d in ["Assets/Videos", "Assets"] {
                let _ = fs::remove_dir(dir.join(d));
            }
        }
        let _ = fs::remove_dir(&dir);
    }
    result
}
pub fn asset(s: &App, k: &str, b: &V) -> R<Response> {
    let path = b["path"].as_str().ok_or("缺少素材路径")?;
    let category = source(
        path,
        "mp4 mov m4v wav mp3 m4a flac aac jpg jpeg png webp gif srt",
    )?;
    let root = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("工程不存在")?;
        if p.manifest.is_none() {
            return Err("需要 .cloudframe 工程".into());
        }
        p.root(&s.home).to_owned()
    };
    copy_asset(&root, Path::new(path), category, false)
}

pub fn user_import(home: &Path, path: &str) -> R<Response> {
    let category = source(path, "mp4 mov m4v wav mp3 m4a flac aac jpg jpeg png webp gif")?;
    copy_asset(&home.join("Library"), Path::new(path), category, true)
}

// Both ends are managed roots. Never accept an arbitrary file path from the UI.
pub fn transfer(s: &App, k: &str, body: &V) -> R<Response> {
    let project = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("工程不存在")?;
        if p.manifest.is_none() {
            return Err("需要 .cloudframe 工程".into());
        }
        p.root(&s.home).to_owned()
    };
    let user = s.home.join("Library");
    let (from, to) = match body["to"].as_str() {
        Some("user") => (project, user),
        Some("project") => (user, project),
        _ => return Err("素材库目标无效".into()),
    };
    let key = body["asset"].as_str().ok_or("缺少素材")?;
    let file = sequence::asset(&from, key)?;
    let category = key.split('/').nth(1).ok_or("缺少素材类别")?;
    copy_asset(&to, &file, category, true)
}

fn copy_asset(root: &Path, path: &Path, category: &str, reuse: bool) -> R<Response> {
    let name = path.file_name().ok_or("文件名")?;
    let folder = root.join("Assets").join(category);
    fs::create_dir_all(&folder)?;
    if !folder.canonicalize()?.starts_with(root.canonicalize()?) {
        return Err("素材目录越界".into());
    }
    let file = folder.join(name);
    let mut input = fs::File::open(path)?;
    let mut output = match fs::File::create_new(&file) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            if reuse {
                use sha2::{Digest, Sha256};
                let hash = |path: &Path| -> R<_> {
                    let mut h = Sha256::new();
                    let mut file = fs::File::open(path)?;
                    let mut block = [0; 64 * 1024];
                    loop {
                        let size = std::io::Read::read(&mut file, &mut block)?;
                        if size == 0 {
                            break;
                        }
                        h.update(&block[..size]);
                    }
                    Ok(h.finalize())
                };
                let key = format!("Assets/{category}/{}", name.to_string_lossy());
                let existing = sequence::asset(root, &key)?;
                if hash(&existing)? == hash(path)? {
                    return Ok(ok(json!({"relative":key})));
                }
                return Ok(err(409, "目标库已有同名但内容不同的文件，请改名后再导入"));
            }
            return Ok(err(409, "素材已存在"))
        }
        Err(e) => return Err(e.into()),
    };
    if let Err(e) = std::io::copy(&mut input, &mut output) {
        drop(output);
        let _ = fs::remove_file(&file);
        return Err(e.into());
    }
    Ok(ok(
        json!({"path":file,"relative":format!("Assets/{category}/{}",name.to_string_lossy())}),
    ))
}
pub fn dispatch(s: &App, path: &str, get: bool, ui: bool, b: &V) -> R<Option<Response>> {
    let response = match (get, path) {
        (true, "/api/v1/capabilities") => ok(
            json!({"version":env!("CARGO_PKG_VERSION"),"access":s.access.lock().unwrap().mode(),"projectModes":["video","blank","motion"],"export":{"format":"mp4","resolution":"project","maxWidth":4096,"maxFps":120,"chapters":true,"multitrack":true,"subtitles":true,"motion":"workbench","cards":true,"legacyCards":false,"chat":false},"headless":false}),
        ),
        (false, "/api/v1/projects") => create(s, b)?,
        (false, "/api/v1/projects/open") => {
            let file = local(b["path"].as_str().ok_or("缺少工程路径")?)?;
            if !file.is_file() || file.extension().unwrap_or_default() != "cloudframe" {
                return Err("请选择 .cloudframe 文件".into());
            }
            let mut db = s.db.lock().unwrap();
            let k = if let Some((id, _)) = db.iter().find(|(_, p)| {
                !p.hidden
                    && p.manifest.as_deref().is_some_and(|old| {
                        old == file
                            || old
                                .canonicalize()
                                .is_ok_and(|path| file.canonicalize().is_ok_and(|new| new == path))
                    })
            }) {
                id.clone()
            } else {
                portable::register(&s.home, &mut db, file)?
            };
            ok(json!({"id":k,"manifest":db[&k].manifest,"rev":db[&k].state["rev"]}))
        }
        (false, "/agent-work") if ui => {
            let mut work = media::work(s, b)?;
            if b["op"] == "poll" && work.is_null() {
                work = json!({});
                if b["ready"] == true {
                    if let Some((k, at)) = s.activate.lock().unwrap().take() {
                        if at.elapsed().as_secs() < 15 {
                            work["activate"] = json!(k)
                        }
                    }
                }
            }
            ok(work)
        }
        _ => {
            if let Some(rest) = path.strip_prefix("/api/v1/jobs/") {
                let key = if get {
                    rest
                } else {
                    rest.strip_suffix("/cancel").ok_or("任务路径错误")?
                };
                media::job_status(s, key, !get)?
            } else if let Some(k) = path
                .strip_prefix("/api/v1/projects/")
                .and_then(|v| v.strip_suffix("/assets"))
                .filter(|_| !get)
            {
                asset(s, k, b)?
            } else {
                return Ok(None);
            }
        }
    };
    Ok(Some(response))
}
