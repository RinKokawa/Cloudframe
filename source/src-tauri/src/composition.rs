use super::*;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fmt::Write;
fn list(x: &V) -> &[V] {
    x.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn n(x: &V, key: &str, default: f64) -> f64 {
    x[key].as_f64().unwrap_or(default)
}
fn base_settings(p: &Project) -> V {
    let mut cfg = json!({"width":1920,"height":1080,"fps":{"numerator":(p.fps.max(1.)*1000.).round() as u64,"denominator":1000},"sampleRate":48000});
    if let Some(m) = p
        .manifest
        .as_ref()
        .and_then(|f| fs::read(f).ok())
        .and_then(|s| serde_json::from_slice::<V>(&s).ok())
    {
        cfg = m["settings"].clone();
    }
    cfg
}
pub fn settings(p: &Project) -> V {
    p.state
        .get("settings")
        .cloned()
        .unwrap_or_else(|| base_settings(p))
}
pub fn sync(p: &mut Project, d: &V) -> R<()> {
    if let Some(file) = &p.manifest {
        if p.state["settings"] != d["settings"] || d["settings"].is_object() {
            let mut m: V = serde_json::from_slice(&fs::read(file)?)?;
            let target = if d["settings"].is_object() {
                &d["settings"]
            } else {
                &p.state["initialSettings"]
            };
            if target.is_object() {
                if &m["settings"] != target {
                    m["settings"] = target.clone();
                    atomic(file, serde_json::to_vec_pretty(&m)?)?;
                }
                p.fps = rate(target);
            }
        }
    }
    Ok(())
}
pub fn rate(cfg: &V) -> f64 {
    n(&cfg["fps"], "numerator", 30.) / n(&cfg["fps"], "denominator", 1.)
}
pub fn spec(mut cfg: V, patch: &V) -> R<V> {
    if let Some(map) = patch.as_object() {
        for (key, v) in map {
            cfg[key] = v.clone()
        }
    }
    let w = cfg["width"].as_u64().unwrap_or(0);
    let h = cfg["height"].as_u64().unwrap_or(0);
    let fps = &cfg["fps"];
    if !(16..=4096).contains(&w)
        || !(16..=4096).contains(&h)
        || w * h > 4096 * 2160
        || w % 2 + h % 2 != 0
        || !matches!(cfg["sampleRate"].as_u64(), Some(44100 | 48000 | 96000))
        || ["numerator", "denominator"]
            .iter()
            .any(|k| !matches!(fps[k].as_u64(), Some(1..=1000000)))
        || !(1.0..=120.0).contains(&rate(&cfg))
    {
        return Err("规格无效，请使用偶数宽高、1–120 fps 和 44100/48000/96000 Hz".into());
    }
    Ok(cfg)
}
pub fn duration(d: &V, base: f64) -> f64 {
    list(&d["tracks"])
        .iter()
        .flat_map(|t| list(&t["clips"]))
        .fold(base, |a, c| a.max(n(c, "start", 0.) + n(c, "duration", 0.)))
}
pub fn layers(d: &V, motion: bool, subs: bool) -> V {
    let mut ls = if motion {
        list(&d["layers"]).to_vec()
    } else {
        vec![]
    };
    for t in list(&d["tracks"]) {
        let subtitle = t["type"] == "subtitle";
        if t["hidden"] == true || !(subtitle && subs || t["type"] == "motion" && motion) {
            continue;
        }
        for c in list(&t["clips"]) {
            let start = n(c, "start", 0.);
            let mut style = json!({"x":960,"y":if subtitle{930}else{540},"size":60,"color":"#ffffff","stroke":"#102040","text":c["text"]});
            if let Some(obj) = c["style"].as_object() {
                style.as_object_mut().unwrap().extend(obj.clone())
            }
            ls.push(json!({"subtitle":subtitle,"type":if subtitle{"text"}else{c["kind"].as_str().unwrap_or("text")},"style":style,"start":start,"end":start+n(c,"duration",0.),"frames":list(&c["frames"])}));
        }
    }
    json!(ls)
}
pub fn proxy(p: &Project, d: &V) -> Option<PathBuf> {
    let av: Vec<_> = list(&d["tracks"])
        .iter()
        .filter(|t| {
            !list(&t["clips"]).is_empty()
                && t["hidden"] != true
                && matches!(t["type"].as_str(), Some("video" | "audio"))
        })
        .collect();
    if av.is_empty()
        && p.length(d) <= p.base_length(d)
        && d["muteSource"] != true
        && d["hideSource"] != true
        && (d["background"].is_null() || d["background"] == "#000000")
        && (!d["settings"].is_object() || {
            let old = &d["initialSettings"];
            n(old, "width", 1920.) * n(&d["settings"], "height", 1080.)
                == n(old, "height", 1080.) * n(&d["settings"], "width", 1920.)
        })
    {
        return None;
    }
    let key = json!([
        av,
        d["edit"]["clips"],
        d["muteSource"],
        d["hideSource"],
        d["background"],
        p.length(d),
        d["settings"]
    ]);
    let hash = Sha256::digest(key.to_string())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    Some(
        p.root(Path::new(""))
            .join("Cache")
            .join(format!("mix-{hash}.mp4")),
    )
}
#[derive(Clone)]
pub struct Plan {
    pub cfg: V,
    pub inputs: Vec<(PathBuf, f64, f64)>,
    pub graph: String,
    pub chapters: String,
}
pub fn audio_length(file: &Path) -> R<f64> {
    Ok(info(file)?.0)
}
fn info(file: &Path) -> R<(f64, bool, bool)> {
    let out = media::cmd("ffprobe")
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
    let value: V = serde_json::from_slice(&out.stdout)?;
    let has = |k: &str| list(&value["streams"]).iter().any(|s| s["codec_type"] == k);
    Ok((
        value["format"]["duration"]
            .as_str()
            .unwrap_or("0")
            .parse()?,
        has("video"),
        has("audio"),
    ))
}
impl Plan {
    pub fn new(p: &Project, d: &V, mut cfg: V, a: f64, end: f64, preview: bool) -> R<Self> {
        if preview {
            let scale = (1280. / n(&cfg, "width", 1920.))
                .min(720. / n(&cfg, "height", 1080.))
                .min(1.);
            for k in ["width", "height"] {
                cfg[k] = json!(((num(&cfg[k])? * scale / 2.).round() as u64).max(1) * 2)
            }
            cfg["fps"] = json!({"numerator":30,"denominator":1});
        }
        let (w, h) = (num(&cfg["width"])?, num(&cfg["height"])?);
        let fps = format!("{}/{}", cfg["fps"]["numerator"], cfg["fps"]["denominator"]);
        let sr = &cfg["sampleRate"];
        let dur = end - a;
        let bg = d["background"].as_str().unwrap_or("#000000");
        if bg.len() != 7 || !bg.starts_with('#') || !bg[1..].bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("背景色需要 #RRGGBB".into());
        }
        let mut graph = format!(
            "color=c={bg}:s={w}x{h}:r={fps}:d={dur}[v0];anullsrc=r={sr}:cl=stereo:d={dur}[a0];"
        );
        let mut sound = "[a0]".to_string();
        let (mut vi, mut ai) = (0, 1);
        let mut inputs = Vec::new();
        let mut probes = BTreeMap::new();
        let mut add = |c: &V, video: bool, audio: bool, base: bool| -> R<()> {
            if !video && !audio {
                return Ok(());
            }
            let start = num(&c["start"])?;
            let length = num(&c["duration"])?;
            let at = start.max(a) - a;
            let span = (start + length).min(end) - start.max(a);
            let src = c["asset"].as_str().ok_or("缺少素材")?;
            let path = if src == "@source" {
                p.video.clone()
            } else {
                sequence::asset(p.root(Path::new("")), src)?
            };
            let image = src.starts_with("Assets/Images/");
            let (len, v, s) = if image {
                (0., true, false)
            } else {
                if !probes.contains_key(&path) {
                    probes.insert(path.clone(), info(&path)?);
                }
                probes[&path]
            };
            let offset = n(c, "offset", 0.);
            if video && !v
                || !video && audio && !s
                || offset < 0.
                || !image && !base && offset + length > len + 0.05
            {
                return Err(format!("素材类型或截取范围有误 {src}").into());
            }
            if span <= 0. || !video && !s {
                return Ok(());
            }
            let seek = offset + start.max(a) - start;
            let i = inputs.len();
            inputs.push((path, if image { 0. } else { seek }, span));
            if video {
                let width = n(c, "width", 1920.);
                let height = n(c, "height", 1080.);
                if !(1.0..=3840.).contains(&width) || !(1.0..=2160.).contains(&height) {
                    return Err("视频尺寸无效".into());
                }
                let cw = ((width * w / 3840.).round().max(1.)) * 2.;
                let ch = ((height * h / 2160.).round().max(1.)) * 2.;
                let x = n(c, "x", 960.) * w / 1920.;
                let y = n(c, "y", 540.) * h / 1080.;
                let trim = if image {
                    format!("loop=loop=-1:size=1:start=0,trim=duration={span}")
                } else {
                    format!("trim=duration={span}")
                };
                write!(graph,"[{i}:v:0]{trim},setpts=PTS-STARTPTS,scale={cw}:{ch}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps={fps},setpts=PTS+{at}/TB[p{i}];[v{vi}][p{i}]overlay=x={x}-w/2:y={y}-h/2:eof_action=pass:repeatlast=0:enable='gte(t,{at})*lt(t,{})'[v{}];",at+span,vi+1)?;
                vi += 1;
            }
            if audio && s {
                let gain = n(c, "volume", 1.);
                if !(0.0..=4.).contains(&gain) {
                    return Err("音量范围为 0–4".into());
                }
                let delay = (at * num(sr)?).round();
                write!(graph,"[{i}:a:0]atrim=duration={span},asetpts=PTS-STARTPTS,aresample={sr},aformat=channel_layouts=stereo,volume={gain},adelay={delay}S:all=1[a{ai}];")?;
                write!(sound, "[a{ai}]")?;
                ai += 1;
            }
            Ok(())
        };
        let mut cursor = 0.;
        let source = json!([{"asset":"@source","start":0,"end":p.duration}]);
        let clips = &d["edit"]["clips"];
        for clip in list(if clips.is_array() { clips } else { &source }) {
            let len = num(&clip["end"])? - num(&clip["start"])?;
            add(
                &json!({"asset":clip["asset"],"start":cursor,"duration":len,"offset":clip["start"]}),
                d["hideSource"] != true,
                d["muteSource"] != true,
                true,
            )?;
            cursor += len;
        }
        for track in list(&d["tracks"]) {
            let video = track["type"] == "video";
            if track["hidden"] == true || !video && track["type"] != "audio" {
                continue;
            }
            for clip in list(&track["clips"]) {
                add(
                    clip,
                    video,
                    track["muted"] != true && clip["muted"] != true,
                    false,
                )?;
            }
        }
        write!(
            graph,
            "{sound}amix=inputs={ai}:duration=first:normalize=0[mix];[v{vi}]null"
        )?;
        let mut chapters = String::new();
        let marks = list(&d["chapters"]);
        for (i, m) in marks.iter().enumerate() {
            let start = n(m, "time", 0.).max(a);
            let stop = marks
                .get(i + 1)
                .map(|x| n(x, "time", end))
                .unwrap_or(end)
                .min(end);
            if stop <= start {
                continue;
            }
            if chapters.is_empty() {
                chapters.push_str(";FFMETADATA1\n")
            }
            let title = m["title"]
                .as_str()
                .unwrap_or("")
                .replace('\\', "\\\\")
                .replace('=', "\\=")
                .replace(';', "\\;")
                .replace('#', "\\#")
                .replace(['\r', '\n'], " ");
            writeln!(
                chapters,
                "[CHAPTER]\nTIMEBASE=1/1000\nSTART={}\nEND={}\ntitle={title}",
                ((start - a) * 1000.).round(),
                ((stop - a) * 1000.).round()
            )?;
        }
        Ok(Self {
            cfg,
            inputs,
            graph,
            chapters,
        })
    }
    pub fn inputs(&self, cmd: &mut Command) {
        for (file, seek, span) in &self.inputs {
            if *seek > 0. {
                cmd.args(["-ss", &seek.to_string()]);
            }
            cmd.args(["-t", &span.to_string(), "-i"]).arg(file);
        }
    }
}

pub fn preview(p: &Project, d: &V, cfg: V) -> R<()> {
    let Some(out) = proxy(p, d) else {
        return Ok(());
    };
    if out.exists() && out.with_extension("wave").exists() {
        return Ok(());
    }
    let plan = Plan::new(p, d, cfg, 0., p.length(d), true)?;
    fs::create_dir_all(out.parent().unwrap())?;
    let tmp = out.with_extension(format!("{}.mp4", id()));
    let mut cmd = media::cmd("ffmpeg");
    cmd.args(["-nostdin", "-v", "error"]);
    plan.inputs(&mut cmd);
    let script = tmp.with_extension("ffgraph");
    fs::write(&script, format!("{},format=yuv420p[out]", plan.graph))?;
    cmd.arg("-filter_complex_script").arg(&script);
    let r = cmd
        .args([
            "-filter_complex_threads",
            "4",
            "-map",
            "[out]",
            "-map",
            "[mix]",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "21",
            "-c:a",
            "aac",
            "-t",
            &p.length(d).to_string(),
        ])
        .arg(&tmp)
        .output()?;
    let _ = fs::remove_file(script);
    if !r.status.success() {
        let _ = fs::remove_file(tmp);
        return Err(format!(
            "预览失败 {}",
            String::from_utf8_lossy(&r.stderr)
                .chars()
                .take(420)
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
pub fn snapshot(p: &Project) -> V {
    let d = &p.state;
    json!({"rev":d["rev"],"settings":settings(p),"tracks":list(&d["tracks"]),"chapters":list(&d["chapters"]),"duration":p.length(d),"muteSource":d["muteSource"]==true,"hideSource":d["hideSource"]==true,"background":d["background"].as_str().unwrap_or("#000000")})
}
pub fn edit(s: &App, k: &str, ui: bool, b: &V) -> R<Response> {
    let _: contract::TimelineEdit = serde_json::from_value(b.clone())?;
    let (p, mut d) = {
        let db = s.db.lock().unwrap();
        let p = db.get(k).ok_or("工程不存在")?;
        if p.manifest.is_none() {
            return Err("需要 .cloudframe 工程".into());
        }
        if b["rev"] != p.state["rev"] {
            return Ok(err(409, "请重新读取工程"));
        }
        (p.clone(), p.state.clone())
    };
    if ![
        "tracks",
        "settings",
        "chapters",
        "hideSource",
        "muteSource",
        "background",
    ]
    .iter()
    .any(|key| b.get(key).is_some())
    {
        return Err("缺少修改内容".into());
    }
    let cfg = spec(settings(&p), &b["settings"])?;
    if b["settings"].is_object() {
        if !d["initialSettings"].is_object() {
            d["initialSettings"] = settings(&p)
        }
        d["settings"] = cfg.clone();
    }
    for key in [
        "tracks",
        "chapters",
        "muteSource",
        "hideSource",
        "background",
    ] {
        if let Some(x) = b.get(key) {
            if x.is_null() {
                return Err("请用空数组清空轨道或章节".into());
            }
            d[key] = x.clone()
        }
    }
    let mut ids = BTreeSet::new();
    for old in list(&p.state["tracks"]) {
        if old["locked"] == true && !list(&d["tracks"]).iter().any(|t| t["id"] == old["id"]) {
            return Err("先解除锁定再移除轨道".into());
        }
    }
    for t in list(&d["tracks"]) {
        let id = t["id"].as_str().ok_or("缺少轨道 ID")?;
        if id.is_empty()
            || !ids.insert(id)
            || !matches!(
                t["type"].as_str(),
                Some("video" | "audio" | "subtitle" | "motion")
            )
        {
            return Err("轨道 ID 重复或类型错误".into());
        }
        if let Some(old) = list(&p.state["tracks"])
            .iter()
            .find(|x| x["id"] == id && x["locked"] == true)
        {
            if old["clips"] != t["clips"] && t["locked"] == true {
                return Err("请先解锁轨道".into());
            }
        }
        for c in list(&t["clips"]) {
            let cid = c["id"].as_str().ok_or("缺少片段 ID")?;
            if cid.is_empty()
                || !ids.insert(cid)
                || num(&c["start"])? < 0.
                || num(&c["duration"])? < 0.01
                || !c["start"].is_number()
            {
                return Err("片段时间或 ID 无效".into());
            }
            if matches!(t["type"].as_str(), Some("video" | "audio")) {
                let key = c["asset"].as_str().ok_or("音视频片段缺少素材")?;
                if key != "@source" {
                    sequence::asset(p.root(Path::new("")), key)?;
                }
                if n(c, "offset", 0.) < 0. || !(0.0..=4.).contains(&n(c, "volume", 1.)) {
                    return Err("入点或音量超出范围".into());
                }
            }
            if t["type"] == "motion" && c["kind"] == "card" {
                sequence::asset(
                    p.root(&s.home),
                    c["style"]["asset"].as_str().ok_or("缺少资料卡素材")?,
                )?;
            }
            if t["type"] == "subtitle" && c["text"].as_str().is_none_or(|s| s.trim().is_empty()) {
                return Err("字幕不能为空".into());
            }
        }
    }
    if ids.len() > 1000 || p.length(&d) > 86400. {
        return Err("时间轴过长".into());
    }
    if let Some(items) = d["chapters"].as_array_mut() {
        items.sort_by(|a, b| n(a, "time", 0.).total_cmp(&n(b, "time", 0.)))
    }
    let mut last = -1.;
    for m in list(&d["chapters"]) {
        let at = num(&m["time"])?;
        if at < 0.
            || at - last < 0.001
            || at >= p.length(&d)
            || m["title"].as_str().is_none_or(|s| s.trim().is_empty())
        {
            return Err("章节标题为空、时间重复或超出片尾".into());
        }
        last = at;
    }
    let mut test = d.clone();
    test["layers"] = layers(&d, true, true);
    check(&p, &test)?;
    preview(&p, &d, cfg)?;
    let mut db = s.db.lock().unwrap();
    let current = db.get_mut(k).ok_or("工程已关闭")?;
    if current.state["rev"] != b["rev"] || current.manifest != p.manifest {
        return Ok(err(409, "编辑期间工程已更新"));
    }
    d["rev"] = json!(b["rev"].as_u64().ok_or("rev")? + 1);
    history::save(
        &s.home,
        k,
        current,
        ui,
        "timeline",
        &d,
        "编辑工程规格、轨道与章节",
    )?;
    Ok(ok(snapshot(current)))
}
