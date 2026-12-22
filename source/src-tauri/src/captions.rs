use super::*;

fn time(seconds: f64) -> String {
    let c = (seconds * 100.).round() as u64;
    format!(
        "{}:{:02}:{:02}.{:02}",
        c / 360000,
        c / 6000 % 60,
        c / 100 % 60,
        c % 100
    )
}
fn color(value: &str) -> String {
    let x = value.trim_start_matches('#');
    if x.len() != 6 || !x.bytes().all(|c| c.is_ascii_hexdigit()) {
        return "FFFFFF".into();
    }
    format!("{}{}{}", &x[4..], &x[2..4], &x[..2])
}
fn clean(s: &str) -> String {
    s.replace('\\', "＼")
        .replace('{', "｛")
        .replace('}', "｝")
        .replace('\r', "")
        .replace('\n', "\\N")
}
pub fn ass(p: &Project, a: f64, b: f64) -> R<String> {
    let mut result=String::from("[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nScaledBorderAndShadow: yes\nWrapStyle: 0\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Microsoft YaHei,68,&H00FFFFFF,&H00FFFFFF,&H00592F10,&H00000000,-1,0,0,0,100,100,0,0,1,5,0,2,24,24,20,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n");
    let edit = &p.state["edit"];
    let mut any = false;
    for (i, row) in resolve(p, &p.state)?.iter().enumerate() {
        let start = num(&row[0])?.max(a);
        let end = num(&row[1])?.min(b);
        if start >= end || row[2] == "" && row[3] == "" {
            continue;
        }
        any = true;
        let local = &edit["fx"][i.to_string()];
        let val = |key: &str| local.get(key).unwrap_or(&edit["base"][key]);
        let n = |k: &str, default: f64| val(k).as_f64().unwrap_or(default);
        let x = (n("x", 50.).clamp(0., 100.) * 19.2).round() as i32;
        let y = (1080. - n("bottom", 2.).clamp(0., 95.) * 10.8).round() as i32;
        let size = (n("size", 100.).clamp(10., 400.) * 0.68).round() as i32;
        let ink = color(val("color").as_str().unwrap_or("#acf8ff"));
        let stroke = color(
            ["102f59", "11213e", "52274f", "3d2d57", "10223e"]
                .get(n("preset", 0.) as usize)
                .unwrap_or(&"102f59"),
        );
        let dur = ((end - start) * 1000.).round() as i32;
        let enter = val("anim").as_str().unwrap_or("none");
        let exit = val("outFx").as_str().unwrap_or("none");
        let intro = if enter == "none" { 0 } else { 320.min(dur / 2) };
        let outro = if exit == "none" {
            0
        } else {
            (n("outMs", 150.) as i32).clamp(0, dur / 2)
        };
        let tail = dur - outro;
        let pos = if enter == "rise" {
            format!("\\move({x},{},{x},{y},0,{intro})", y + 32)
        } else if exit == "float" {
            format!("\\move({x},{y},{x},{},{tail},{dur})", y - 36)
        } else {
            format!("\\pos({x},{y})")
        };
        let mut fx = format!("\\fad({intro},{outro})");
        if enter == "pop" {
            fx += &format!("\\fscx70\\fscy70\\t(0,{intro},\\fscx100\\fscy100)")
        }
        if exit == "shrink" {
            fx += &format!("\\t({tail},{dur},\\fscx65\\fscy65)")
        }
        if exit == "blur" {
            fx += &format!("\\t({tail},{dur},\\blur9)")
        }
        let zh = clean(row[3].as_str().unwrap_or(""));
        let original = clean(row[2].as_str().unwrap_or(""));
        let text = if zh.is_empty() {
            original
        } else if original.is_empty() {
            zh
        } else {
            format!("{zh}\\N{{\\fs{}\\1c&HFFFFFF&}}{original}", size * 74 / 100)
        };
        result+=&format!("Dialogue: 0,{},{},Default,,0,0,0,,{{{pos}{fx}\\fs{size}\\1c&H{ink}&\\3c&H{stroke}&}}{text}\n",time(start-a),time(end-a));
    }
    Ok(if any { result } else { String::new() })
}
