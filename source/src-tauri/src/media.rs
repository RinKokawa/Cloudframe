use super::*;
use std::{
    io::{BufRead, BufReader},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering::Relaxed},
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
pub async fn video(path: PathBuf, range: &str) -> R<Response> {
    let mime = match path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        _ => "video/mp4",
    };
    let mut f = tokio::fs::File::open(path).await?;
    let n = f.metadata().await?.len();
    let (mut a, mut b) = (0, n - 1);
    if n == 0 {
        return Ok(err(416, "空素材"));
    }
    let mut out = Response::builder()
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes");
    if let Some((x, y)) = range.strip_prefix("bytes=").and_then(|r| r.split_once('-')) {
        if x.is_empty() {
            a = n.saturating_sub(y.parse()?)
        } else {
            a = x.parse()?;
            if !y.is_empty() {
                b = b.min(y.parse()?)
            }
        }
        if a > b {
            return Ok(err(416, "Range"));
        }
        out = out
            .status(206)
            .header("Content-Range", format!("bytes {a}-{b}/{n}"));
        f.seek(std::io::SeekFrom::Start(a)).await?;
    }
    Ok(out
        .header("Content-Length", b - a + 1)
        .body(Body::from_stream(
            tokio_util::io::ReaderStream::with_capacity(f.take(b - a + 1), 256 * 1024),
        ))?)
}
pub fn cmd(name: &str) -> Command {
    let bundled = std::env::current_exe()
        .ok()
        .and_then(|p| Some(p.parent()?.join("media").join(format!("{name}.exe"))));
    let mut c = match bundled {
        Some(p) if matches!(name, "ffmpeg" | "ffprobe") && p.is_file() => Command::new(p),
        _ => Command::new(name),
    };
    c.creation_flags(0x08000000);
    c
}
pub fn import(s: &App) -> R<Response> {
    let output=cmd("powershell.exe").args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object Windows.Forms.OpenFileDialog; $d.Filter='Video|*.mp4;*.m4v;*.mov';if($d.ShowDialog() -eq 'OK'){$video=$d.FileName;$sub=''; $d.FileName='';$d.Title='SRT (Cancel to skip)';$d.Filter='SRT|*.srt';if($d.ShowDialog() -eq 'OK'){$sub=$d.FileName};$dest=New-Object Windows.Forms.FolderBrowserDialog;$dest.Description='Choose parent folder for new Cloudframe project';if($dest.ShowDialog() -eq 'OK'){$video;$sub;$dest.SelectedPath}}"#]).output()?;
    let files = String::from_utf8(output.stdout)?;
    let mut paths = files.trim_start_matches('\u{feff}').lines();
    let Some(path) = paths.next() else {
        return Ok(ok(json!({})));
    };
    let sub = paths.next().filter(|v| !v.is_empty());
    let name = Path::new(path)
        .file_stem()
        .ok_or("视频文件名错误")?
        .to_string_lossy();
    let dir = Path::new(paths.next().ok_or("请选择工程目录")?).join(name.as_ref());
    fs::create_dir(&dir)?;
    let res = create(s, &dir, &name, path, sub, path, &V::Null);
    if res.is_err() {
        let _ = fs::remove_dir(&dir);
    }
    res
}
pub fn create(
    s: &App,
    dir: &Path,
    name: &str,
    path: &str,
    sub: Option<&str>,
    reference: &str,
    settings: &V,
) -> R<Response> {
    let probe = cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "format=duration:stream=avg_frame_rate,width,height",
            "-of",
            "json",
            path,
        ])
        .output()?;
    let meta: V = serde_json::from_slice(&probe.stdout)?;
    if !probe.status.success() || meta["streams"][0].is_null() {
        return Err("视频无效".into());
    }
    let dur: f64 = meta["format"]["duration"]
        .as_str()
        .ok_or("无法读取视频")?
        .parse()?;
    if !dur.is_finite() || dur <= 0. {
        return Err("视频时长无效".into());
    }
    let (n, d) = meta["streams"][0]["avg_frame_rate"]
        .as_str()
        .and_then(|v| v.split_once('/'))
        .unwrap_or(("30", "1"));
    let rows = if let Some(sub) = sub {
        parse(&fs::read_to_string(sub)?)?
    } else {
        vec![json!([0, dur.min(3.), "", ""])]
    };
    if num(&rows.last().unwrap()[1])? > dur + 0.01 {
        return Err("字幕超出视频长度".into());
    }
    let peaks = peaks(path)?;
    let k = format!("local_{}", &id()[..12]);
    let file = dir.join(format!("{name}.cloudframe"));
    let (n, d) = match (n.parse::<u64>(), d.parse::<u64>()) {
        (Ok(n), Ok(d)) if n > 0 && d > 0 => (n, d),
        _ => (30, 1),
    };
    let date: String = rusqlite::Connection::open_in_memory()?.query_row(
        "SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",
        [],
        |r| r.get(0),
    )?;
    let stream = &meta["streams"][0];
    let mut manifest = json!({"$schema":portable::SCHEMA,"format":"cloudframe-project","schemaVersion":1,"id":k,"name":name,"createdAt":date,"settings":{"width":stream["width"],"height":stream["height"],"fps":{"numerator":n,"denominator":d},"sampleRate":48000},"duration":dur,"video":reference,"activeTimeline":"main","timelines":[{"id":"main","path":"Timelines/main.json"}],"assets":"Assets","motion":"Motion","data":"Data"});
    if settings.is_object() {
        manifest["settings"] = composition::spec(manifest["settings"].clone(), settings)?;
    }
    for folder in [
        "Assets/Images",
        "Assets/Audio",
        "Assets/Fonts",
        "Assets/Videos",
        "Assets/Subtitles",
        "Data",
        "Cache",
        "Motion",
        "Timelines",
        "Exports",
        ".cloudframe",
    ] {
        fs::create_dir_all(dir.join(folder))?;
    }
    atomic(&dir.join("Cache/audio.wave"), STANDARD.encode(peaks))?;
    for (file, value) in [
        ("Data/subtitles.json", json!(rows)),
        (
            "Data/cards.json",
            json!({"creditSlots":[],"creditImages":{},"creditInfo":{},"lifeCards":{},"chapterData":[[0,"起点"]],"placements":[]}),
        ),
        ("Data/chat.json", json!({})),
        ("Timelines/main.json", state(&s.home, &k)?),
        (
            "Data/publication.json",
            json!({"rev":0,"description":"","pinned":""}),
        ),
    ] {
        atomic(&dir.join(file), serde_json::to_vec_pretty(&value)?)?;
    }
    atomic(&file, serde_json::to_vec_pretty(&manifest)?)?;
    portable::register(&s.home, &mut s.db.lock().unwrap(), &file)?;
    Ok(ok(json!({"id":k,"manifest":file,"rev":0})))
}
#[derive(Clone)]
pub struct Job {
    folder: PathBuf,
    k: String,
    dur: f64,
    frames: Vec<f64>,
    pending: Option<V>,
    output: PathBuf,
    plan: composition::Plan,
    touched: std::time::Instant,
    status: Arc<Mutex<V>>,
    cancel: Arc<AtomicBool>,
}
impl Job {
    fn phase(&self) -> String {
        self.status.lock().unwrap()["phase"]
            .as_str()
            .unwrap()
            .into()
    }
    fn set(&self, phase: &str, progress: u64) {
        *self.status.lock().unwrap() = json!({"phase":phase,"progress":progress})
    }
}
pub fn busy(s: &App) -> bool {
    s.jobs
        .lock()
        .unwrap()
        .values()
        .any(|j| matches!(j.phase().as_str(), "准备中" | "编码中"))
}
pub fn busy_for(s: &App, k: &str) -> bool {
    s.jobs
        .lock()
        .unwrap()
        .values()
        .any(|j| j.k == k && matches!(j.phase().as_str(), "准备中" | "编码中"))
}
fn prepare(s: &App, k: &str, p: &Project, b: &V) -> R<(String, Job)> {
    let a = num(&b["a"])?;
    let end = num(&b["b"])?;
    if a < 0. || end - a < 0.08 || end > p.length(&p.state) + 0.1 {
        return Err("导出区间无效".into());
    }
    let cfg = composition::spec(composition::settings(p), &b["settings"])?;
    let plan = composition::Plan::new(p, &p.state, cfg, a, end, false)?;
    let key = id();
    let out = p.root(&s.home).join("Exports");
    fs::create_dir_all(&out)?;
    let folder = out.join(format!(".render-{key}"));
    fs::create_dir(&folder)?;
    if b["subs"] != false {
        let sub = captions::ass(p, a, end)?;
        if !sub.is_empty() {
            fs::write(folder.join("sub.ass"), sub)?
        }
    }
    let job = Job {
        folder,
        k: k.into(),
        dur: end - a,
        frames: vec![],
        pending: None,
        touched: std::time::Instant::now(),
        plan,
        output: out.join(format!("{k}_{key}.mp4")),
        status: Arc::new(Mutex::new(json!({"phase":"准备中","progress":0}))),
        cancel: Arc::default(),
    };
    Ok((key, job))
}
pub fn render(s: &App, k: &str, p: &Project, b: V) -> R<Response> {
    let mut jobs = s.jobs.lock().unwrap();
    let op = b["op"].as_str().ok_or("op")?;
    if op == "create" {
        let (key, job) = prepare(s, k, p, &b)?;
        jobs.insert(key.clone(), job);
        return Ok(ok(json!({"id":key})));
    }
    let key = b["id"].as_str().ok_or("id")?;
    let j = jobs.get_mut(key).filter(|j| j.k == k).ok_or("未知任务")?;
    match op {
        "frame" if j.phase() == "准备中" => {
            let data = STANDARD.decode(b["png"].as_str().ok_or("png")?)?;
            if !data.starts_with(b"\x89PNG") {
                return Err("PNG 无效".into());
            }
            let t = num(&b["t"])?;
            fs::write(j.folder.join(format!("{}.png", j.frames.len())), data)?;
            j.frames.push(t)
        }
        "cancel" => {
            j.cancel.store(true, Relaxed);
            if j.phase() == "准备中" {
                j.set("已取消", 0);
                let _ = fs::remove_dir_all(&j.folder);
            }
        }
        "export" if j.phase() == "准备中" => {
            launch(j);
        }
        _ => {}
    }
    let v = j.status.lock().unwrap().clone();
    Ok(ok(v))
}
fn encode(j: &Job) -> R<()> {
    let dir = &j.folder;
    let mut vf = j.plan.graph.clone();
    let chapters = !j.plan.chapters.is_empty();
    if chapters {
        fs::write(dir.join("chapters.txt"), &j.plan.chapters)?;
    }
    if !j.frames.is_empty() {
        let mut list = String::from("ffconcat version 1.0\n");
        for (i, t) in j.frames.iter().enumerate() {
            let dt = (j.frames.get(i + 1).unwrap_or(&j.dur) - t).max(0.001);
            list += &format!("file {i}.png\noption framerate 60\nduration {dt:.7}\n")
        }
        list += &format!("file {}.png\noption framerate 60\n", j.frames.len() - 1);
        fs::write(dir.join("motion.txt"), list)?;
        vf += &format!(
            "[base];[MOTION:v]scale={}:{}[fx];[base][fx]overlay=eof_action=repeat:format=auto",
            j.plan.cfg["width"], j.plan.cfg["height"]
        )
    }
    if dir.join("sub.ass").exists() {
        vf += ",subtitles=sub.ass";
    }
    vf += ",format=yuv420p[out]";
    for codec in [
        "-c:v h264_nvenc -preset p4 -cq 18 -b:v 0",
        "-c:v libx264 -preset veryfast -crf 18",
    ] {
        if j.cancel.load(Relaxed) {
            break;
        }
        let mut ff = cmd("ffmpeg");
        ff.current_dir(dir).args(["-nostdin", "-v", "error"]);
        j.plan.inputs(&mut ff);
        if !j.frames.is_empty() {
            ff.args(["-f", "concat", "-safe", "0", "-i", "motion.txt"]);
        }
        if chapters {
            ff.args([
                "-f",
                "ffmetadata",
                "-i",
                "chapters.txt",
                "-map_chapters",
                &(j.plan.inputs.len() + usize::from(!j.frames.is_empty())).to_string(),
            ]);
        } else {
            ff.args(["-map_chapters", "-1"]);
        }
        let vf = vf.replace("MOTION", &j.plan.inputs.len().to_string());
        fs::write(dir.join("mix.ffgraph"), vf)?;
        let mut child = ff
            .args([
                "-filter_complex_threads",
                "4",
                "-filter_complex_script",
                "mix.ffgraph",
                "-map",
                "[out]",
                "-map",
                "[mix]",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-t",
                &j.dur.to_string(),
                "-movflags",
                "+faststart",
                "-progress",
                "pipe:1",
                "-nostats",
            ])
            .args(codec.split_whitespace())
            .args(["-y", "out.mp4"])
            .stdout(Stdio::piped())
            .stderr(fs::File::create(dir.join("log"))?)
            .spawn()?;
        for line in BufReader::new(child.stdout.take().unwrap())
            .lines()
            .map_while(Result::ok)
        {
            if j.cancel.load(Relaxed) {
                let _ = child.kill();
                break;
            }
            if let Some(n) = line
                .strip_prefix("out_time_us=")
                .and_then(|x| x.parse::<f64>().ok())
            {
                j.set("编码中", ((n / j.dur / 10000.) as u64).min(99))
            }
        }
        if child.wait()?.success() && !j.cancel.load(Relaxed) {
            let mut status = j.status.lock().unwrap();
            if j.cancel.load(Relaxed) {
                return Ok(());
            }
            fs::rename(dir.join("out.mp4"), &j.output)?;
            *status = json!({"phase":"已完成","progress":100});
            return Ok(());
        }
    }
    Err(fs::read_to_string(dir.join("log"))?.into())
}

fn launch(j: &mut Job) {
    j.pending = None;
    j.set("编码中", 0);
    let job = j.clone();
    std::thread::spawn(move || {
        let result = encode(&job);
        if job.cancel.load(Relaxed) {
            job.set("已取消", 0)
        } else if let Err(e) = result {
            let msg = e.to_string();
            let _ = fs::write(job.output.parent().unwrap().join("export-error.log"), &msg);
            *job.status.lock().unwrap() = json!({"phase":"导出失败","progress":0,"error":msg.chars().take(1024).collect::<String>()});
        }
        let _ = fs::remove_dir_all(&job.folder);
    });
}
fn report(key: &str, j: &Job) -> V {
    let status = j.status.lock().unwrap();
    let phase = match status["phase"].as_str().unwrap() {
        "准备中" => "preparing",
        "编码中" => "encoding",
        "已完成" => "completed",
        "已取消" => "cancelled",
        _ => "failed",
    };
    json!({"jobId":key,"projectId":j.k,"status":phase,"progress":status["progress"],"output":if phase=="completed"{Some(&j.output)}else{None},"error":status["error"]})
}
pub fn submit(s: &App, k: &str, p: &Project, b: &V) -> R<Response> {
    if !p.video.is_file() {
        return Err("原片离线".into());
    }
    let mut jobs = s.jobs.lock().unwrap();
    if jobs
        .values()
        .any(|j| matches!(j.phase().as_str(), "准备中" | "编码中"))
    {
        return Ok(err(409, "已有导出任务"));
    }
    let a = b["start"].as_f64().unwrap_or(0.);
    let end = b["end"].as_f64().unwrap_or(p.length(&p.state));
    let (key, mut j) = prepare(
        s,
        k,
        p,
        &json!({"a":a,"b":end,"settings":b["settings"],"subs":b["subtitles"]}),
    )?;
    let layers = composition::layers(&p.state, b["motion"] != false, b["subtitles"] != false);
    if layers
        .as_array()
        .unwrap()
        .iter()
        .any(|l| l["start"].as_f64().unwrap() < end && l["end"].as_f64().unwrap() > a)
    {
        j.pending =
            Some(json!({"settings":j.plan.cfg,"project":k,"id":key,"layers":layers,"a":a,"b":end}));
        let task = j.clone();
        std::thread::spawn(move || {
            while task.phase() == "准备中" {
                std::thread::sleep(std::time::Duration::from_secs(5));
                let mut st = task.status.lock().unwrap();
                if st["phase"] == "准备中"
                    && st["last"].as_u64().unwrap_or(0) + 90 < task.touched.elapsed().as_secs()
                {
                    *st = json!({"phase":"导出失败","progress":0,"error":"Motion 绘制超时，请打开工作台后重试"});
                    let _ = fs::remove_dir_all(&task.folder);
                }
            }
        });
    } else {
        launch(&mut j)
    }
    let res = report(&key, &j);
    jobs.insert(key, j);
    Ok(ok(res))
}
pub fn job_status(s: &App, key: &str, cancel: bool) -> R<Response> {
    let mut jobs = s.jobs.lock().unwrap();
    let Some(j) = jobs.get_mut(key) else {
        return Ok(err(404, "未知任务"));
    };
    if cancel {
        let mut st = j.status.lock().unwrap();
        if st["phase"] == "准备中" || st["phase"] == "编码中" {
            j.cancel.store(true, Relaxed);
            if st["phase"] == "准备中" {
                j.pending = None;
                *st = json!({"phase":"已取消","progress":0});
                let _ = fs::remove_dir_all(&j.folder);
            }
        }
    }
    Ok(ok(report(key, j)))
}
pub fn work(s: &App, b: &V) -> R<V> {
    let mut jobs = s.jobs.lock().unwrap();
    let Some(j) = jobs
        .values_mut()
        .find(|j| j.pending.is_some() && j.phase() == "准备中")
    else {
        return Ok(V::Null);
    };
    if b["op"] == "poll" {
        let mut v = j.pending.clone().unwrap();
        v["offset"] = json!(j.frames.len());
        return Ok(v);
    }
    if j.pending.as_ref().unwrap()["id"] != b["id"] || b["index"] != j.frames.len() {
        return Ok(V::Null);
    }
    match b["op"].as_str() {
        Some("frame") => {
            let data = STANDARD.decode(b["png"].as_str().ok_or("png")?)?;
            if !data.starts_with(b"\x89PNG") {
                return Err("PNG 无效".into());
            }
            let t = num(&b["t"])?;
            fs::write(j.folder.join(format!("{}.png", j.frames.len())), data)?;
            j.frames.push(t);
            j.status.lock().unwrap()["last"] = json!(j.touched.elapsed().as_secs());
        }
        Some("finish") if !j.frames.is_empty() => launch(j),
        Some("fail") => {
            j.pending = None;
            *j.status.lock().unwrap() =
                json!({"phase":"导出失败","progress":0,"error":"Motion 绘制失败"});
            let _ = fs::remove_dir_all(&j.folder);
        }
        _ => return Err("绘制指令无效".into()),
    }
    Ok(json!({"ok":true}))
}

pub fn peaks(path: &str) -> R<Vec<u8>> {
    let pcm = cmd("ffmpeg")
        .args([
            "-v", "error", "-i", path, "-vn", "-ar", "2000", "-ac", "1", "-f", "u8", "-",
        ])
        .output()?
        .stdout;
    let peaks = pcm
        .chunks(20)
        .map(|a| {
            a.iter()
                .map(|x| x.abs_diff(128))
                .max()
                .unwrap()
                .saturating_mul(2)
        })
        .collect::<Vec<_>>();
    Ok(peaks)
}
