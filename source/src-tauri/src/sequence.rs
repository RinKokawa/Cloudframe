use super::*;
use sha2::{Digest, Sha256};

pub fn asset(root: &Path, asset: &str) -> R<PathBuf> {
    let parts: Vec<_> = asset.split('/').collect();
    if parts.len() != 3
        || parts[0] != "Assets"
        || !matches!(parts[1], "Videos" | "Images" | "Audio")
        || parts[2].contains(['\\', ':'])
        || !matches!(
            asset
                .rsplit('.')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "mp3"
                | "wav"
                | "aac"
                | "flac"
                | "m4a"
                | "mp4"
                | "mov"
                | "m4v"
                | "jpg"
                | "jpeg"
                | "png"
                | "webp"
                | "gif"
        )
    {
        return Err("素材需要是工程内的图片或视频".into());
    }
    let file = root.join(asset);
    if !file.is_file() || !file.canonicalize()?.starts_with(root.canonicalize()?) {
        return Err("找不到工程素材".into());
    }
    Ok(file)
}
fn cache(p: &Project, clips: &V) -> PathBuf {
    let hash = Sha256::digest(clips.to_string())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    p.root(Path::new(""))
        .join("Cache")
        .join(format!("sequence-{hash}.mp4"))
}
impl Project {
    pub fn playback(&self) -> PathBuf {
        if let Some(path) = composition::proxy(self, &self.state) {
            return path;
        }
        let clips = &self.state["edit"]["clips"];
        if clips.is_array() {
            cache(self, clips)
        } else {
            self.video.clone()
        }
    }
    pub fn length(&self, state: &V) -> f64 {
        composition::duration(state, self.base_length(state))
    }
    pub fn base_length(&self, state: &V) -> f64 {
        state["edit"]["clips"]
            .as_array()
            .map(|list| {
                list.iter()
                    .map(|x| x["end"].as_f64().unwrap_or(0.) - x["start"].as_f64().unwrap_or(0.))
                    .sum()
            })
            .unwrap_or(self.duration)
    }
    pub fn wave(&self, home: &Path, k: &str) -> PathBuf {
        if composition::proxy(self, &self.state).is_some() || self.state["edit"]["clips"].is_array()
        {
            self.playback().with_extension("wave")
        } else {
            self.file(home, k, "wave")
        }
    }
}
fn probe(file: &Path) -> R<(f64, bool)> {
    let result = media::cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration:stream=codec_type",
            "-of",
            "json",
        ])
        .arg(file)
        .output()?;
    let info: V = serde_json::from_slice(&result.stdout)?;
    let streams = info["streams"].as_array().ok_or("素材无效")?;
    if !streams.iter().any(|s| s["codec_type"] == "video") {
        return Err("素材没有视频流".into());
    }
    Ok((
        info["format"]["duration"]
            .as_str()
            .ok_or("素材缺少时长")?
            .parse()?,
        streams.iter().any(|s| s["codec_type"] == "audio"),
    ))
}
fn compose(root: &Path, original: &Path, clips: &V, out: &Path) -> R<()> {
    let list = clips
        .as_array()
        .filter(|x| !x.is_empty() && x.len() <= 64)
        .ok_or("主轨需要 1–64 个片段")?;
    let mut ff = media::cmd("ffmpeg");
    ff.args(["-nostdin", "-v", "error"]);
    let mut graph = String::new();
    let mut pins = String::new();
    for (i, c) in list.iter().enumerate() {
        let src = c["asset"].as_str().ok_or("缺少片段素材")?;
        let file = if src == "@source" {
            original.to_owned()
        } else {
            asset(root, src)?
        };
        let (duration, sound) = probe(&file)?;
        let start = num(&c["start"])?;
        let end = num(&c["end"])?;
        let d = end - start;
        if start < 0. || d < 0.08 || end > duration + 0.03 {
            return Err(format!("第 {} 段裁剪范围无效，素材长 {:.3} 秒", i + 1, duration).into());
        }
        ff.args(["-ss", &start.to_string(), "-t", &d.to_string(), "-i"])
            .arg(file);
        graph+=&format!("[{i}:v:0]setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v{i}];");
        let a = if sound {
            format!("[{i}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad")
        } else {
            "anullsrc=r=48000:cl=stereo".to_owned()
        };
        graph += &format!("{a},atrim=duration={d},asetpts=PTS-STARTPTS[a{i}];");
        pins += &format!("[v{i}][a{i}]");
    }
    if out.is_file() && out.with_extension("wave").is_file() {
        return Ok(());
    }
    graph += &format!("{pins}concat=n={}:v=1:a=1[v][a]", list.len());
    fs::create_dir_all(out.parent().unwrap())?;
    let tmp = out.with_extension(format!("{}.mp4", id()));
    let result = ff
        .args([
            "-filter_complex",
            &graph,
            "-map",
            "[v]",
            "-map",
            "[a]",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "veryfast",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ])
        .arg(&tmp)
        .output()?;
    if !result.status.success() {
        let _ = fs::remove_file(tmp);
        return Err(format!(
            "主轨合成失败 {}",
            String::from_utf8_lossy(&result.stderr)
                .chars()
                .take(300)
                .collect::<String>()
        )
        .into());
    }
    let peaks = media::peaks(tmp.to_str().ok_or("路径无效")?)?;
    atomic(&out.with_extension("wave"), STANDARD.encode(peaks))?;
    if out.exists() {
        fs::remove_file(tmp)?
    } else {
        fs::rename(tmp, out)?
    }
    Ok(())
}
fn fit_empty_cue(p: &Project, next: &mut V) {
    if p.rows.len() == 1
        && p.rows[0][2] == ""
        && p.rows[0][3] == ""
        && next["edit"]["edits"]["0"].as_str().unwrap_or("").is_empty()
        && next["edit"]["zh"]["0"].as_str().unwrap_or("").is_empty()
    {
        let length = p.length(next);
        let end = next["edit"]["times"]["0"][1]
            .as_f64()
            .map(|ms| ms / 1000.)
            .unwrap_or_else(|| p.rows[0][1].as_f64().unwrap_or(0.));
        if end > length && length > 0. {
            next["edit"]["times"]["0"] = json!([0, (length * 1000.).floor() as u64]);
        }
    }
}
pub fn edit(s: &App, k: &str, ui: bool, b: &V) -> R<Response> {
    let clips = b.get("clips").ok_or("需要 clips 字段")?;
    let (root, video, out, original, draft) = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("工程不存在")?;
        if p.manifest.is_none() {
            return Err("需要 .cloudframe 工程".into());
        }
        if b["rev"] != p.state["rev"] {
            return Ok(err(409, "版本冲突"));
        }
        let mut next = p.state.clone();
        next["edit"]["clips"] = clips.clone();
        fit_empty_cue(p, &mut next);
        check(p, &next).map_err(|_| "片长不足，请先调整超出片尾的字幕或延长主轨")?;
        (
            p.root(&s.home).to_owned(),
            p.video.clone(),
            cache(p, clips),
            p.clone(),
            next,
        )
    };
    if !clips.is_null() {
        compose(&root, &video, clips, &out)?
    }
    composition::preview(&original, &draft, composition::settings(&original))?;
    let mut db = s.db.lock().unwrap();
    let p = db.get_mut(k).ok_or("工程已关闭")?;
    if b["rev"] != p.state["rev"] || p.root(&s.home) != root {
        return Ok(err(409, "工程已更改，请重新读取"));
    }
    let mut next = p.state.clone();
    if clips.is_null() {
        next["edit"].as_object_mut().unwrap().remove("clips");
    } else {
        next["edit"]["clips"] = clips.clone();
    }
    fit_empty_cue(p, &mut next);
    next["cut"] = V::Null;
    next["rev"] = json!(p.state["rev"].as_u64().unwrap() + 1);
    history::save(&s.home, k, p, ui, "sequence", &next, "编辑主视频轨")?;
    Ok(ok(json!({"rev":next["rev"]})))
}
pub fn catalog(s: &App, k: &str) -> R<Response> {
    let (root, source, duration, rev, clips) = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("工程不存在")?;
        (
            p.root(&s.home).to_owned(),
            p.video.clone(),
            p.duration,
            p.state["rev"].clone(),
            p.state["edit"]["clips"].clone(),
        )
    };
    let mut items = vec![
        json!({"asset":"@source","name":source.file_name().unwrap_or_default().to_string_lossy(),"duration":duration}),
    ];
    items.extend(media_items(&root));
    Ok(ok(json!({"rev":rev,"clips":clips,"assets":items})))
}

pub fn media_items(root: &Path) -> Vec<V> {
    let mut items = Vec::new();
    for folder in ["Videos", "Images", "Audio"] {
        for f in fs::read_dir(root.join("Assets").join(folder))
            .into_iter()
            .flatten()
            .flatten()
        {
            let name = f.file_name().to_string_lossy().into_owned();
            let key = format!("Assets/{folder}/{name}");
            if asset(&root, &key).is_err() {
                continue;
            }
            let d = if folder == "Audio" {
                composition::audio_length(&f.path()).ok()
            } else if folder == "Videos" {
                match probe(&f.path()) {
                    Ok((t, _)) => Some(t),
                    Err(_) => continue,
                }
            } else {
                None
            };
            items.push(json!({"asset":key,"name":name,"duration":d}));
        }
    }
    items
}
