use super::*;
use std::{
    io::{BufRead, BufReader},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering::Relaxed},
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
pub async fn video(path: PathBuf, range: &str) -> R<Response> {
    let mut f = tokio::fs::File::open(path).await?;
    let n = f.metadata().await?.len();
    let (mut a, mut b) = (0, n - 1);
    let mut out = Response::builder()
        .header("Content-Type", "video/mp4")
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
fn cmd(name: &str) -> Command {
    let mut c = Command::new(name);
    c.creation_flags(0x08000000);
    c
}
pub fn import(s: &App) -> R<Response> {
    let output=cmd("powershell.exe").args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object Windows.Forms.OpenFileDialog; $d.Filter='Video|*.mp4;*.m4v;*.mov';if($d.ShowDialog() -eq 'OK'){$d.FileName; $d.FileName='';$d.Title='SRT (Cancel to skip)';$d.Filter='SRT|*.srt';if($d.ShowDialog() -eq 'OK'){$d.FileName}}"#]).output()?;
    let files = String::from_utf8(output.stdout)?;
    let mut paths = files.trim_start_matches('\u{feff}').lines();
    let Some(path) = paths.next() else {
        return Ok(ok(json!({})));
    };
    let probe = cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "format=duration:stream=avg_frame_rate",
            "-of",
            "json",
            path,
        ])
        .output()?;
    let meta: V = serde_json::from_slice(&probe.stdout)?;
    let dur: f64 = meta["format"]["duration"]
        .as_str()
        .ok_or("无法读取视频")?
        .parse()?;
    let (n, d) = meta["streams"][0]["avg_frame_rate"]
        .as_str()
        .and_then(|v| v.split_once('/'))
        .unwrap_or(("30", "1"));
    let fps = n.parse::<f64>()? / d.parse::<f64>()?;
    let fps = if fps.is_finite() && fps > 0. {
        fps
    } else {
        30.
    };
    let rows = if let Some(sub) = paths.next() {
        parse(&fs::read_to_string(sub)?)?
    } else {
        vec![json!([0, dur.min(3.), "新字幕", ""])]
    };
    if num(&rows.last().unwrap()[1])? > dur + 0.01 {
        return Err("字幕超出视频长度".into());
    }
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
    let k = format!("local_{}", &id()[..12]);
    atomic(&s.home.join(format!("{k}.wave")), STANDARD.encode(peaks))?;
    atomic(
        &s.home.join(format!("{k}.cues")),
        serde_json::to_vec(&rows)?,
    )?;
    let mut db = s.db.lock().unwrap();
    db.insert(
        k.clone(),
        Project {
            video: path.into(),
            name: Path::new(path)
                .file_stem()
                .unwrap()
                .to_string_lossy()
                .into(),
            duration: dur,
            fps,
            rows,
            state: state(&s.home, &k)?,
            ..Default::default()
        },
    );
    let mut lib = json!({});
    for (key, p) in db.iter().filter(|(_, p)| p.template.is_none()) {
        lib[key] = json!({"name":p.name,"video":p.video,"duration":p.duration,"fps":p.fps})
    }
    atomic(&s.home.join("library.json"), lib.to_string())?;
    Ok(ok(json!({"id":k})))
}
#[derive(Clone)]
pub struct Job {
    folder: PathBuf,
    k: String,
    a: f64,
    dur: f64,
    frames: Vec<f64>,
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
pub fn render(s: &App, k: &str, p: &Project, b: V) -> R<Response> {
    let mut jobs = s.jobs.lock().unwrap();
    let op = b["op"].as_str().ok_or("op")?;
    if op == "create" {
        let a = num(&b["a"])?;
        let end = num(&b["b"])?;
        if a < 0. || end - a < 0.08 || end > p.duration + 0.1 {
            return Err("导出区间无效".into());
        }
        let key = id();
        let folder = s.home.join(&key);
        fs::create_dir(&folder)?;
        if b["subs"] != false {
            let sub = srt(&resolve(p, &p.state)?, true, a, end);
            if !sub.is_empty() {
                fs::write(folder.join("sub.srt"), sub)?
            }
        }
        let job = Job {
            folder,
            k: k.into(),
            a,
            dur: end - a,
            frames: vec![],
            status: Arc::new(Mutex::new(json!({"phase":"准备中","progress":0}))),
            cancel: Arc::default(),
        };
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
            j.set("编码中", 0);
            let job = j.clone();
            let video = p.video.clone();
            let home = s.home.clone();
            let name = format!("{k}_{}.mp4", &key[..10]);
            std::thread::spawn(move || {
                let res = encode(&job, &video, &home, &name);
                if job.cancel.load(Relaxed) {
                    job.set("已取消", 0)
                } else if let Err(e) = res {
                    let _ = fs::write(home.join("export-error.log"), e.to_string());
                    job.set("导出失败", 0)
                } else {
                    job.set("已完成", 100)
                }
                let _ = fs::remove_dir_all(&job.folder);
            });
        }
        _ => {}
    }
    let v = j.status.lock().unwrap().clone();
    Ok(ok(v))
}
fn encode(j: &Job, video: &Path, home: &Path, name: &str) -> R<()> {
    let dir = &j.folder;
    let out = home.join("Exports");
    fs::create_dir_all(&out)?;
    let mut vf = String::from("[0:v]setpts=PTS-STARTPTS,scale=1920:1080:flags=bicubic,setsar=1");
    if !j.frames.is_empty() {
        let mut list = String::from("ffconcat version 1.0\n");
        for (i, t) in j.frames.iter().enumerate() {
            let dt = (j.frames.get(i + 1).unwrap_or(&j.dur) - t).max(0.001);
            list += &format!("file {i}.png\noption framerate 60\nduration {dt:.7}\n")
        }
        list += &format!("file {}.png\noption framerate 60\n", j.frames.len() - 1);
        fs::write(dir.join("motion.txt"), list)?;
        vf += "[base];[base][1:v]overlay=eof_action=repeat:format=auto"
    }
    if dir.join("sub.srt").exists() {
        vf+=",subtitles=sub.srt:force_style='FontName=Microsoft YaHei,FontSize=17,PrimaryColour=&H00FFF5CC,OutlineColour=&H00201108,Outline=1.35,Shadow=0,Bold=1,MarginV=11'"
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
        ff.current_dir(dir)
            .args([
                "-nostdin",
                "-v",
                "error",
                "-ss",
                &j.a.to_string(),
                "-t",
                &j.dur.to_string(),
                "-i",
            ])
            .arg(video);
        if !j.frames.is_empty() {
            ff.args(["-f", "concat", "-safe", "0", "-i", "motion.txt"]);
        }
        let mut child = ff
            .args([
                "-filter_complex_threads",
                "4",
                "-filter_complex",
                &vf,
                "-map",
                "[out]",
                "-map",
                "0:a:0?",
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
            fs::rename(dir.join("out.mp4"), out.join(name))?;
            return Ok(());
        }
    }
    Err(fs::read_to_string(dir.join("log"))?.into())
}
