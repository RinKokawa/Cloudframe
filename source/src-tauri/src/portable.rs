use super::*;
use sha2::{Digest, Sha256};
pub const SCHEMA: &str = "https://cloudframe.tissue.studio/schemas/project/v1.json";
impl Project {
    pub fn root<'a>(&'a self, home: &'a Path) -> &'a Path {
        self.manifest
            .as_deref()
            .and_then(Path::parent)
            .unwrap_or(home)
    }
    pub fn file(&self, home: &Path, k: &str, ext: &str) -> PathBuf {
        if self.manifest.is_some() {
            self.root(home).join(match ext {
                "json" => "Timelines/main.json",
                "bak" => "Timelines/main.bak",
                "cues" => "Data/subtitles.json",
                "wave" => "Cache/audio.wave",
                "publication.json" => "Data/publication.json",
                "publication.bak" => "Data/publication.bak",
                "history.sqlite3" => ".cloudframe/history.sqlite3",
                _ => unreachable!(),
            })
        } else {
            home.join(format!("{k}.{ext}"))
        }
    }
}
fn read(f: &Path) -> R<V> {
    Ok(serde_json::from_slice(&fs::read(f)?)?)
}
pub fn entries(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|x| x.path())
        .filter(|f| {
            f.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("cloudframe"))
                && f.is_file()
        })
        .collect()
}
fn positive(x: &V) -> R<u64> {
    Ok(x.as_u64()
        .filter(|v| *v > 0)
        .ok_or("工程参数必须是正整数")?)
}
pub fn load_file(file: &Path) -> R<(String, Project)> {
    let file = if file.is_dir() {
        let files = entries(file);
        if files.len() != 1 {
            return Err("请选择唯一的 .cloudframe 文件".into());
        }
        files[0].clone()
    } else {
        file.to_owned()
    };
    if !file
        .extension()
        .is_some_and(|v| v.eq_ignore_ascii_case("cloudframe"))
    {
        return Err("请选择 .cloudframe 文件".into());
    }
    let dir = file.parent().ok_or("缺少工程目录")?;
    for relative in [
        "Data",
        "Timelines",
        "Assets",
        "Assets/Images",
        "Cache",
        ".cloudframe",
        "Exports",
        "Data/cards.json",
        "Data/chat.json",
        "Data/subtitles.json",
        "Data/publication.json",
        "Timelines/main.json",
        ".cloudframe/history.sqlite3",
        "Cache/audio.wave",
    ] {
        let item = dir.join(relative);
        if item.exists() && !item.canonicalize()?.starts_with(dir.canonicalize()?) {
            return Err("工程文件超出工程目录".into());
        }
    }
    let m = read(&file)?;
    if m["format"] != "cloudframe-project"
        || m["schemaVersion"] != 1
        || m["$schema"] != SCHEMA
        || m["activeTimeline"] != "main"
        || m["timelines"] != json!([{"id":"main","path":"Timelines/main.json"}])
        || m["assets"] != "Assets"
        || m["data"] != "Data"
        || m["motion"] != "Motion"
    {
        return Err("不支持的云帧工程格式或版本".into());
    }
    let k = m["id"].as_str().ok_or("缺少工程 ID")?;
    if k.is_empty()
        || k.len() > 64
        || !k
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c))
    {
        return Err("工程 ID 无效".into());
    }
    let settings = &m["settings"];
    for key in ["width", "height", "sampleRate"] {
        positive(&settings[key])?;
    }
    let fps = positive(&settings["fps"]["numerator"])? as f64
        / positive(&settings["fps"]["denominator"])? as f64;
    let path = Path::new(m["video"].as_str().ok_or("视频路径错误")?);
    if (!path.is_absolute()
        && !path
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_))))
        || !matches!(
            path.extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_ascii_lowercase()
                .as_str(),
            "mp4" | "mov" | "m4v"
        )
    {
        return Err("视频路径无效".into());
    }
    let rows: Vec<V> = serde_json::from_slice(&fs::read(dir.join("Data/subtitles.json"))?)?;
    if rows.is_empty() || rows.iter().any(|r| !r[2].is_string() || !r[3].is_string()) {
        return Err("字幕格式错误".into());
    }
    if !path.is_absolute()
        && dir.join(path).is_file()
        && !dir
            .join(path)
            .canonicalize()?
            .starts_with(dir.canonicalize()?)
    {
        return Err("原片路径超出工程目录".into());
    }
    let p = Project {
        manifest: Some(file.clone()),
        name: m["name"]
            .as_str()
            .filter(|v| !v.trim().is_empty())
            .ok_or("工程名为空")?
            .into(),
        video: dir.join(path),
        duration: num(&m["duration"])?,
        fps,
        rows,
        state: read(&dir.join("Timelines/main.json"))?,
        template: Some(dir.join("Data/cards.json")),
        ..Default::default()
    };
    if !p.state["rev"].is_u64()
        || !p.state["edit"].is_object()
        || !m["createdAt"].is_string()
        || !p.template.as_ref().unwrap().is_file()
    {
        return Err("工程数据不完整".into());
    }
    check(&p, &p.state)?;
    fs::create_dir_all(dir.join(".cloudframe"))?;
    Ok((k.into(), p))
}
fn recent(home: &Path) -> R<BTreeMap<String, PathBuf>> {
    let path = home.join("recent.json");
    if path.exists() {
        Ok(serde_json::from_slice(&fs::read(path)?)?)
    } else {
        Ok(BTreeMap::new())
    }
}
pub fn discover(home: &Path, root: &Path, db: &mut BTreeMap<String, Project>) {
    let mut paths = entries(root);
    for e in fs::read_dir(root).into_iter().flatten().flatten() {
        if e.path().is_dir() {
            paths.extend(entries(&e.path()))
        }
    }
    paths.extend(recent(home).unwrap_or_default().into_values());
    for path in paths {
        match load_file(&path) {
            Ok((k, p)) => {
                db.entry(k).or_insert(p);
            }
            Err(e) => eprintln!("{}: {e}", path.display()),
        }
    }
}
pub fn register(home: &Path, db: &mut BTreeMap<String, Project>, file: &Path) -> R<String> {
    let (k, p) = load_file(file)?;
    let f = p.manifest.as_ref().unwrap();
    if let Some(old) = db.get(&k) {
        if old.manifest.as_ref().and_then(|v| v.canonicalize().ok()) != Some(f.canonicalize()?) {
            return Err("工程 ID 与已打开的其他工程冲突".into());
        }
    }
    let mut paths = recent(home)?;
    paths.insert(k.clone(), f.clone());
    atomic(&home.join("recent.json"), serde_json::to_vec(&paths)?)?;
    let mut ov = overrides(home)?;
    if ov.as_object_mut().and_then(|o| o.remove(&k)).is_some() {
        save_overrides(home, &ov)?;
    }
    db.insert(k.clone(), p);
    Ok(k)
}
fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn image_path(dir: &Path, raw: &str) -> R<PathBuf> {
    let path = Path::new(raw);
    if path.is_absolute() {
        let b = raw.as_bytes();
        if b.get(1) != Some(&b':') || !b[0].is_ascii_alphabetic() || raw[2..].contains(':') {
            return Err("只支持本机图片路径".into());
        }
        return Ok(path.to_owned());
    }
    let name = raw
        .strip_prefix("Assets/Images/")
        .ok_or("图片应放在 Assets/Images 或使用绝对路径")?;
    if name.is_empty() || name.contains(['\\', '/', ':']) || matches!(name, "." | "..") {
        return Err("非法图片路径".into());
    }
    let f = dir.join(raw);
    if f.exists() && !f.canonicalize()?.starts_with(dir.canonicalize()?) {
        return Err("图片超出工程目录".into());
    }
    Ok(f)
}
fn mime(path: &Path) -> R<&'static str> {
    Ok(
        match path
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase()
            .as_str()
        {
            "jpg" | "jpeg" => "jpeg",
            "png" => "png",
            "webp" => "webp",
            "svg" => "svg+xml",
            "gif" => "gif",
            _ => return Err("不支持的图片格式".into()),
        },
    )
}
fn image_bytes(f: &Path) -> R<Vec<u8>> {
    let m = fs::metadata(f)?;
    if !m.is_file() || m.len() > 32 * 1024 * 1024 {
        return Err("请选择 32 MB 以内的图片".into());
    }
    let bytes = fs::read(f)?;
    let valid = match mime(f)? {
        "jpeg" => bytes.starts_with(&[255, 216, 255]),
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        "gif" => bytes.starts_with(b"GIF8"),
        "svg+xml" => std::str::from_utf8(&bytes).is_ok_and(|s| {
            s.trim_start_matches(['\u{feff}', ' ', '\r', '\n', '\t'])
                .starts_with("<svg")
                || s.trim_start().starts_with("<?xml") && s.contains("<svg")
        }),
        _ => false,
    };
    if !valid {
        return Err("图片内容与扩展名不匹配".into());
    }
    Ok(bytes)
}
fn image(dir: &Path, value: &V) -> R<V> {
    let f = image_path(dir, value.as_str().ok_or("图片路径无效")?)?;
    let kind = mime(&f)?;
    let bytes = image_bytes(&f)?;
    Ok(json!(format!(
        "data:image/{kind};base64,{}",
        STANDARD.encode(bytes)
    )))
}
pub fn references(p: &Project) -> R<V> {
    let f = p.template.as_ref().ok_or("缺少资料卡文件")?;
    let c = read(f)?;
    for v in c["creditImages"]
        .as_object()
        .ok_or("图片映射无效")?
        .values()
    {
        mime(&image_path(
            p.root(f),
            v.as_str().ok_or("图片引用必须为路径")?,
        )?)?;
    }
    Ok(c)
}
pub fn cards(p: &Project) -> R<V> {
    let f = p.template.as_ref().unwrap();
    let mut c = references(p)?;
    for v in c["creditImages"].as_object_mut().unwrap().values_mut() {
        *v=image(p.root(f),v).unwrap_or_else(|_|json!("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 100'%3E%3Ctext x='100' y='55' text-anchor='middle'%3E图片离线%3C/text%3E%3C/svg%3E"));
    }
    Ok(c)
}
pub fn save_image(dir: &Path, kind: &str, bytes: &[u8]) -> R<V> {
    let ext = match kind {
        "jpeg" => "jpg",
        "png" => "png",
        "svg+xml" => "svg",
        "webp" => "webp",
        "gif" => "gif",
        _ => return Err("不支持的图片格式".into()),
    };
    let name = format!("Assets/Images/{}.{ext}", digest(bytes));
    let f = image_path(dir, &name)?;
    fs::create_dir_all(f.parent().unwrap())?;
    if f.exists() {
        if fs::read(&f)? != bytes {
            return Err("同名资产内容异常，请检查图片".into());
        }
    } else {
        atomic(&f, bytes)?;
    }
    Ok(json!(name))
}
pub fn change_image(home: &Path, k: &str, p: &mut Project, b: &V, ui: bool) -> R<Response> {
    if p.manifest.is_none() {
        return Err("仅支持 .cloudframe 工程".into());
    }
    let file = p.template.as_ref().unwrap().clone();
    let key = b["key"]
        .as_str()
        .filter(|s| !s.is_empty() && *s != "__proto__")
        .ok_or("缺少图片键")?;
    let path = b["path"].as_str().ok_or("缺少图片路径")?;
    if !Path::new(path).is_absolute() {
        return Err("请选择绝对路径".into());
    }
    let dir = p.root(home);
    let f = image_path(dir, path)?;
    let bytes = image_bytes(&f)?;
    let mut c = references(p)?;
    let v = match b["mode"].as_str().unwrap_or("copy") {
        "copy" => save_image(dir, mime(&f)?, &bytes)?,
        "link" => json!(path),
        _ => return Err("未知导入模式".into()),
    };
    if b["version"].as_str().is_none() || b["version"].as_str() != card_version(p).as_deref() {
        return Ok(err(409, "资料卡已变化，请重新选择"));
    }
    if c["creditImages"][key] != v {
        c["creditImages"][key] = v.clone();
        history::update_cards(home, k, p, &c, ui, &b["version"])?;
    }
    Ok(ok(json!({"path":v,"version":card_version(p),"file":file})))
}
pub fn page(p: &Project, k: &str) -> R<String> {
    let dir = p.manifest.as_ref().unwrap().parent().unwrap();
    let mut text = if read(p.manifest.as_ref().unwrap())?["layout"] == "anniversary" {
        let bytes = fs::read(dir.join(".cloudframe/layout.html"))?;
        // Only the three reviewed anniversary shells may supply executable markup.
        if !matches!(
            digest(&bytes).to_ascii_uppercase().as_str(),
            "2D2F4EA927C65647595660D70E4A23DAAB59EC77AEBEBA3B82F3DC78787F91B4"
                | "B8DA2DDA0C10BE0BEB91A57AD9F4B1BD183782064040EAE2E0478E6A69F7F4E2"
                | "09A4AD762B4EF5502E87EA2ED64CB0069E043C061A3C1425D0B962874B8E9D42"
        ) {
            return Err("周年布局校验失败".into());
        }
        String::from_utf8(bytes)?
    } else {
        include_str!("../../src/blank.html")
            .replace("JP2sMx_T1dY", k)
            .replace("4975.36", &p.length(&p.state).to_string())
            .replace("01:22:55", &stamp(p.length(&p.state))[..8])
            .replace("if(!t||!z)", "if(!t&&!z)")
    };
    let mut chat = read(&dir.join("Data/chat.json"))?;
    if let Some(icons) = chat["chatIcons"].as_object_mut() {
        for v in icons.values_mut() {
            *v = image(dir, v)?;
        }
    }
    for (i, v) in chat["decorations"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        text = text.replace(
            &format!("CF_DECORATION_{i}_END"),
            image(dir, v)?.as_str().unwrap(),
        );
    }
    let mut vals = cards(p)?;
    vals["cn"] = json!(p.rows.iter().map(|r| &r[3]).collect::<Vec<_>>());
    vals["previousTimes"] = json!(p
        .rows
        .iter()
        .map(|r| [0, 1].map(|j| (r[j].as_f64().unwrap_or_default() * 1000.).round() as i64))
        .collect::<Vec<_>>());
    for key in ["previousTimes", "chatIcons", "replayData"] {
        if let Some(v) = chat.get(key) {
            vals[key] = v.clone();
        }
    }
    let wave = fs::read_to_string(p.wave(dir, k)).unwrap_or_default();
    STANDARD.decode(&wave)?;
    let mut out = String::new();
    for line in text.split_inclusive('\n') {
        if let Some((key, _)) = line.strip_prefix("const ").and_then(|s| s.split_once('=')) {
            if matches!(
                key,
                "creditSlots"
                    | "creditImages"
                    | "creditInfo"
                    | "lifeCards"
                    | "chapterData"
                    | "placements"
                    | "cn"
                    | "previousTimes"
                    | "chatIcons"
                    | "replayData"
            ) {
                if let Some(v) = vals.get(key) {
                    out.push_str(&format!("const {key}={}\n", safe(v)));
                    continue;
                }
            }
        }
        out.push_str(&line.replace("WAVEFORM", &wave));
    }
    Ok(out)
}
