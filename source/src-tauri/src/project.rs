use super::*;
pub fn parse(raw: &str) -> R<Vec<V>> {
    fn ts(s: &str) -> R<f64> {
        let mut t = 0.;
        for a in s.trim().replace(',', ".").split(':') {
            t = t * 60. + a.parse::<f64>()?
        }
        Ok((t * 1000.).round() / 1000.)
    }
    let mut rows = vec![];
    let mut prev = 0.;
    for block in raw.replace('\r', "").trim().split("\n\n") {
        if block.trim().is_empty() {
            continue;
        }
        let mut l = block.trim().lines().skip(1);
        let (a, b) = l
            .next()
            .and_then(|s| s.split_once(" --> "))
            .ok_or("SRT 格式错误")?;
        let (a, b) = (ts(a)?, ts(b)?);
        if a < prev || b <= a {
            return Err("字幕时间重叠".into());
        }
        prev = b;
        let z = l.next().ok_or("字幕为空")?;
        let j = l.collect::<Vec<_>>().join("\n");
        rows.push(if j.is_empty() {
            json!([a, b, z, ""])
        } else {
            json!([a, b, j, z])
        })
    }
    if rows.is_empty() {
        return Err("没有字幕".into());
    }
    Ok(rows)
}
pub fn stamp(t: f64) -> String {
    let n = (t * 1000.).round() as u64;
    format!(
        "{:02}:{:02}:{:02},{:03}",
        n / 3600000,
        n / 60000 % 60,
        n / 1000 % 60,
        n % 1000
    )
}
pub fn srt(rows: &[V], both: bool, a: f64, b: f64) -> String {
    let mut s = String::new();
    let mut n = 0;
    for r in rows {
        let (u, v) = (r[0].as_f64().unwrap().max(a), r[1].as_f64().unwrap().min(b));
        if u >= v || (both && r[2] == "" && r[3] == "") {
            continue;
        }
        n += 1;
        s += &format!("{n}\n{} --> {}\n", stamp(u - a), stamp(v - a));
        if both && r[3] != "" {
            s += r[3].as_str().unwrap();
            s += "\n"
        }
        s += r[2].as_str().unwrap();
        s += "\n\n";
    }
    s
}
pub fn resolve(p: &Project, d: &V) -> R<Vec<V>> {
    let mut rows = p.rows.clone();
    let mut prev = 0.;
    for (i, r) in rows.iter_mut().enumerate() {
        let k = i.to_string();
        let e = &d["edit"];
        if let Some(t) = e["times"].get(&k) {
            for j in 0..2 {
                r[j] = json!(num(&t[j])? / 1000.)
            }
        }
        for (j, f) in [(2, "edits"), (3, "zh")] {
            if let Some(x) = e[f].get(&k) {
                r[j] = json!(x.as_str().ok_or("字幕格式错误")?)
            }
        }
        let (a, b) = (num(&r[0])?, num(&r[1])?);
        if a < prev || b <= a || b > p.length(d) + 0.01 {
            return Err(format!("字幕 #{} 区间无效", i + 1).into());
        }
        prev = b;
    }
    Ok(rows)
}
pub fn check(p: &Project, d: &V) -> R<()> {
    resolve(p, d)?;
    let layers = d["layers"].as_array().ok_or("图层格式错误")?;
    if !d["code"].is_string() || layers.len() > 300 {
        return Err("Motion 数据错误".into());
    }
    for l in layers {
        let (a, b) = (num(&l["start"])?, num(&l["end"])?);
        if !matches!(
            l["type"].as_str(),
            Some("text" | "rect" | "circle" | "line" | "card" | "scene3d")
        ) || a < 0.
            || a >= b
            || b > 86400.
            || (!l["style"].is_null() && !l["style"].is_object())
        {
            return Err("图层无效".into());
        }
        if l["type"] == "scene3d" {
            for field in ["width", "height"] {
                if num(&l["style"][field])? <= 0. {
                    return Err("三维场景尺寸错误".into());
                }
            }
        }
        if l["type"] == "card" {
            let style = &l["style"];
            let asset = style["asset"].as_str().ok_or("缺少资料卡素材")?;
            if !asset.starts_with("Assets/")
                || asset.split('/').any(|part| part == "..")
                || asset.contains('\\')
            {
                return Err("资料卡素材路径无效".into());
            }
            if num(&style["width"])? <= 0. || num(&style["height"])? <= 0. {
                return Err("资料卡尺寸错误".into());
            }
        }
        if let Some(f) = l.get("frames") {
            for key in f.as_array().ok_or("无效动画")? {
                if !key["to"].is_object() || num(&key["at"])? < 0. || num(&key["sec"])? < 0. {
                    return Err("关键帧无效".into());
                }
            }
        }
    }
    Ok(())
}
pub fn card_version(p: &Project) -> Option<String> {
    let meta = fs::metadata(p.template.as_ref()?).ok()?;
    let stamp = meta
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    Some(format!("{}-{}", stamp.as_nanos(), meta.len()))
}

// Treat embedded project data as JSON only. Never evaluate project scripts on refresh.
pub fn card_snapshot(p: &Project) -> R<V> {
    let version = card_version(p).ok_or("未找到资料卡文件")?;
    if p.manifest.is_some() {
        let mut c = portable::cards(p)?;
        if card_version(p).as_deref() != Some(&version) {
            return Err("资料卡正在写入".into());
        }
        c["version"] = json!(version);
        return Ok(c);
    }
    let html = fs::read_to_string(p.template.as_ref().ok_or("无模板")?)?;
    let mut out = json!({"version":version});
    for line in html.lines() {
        if let Some((key, raw)) = line.strip_prefix("const ").and_then(|l| l.split_once('=')) {
            if matches!(
                key,
                "creditSlots"
                    | "creditInfo"
                    | "creditImages"
                    | "lifeCards"
                    | "chapterData"
                    | "placements"
            ) {
                out[key] = serde_json::from_str(raw.trim_end_matches(';'))?;
            }
        }
    }
    if card_version(p).as_deref() != Some(&version) {
        return Err("资料卡正在写入".into());
    }
    Ok(out)
}

pub fn page(s: &App, k: &str, p: &Project, list: V) -> R<String> {
    let version = card_version(p);
    let mut html = if p.manifest.is_some() {
        portable::page(p, k)?
    } else if let Some(f) = &p.template {
        fs::read_to_string(f)?
    } else {
        let mut text = include_str!("../../src/blank.html").replace("JP2sMx_T1dY", k);
        let cn: Vec<_> = p.rows.iter().map(|r| &r[3]).collect();
        let t: Vec<_> = p
            .rows
            .iter()
            .map(|r| {
                json!([
                    (r[0].as_f64().unwrap() * 1000.).round() as i64,
                    (r[1].as_f64().unwrap() * 1000.).round() as i64
                ])
            })
            .collect();
        let vals = json!({"cn":cn,"previousTimes":t,"creditSlots":[],"creditInfo":{},"creditImages":{},"chapterData":[[0,"起点"]],"lifeCards":{},"placements":[]});
        for (key, v) in vals.as_object().unwrap() {
            let pat = format!("const {key}=");
            if let Some(i) = text.find(&pat) {
                let j = i + text[i..].find('\n').ok_or("模板错误")?;
                text.replace_range(i..j, &format!("{pat}{}", safe(v)))
            }
        }
        text.replace(
            "WAVEFORM",
            &fs::read_to_string(s.home.join(format!("{k}.wave")))?,
        )
        .replace("4975.36", &p.duration.to_string())
        .replace("01:22:55", &stamp(p.duration)[..8])
        .replace("if(!t||!z)", "if(!t&&!z)")
    };
    if p.manifest.is_some() {
        html = html.replace(
            "img.src=creditImages[pic]",
            "img.dataset.cardImage=pic;img.src=creditImages[pic]",
        );
    }
    html = html.replace("yunframe.", "cloudframe.")
 .replace("const source=cards?creditSlots:chapterData","const source=cards?creditSlots:(YF.chapters?.length?YF.chapters.map(m=>[0,m.title]):chapterData)")
 .replace("const t=pointStart(n),end=cards?slotEnd(i):i+1<source.length?pointStart(source[i+1][0]):Infinity","const t=(cards?null:YF.chapters?.[i]?.time)??pointStart(n),end=cards?slotEnd(i):i+1<source.length?(YF.chapters?.[i+1]?.time??pointStart(source[i+1][0])):Infinity")
 .replace("const point={n,t,end,el}", "const point={n:(!cards&&YF.chapters?.length)?i+1:n,t,end,el}")
 .replace("textContent=chapterData.length","textContent=YF.chapters?.length||chapterData.length");
    html = html
        .replace(
            "fx=i=>data.fx[i]||data.base",
            "fx=i=>({...data.base,...data.fx[i]})",
        )
        .replace(
            "data.fx[idx]={...fx(idx),...d}",
            "data.fx[idx]={...data.fx[idx],...d}",
        )
        .replace(
            "function panel(){",
            "function panel(){window.syncStyleControls?.();",
        )
        .replace("data.fx[idx]=style", "data.fx[idx]={}")
        .replace(
            "cap.hidden=!visible;",
            "cap.style.translate=((f.x??50)-50)/.94+'% 0';cap.hidden=!visible;",
        );
    let mut boot = p.state.clone();
    boot["projects"] = list;
    boot["id"] = json!(k);
    boot["cardVersion"] = json!(version);
    boot["fps"] = json!(p.fps);
    boot["timeline"] = composition::snapshot(p);
    boot["extraLayers"] = composition::layers(&json!({"tracks":p.state["tracks"]}), true, true);
    if let Some(i) = html.find("function persist()") {
        let j = i + html[i..].find('\n').ok_or("模板错误")?;
        html.replace_range(i..j, "function persist(){window.studioSave?.()}")
    }
    // Older portable layouts embed their own icon renderer. Upgrade the view only.
    if let Some(i) = html.find("const icon=n=>'<svg") {
        if let Some(end) = html[i..].find('\n') {
            html.replace_range(i..i+end, "const icon=n=>window.studioIcon(n,18).outerHTML");
        }
    }
    Ok(html
        .replace("data.fx[i]?'✦':''", "data.fx[i]?icon('sparkles'):''")
        .replace("replaceChildren('✦')", "replaceChildren(window.studioIcon('sparkles'))")
        .replace("textContent='▶ 试听'", "replaceChildren(window.studioIcon('play'),'试听')")
        .replace("textContent='Ⅱ 暂停'", "replaceChildren(window.studioIcon('pause'),'暂停')")
        .replace(">▶ 试听</button>", " data-i=\"play\">试听</button>")
        .replace(">‹ 上句</button>", " data-i=\"left\">上句</button>")
        .replace(">下句 ›</button>", " data-i=\"right\">下句</button>")
        .replace("'/jp'", &format!("'/media/{k}/jp'"))
        .replace("'/video'", &format!("'/media/{k}/video'"))
        .replace(
            "try{let old=JSON.parse(localStorage.getItem(key));if(old?.id===key)data=old}catch{}",
            "Object.assign(data,YF.edit)",
        )
        .replace(
            "els[i]=el;",
            "el.dataset.index=i;el.title='右键菜单 · 双击对轴';els[i]=el;",
        )
        .replace("const peaks=Uint8Array.from(", "let peaks=Uint8Array.from(")
        .replace("init().catch(", "init().then(window.startStudio).catch(")
        .replacen(
            "</style>",
            "</style><link rel=\"stylesheet\" href=\"/studio.css\">",
            1,
        )
        .replacen(
            "<script>",
            &format!(
                "<script>const YF={};</script><script src=\"/studio.js\"></script><script>",
                safe(&boot)
            ),
            1,
        ))
}
pub(crate) fn safe(v: &V) -> String {
    v.to_string().replace('<', "\\u003c")
}
pub fn load(home: &Path, dir: &Path) -> R<BTreeMap<String, Project>> {
    let mut db = BTreeMap::new();
    let mut local = dir.join("projects.local");
    if !local.is_file() {
        local = home.join("projects.local");
    }
    let root = if local.is_file() {
        PathBuf::from(
            fs::read_to_string(local)?
                .trim()
                .trim_start_matches('\u{feff}'),
        )
    } else {
        if dir.join("Uninstall.exe").is_file() {
            home.join("Projects")
        } else {
            dir.parent().ok_or("缺少工程目录")?.to_owned()
        }
    };
    portable::discover(home, &root, &mut db);
    for (k, name, dur, fps) in [
        ("bCBLdvLw7zI", "二", 5360.048, 60.),
        ("JP2sMx_T1dY", "三", 4975.363, 59.94),
        ("HW49GpWirHc", "四", 6745.5, 60.),
    ] {
        let folder = root.join(k);
        let f = folder.join("index.html");
        if db.contains_key(k) || !portable::entries(&folder).is_empty() || !f.exists() {
            continue;
        }
        let rows = parse(&fs::read_to_string(
            folder.join(format!("字幕/{k}.zh-ja.srt")),
        )?)?;
        db.insert(
            k.into(),
            Project {
                name: format!("z² {name}周年直播"),
                video: folder.join(format!("{k}.mp4")),
                duration: dur,
                fps,
                template: Some(f),
                rows,
                state: state(home, k)?,
                ..Default::default()
            },
        );
    }
    let lib = home.join("library.json");
    if lib.exists() {
        let v: V = serde_json::from_slice(&fs::read(lib)?)?;
        for (k, val) in v.as_object().ok_or("项目库错误")? {
            if db.contains_key(k) {
                continue;
            }
            db.insert(
                k.clone(),
                Project {
                    name: val["name"].as_str().unwrap_or(k).into(),
                    video: PathBuf::from(val["video"].as_str().ok_or("路径错误")?),
                    duration: num(&val["duration"])?,
                    fps: num(&val["fps"])?,
                    rows: serde_json::from_slice(&fs::read(home.join(format!("{k}.cues")))?)?,
                    state: state(home, k)?,
                    ..Default::default()
                },
            );
        }
    }
    let ov = overrides(home).unwrap_or(json!({}));
    for (k, o) in ov.as_object().into_iter().flatten() {
        if let Some(p) = db.get_mut(k) {
            if let Some(n) = o["name"].as_str().filter(|_| p.manifest.is_none()) {
                p.name = n.into()
            }
            p.hidden = o["hidden"].as_bool().unwrap_or(false);
        }
    }
    Ok(db)
}
pub fn updated(home: &Path, k: &str, p: &Project) -> f64 {
    ["json", "cues", "publication.json"]
        .iter()
        .filter_map(|ext| fs::metadata(p.file(home, k, ext)).ok())
        .chain(p.template.iter().filter_map(|f| fs::metadata(f).ok()))
        .filter_map(|m| m.modified().ok())
        .filter_map(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64())
        .fold(0., f64::max)
}
pub fn overrides(home: &Path) -> R<V> {
    let f = home.join("overrides.json");
    let v: V = if f.exists() {
        serde_json::from_slice(&fs::read(f)?)?
    } else {
        json!({})
    };
    if v.is_object() {
        Ok(v)
    } else {
        Err("工程设置文件格式错误".into())
    }
}
pub fn save_overrides(home: &Path, v: &V) -> R<()> {
    atomic(&home.join("overrides.json"), v.to_string())
}
pub fn save_library(home: &Path, db: &BTreeMap<String, Project>) -> R<()> {
    let mut lib = json!({});
    for (key, p) in db.iter().filter(|(_, p)| p.template.is_none()) {
        lib[key] = json!({"name":p.name,"video":p.video,"duration":p.duration,"fps":p.fps})
    }
    atomic(&home.join("library.json"), lib.to_string())
}
pub fn state(home: &Path, k: &str) -> R<V> {
    let f = home.join(format!("{k}.json"));
    Ok(if f.exists() {
        serde_json::from_slice(&fs::read(f)?)?
    } else {
        json!({"rev":0,"edit":{},"code":"","layers":[],"cut":null})
    })
}
