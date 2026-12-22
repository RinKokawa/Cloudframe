use super::*;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

fn open_db(home: &Path, k: &str, p: &Project) -> R<Connection> {
    let db = Connection::open(p.file(home, k, "history.sqlite3"))?;
    db.execute_batch("PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS objects(hash TEXT PRIMARY KEY,data BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY, stamp INTEGER DEFAULT(CAST(unixepoch('subsec')*1000 AS INTEGER)),actor TEXT,label TEXT,kind TEXT,doc TEXT);
 CREATE TABLE IF NOT EXISTS pending(id INTEGER PRIMARY KEY,mode TEXT,stamp TEXT);")?;
    Ok(db)
}
fn store(db: &Connection, v: &V) -> R<V> {
    let bytes = serde_json::to_vec(v)?;
    let hash = STANDARD.encode(Sha256::digest(&bytes));
    db.execute(
        "INSERT OR IGNORE INTO objects VALUES(?,?)",
        params![hash, bytes],
    )?;
    Ok(json!(hash))
}
fn read(db: &Connection, key: &V) -> R<V> {
    let data: Vec<u8> = db.query_row(
        "SELECT data FROM objects WHERE hash=?",
        [key.as_str().ok_or("缺少历史对象")?],
        |r| r.get(0),
    )?;
    Ok(serde_json::from_slice(&data)?)
}
// Unchanged maps, scripts and layers are shared across edits. Media stays outside the database.
fn pack(db: &Connection, d: &V) -> R<V> {
    let mut x = d.clone();
    if let Some(edit) = x.get_mut("edit").and_then(V::as_object_mut) {
        for value in edit.values_mut() {
            *value = store(db, value)?;
        }
    }
    for key in ["edit", "layers", "cut", "code", "tracks", "chapters"] {
        if let Some(val) = x.get_mut(key) {
            *val = store(db, val)?;
        }
    }
    Ok(x)
}
fn unpack(db: &Connection, d: &V) -> R<V> {
    let mut x = d.clone();
    for key in ["edit", "layers", "cut", "code", "tracks", "chapters"] {
        if let Some(val) = x.get_mut(key) {
            *val = read(db, val)?;
        }
    }
    if let Some(edit) = x.get_mut("edit").and_then(V::as_object_mut) {
        for value in edit.values_mut() {
            *value = read(db, value)?;
        }
    }
    Ok(x)
}
fn cards(db: &Connection, p: &Project) -> R<V> {
    if p.template.is_none() {
        return Ok(V::Null);
    }
    if p.manifest.is_some() {
        return store(db, &portable::references(p)?);
    }
    let mut c = card_snapshot(p)?;
    c.as_object_mut().unwrap().remove("version");
    if let Some(images) = c["creditImages"].as_object_mut() {
        for v in images.values_mut() {
            *v = store(db, v)?
        }
    }
    store(db, &c)
}
fn head(db: &Connection) -> R<i64> {
    Ok(db.query_row("SELECT coalesce(max(id),0) FROM versions", [], |r| r.get(0))?)
}
fn doc(db: &Connection, id: i64) -> R<V> {
    let s: String = db
        .query_row("SELECT doc FROM versions WHERE id=?", [id], |r| r.get(0))
        .optional()?
        .ok_or("历史记录不存在")?;
    Ok(serde_json::from_str(&s)?)
}
fn append(db: &Connection, x: &V, actor: &str, kind: &str, label: &str) -> R<i64> {
    db.execute(
        "INSERT INTO versions(actor,kind,label,doc) VALUES(?,?,?,?)",
        params![actor, kind, label, x.to_string()],
    )?;
    Ok(db.last_insert_rowid())
}
fn write_json(path: &Path, v: &V) -> R<()> {
    if path.exists() {
        let bytes = fs::read(path)?;
        if serde_json::from_slice::<V>(&bytes)? == *v {
            return Ok(());
        }
        atomic(&path.with_extension("bak"), bytes)?;
    }
    atomic(path, serde_json::to_vec(v)?)
}
fn template(db: &Connection, p: &Project, key: &V) -> R<String> {
    let mut c = read(db, key)?;
    if p.manifest.is_some() {
        return Ok(serde_json::to_string_pretty(&c)?);
    }
    if let Some(images) = c["creditImages"].as_object_mut() {
        for v in images.values_mut() {
            *v = read(db, v)?
        }
    }

    let html = fs::read_to_string(p.template.as_ref().ok_or("缺少资料卡模板")?)?;
    let mut output = String::new();
    let mut fields = c.as_object().ok_or("资料卡数据错误")?.clone();
    for line in html.split_inclusive('\n') {
        if let Some((name, _)) = line.strip_prefix("const ").and_then(|s| s.split_once('=')) {
            if let Some(value) = fields.remove(name) {
                output.push_str(&format!("const {name}={}\n", project::safe(&value)));
                continue;
            }
        }
        output.push_str(line);
    }
    if !fields.is_empty() {
        return Err("模板字段已改变，无法安全恢复".into());
    }
    Ok(output)
}
// SQLite commits the new revision and its pending file writes together.
// Replaying after interruption is idempotent, including the template replacement.
fn finish(db: &Connection, home: &Path, k: &str, p: &mut Project) -> R<()> {
    let job: Option<(i64, String, Option<String>)> = db
        .query_row("SELECT id,mode,stamp FROM pending", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .optional()?;
    if let Some((id, mode, stamp)) = job {
        let x = doc(db, id)?;
        if mode == "cards" && cards(db, p)? != x["cards"] {
            if stamp != card_version(p) {
                return Err("恢复期间资料卡被外部修改，请先核对模板".into());
            }
            let html = template(db, p, &x["cards"])?;
            if stamp != card_version(p) {
                return Err("模板发生变化".into());
            }
            atomic(p.template.as_ref().unwrap(), html)?;
        }
        if mode != "state" {
            write_json(&p.file(home, k, "publication.json"), &read(db, &x["pub"])?)?
        }
        if mode != "publication" {
            let state = unpack(db, &x["state"])?;
            write_json(&p.file(home, k, "json"), &state)?;
            composition::sync(p, &state)?;
            p.state = state;
        }
        db.execute("DELETE FROM pending WHERE id=?", [id])?;
        if mode == "cards" {
            p.history_stamp = card_version(p);
        }
    }
    Ok(())
}
// Convert the original object graph once. Write each asset before committing its
// reference so that an interrupted transaction can always be retried.
fn migrate_images(db: &mut Connection, p: &Project) -> R<()> {
    let Some(file) = &p.manifest else {
        return Ok(());
    };
    if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? != 0 {
        return Ok(());
    }
    let tx = db.transaction()?;
    let mut converted = BTreeMap::new();
    let mut remove = std::collections::BTreeSet::<String>::new();
    let mut stmt = tx.prepare("SELECT id,doc FROM versions")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    for (id, raw) in rows {
        let mut x: V = serde_json::from_str(&raw)?;
        let Some(key) = x["cards"].as_str().map(String::from) else {
            continue;
        };
        if !converted.contains_key(&key) {
            let mut c = read(&tx, &x["cards"])?;
            for v in c["creditImages"]
                .as_object_mut()
                .ok_or("历史图片映射无效")?
                .values_mut()
            {
                let hash = v.as_str().ok_or("历史图片错误")?.to_owned();
                if hash.starts_with("Assets/Images/") || Path::new(&hash).is_absolute() {
                    continue;
                }
                let data = read(&tx, v)?;
                let (kind, encoded) = data
                    .as_str()
                    .and_then(|s| s.strip_prefix("data:image/"))
                    .and_then(|s| s.split_once(";base64,"))
                    .ok_or("历史图片编码无效")?;
                *v =
                    portable::save_image(file.parent().unwrap(), kind, &STANDARD.decode(encoded)?)?;
                remove.insert(hash);
            }
            let next = store(&tx, &c)?;
            if next != x["cards"] {
                remove.insert(key.clone());
            }
            converted.insert(key.clone(), next);
        }
        x["cards"] = converted[&key].clone();
        tx.execute(
            "UPDATE versions SET doc=? WHERE id=?",
            params![x.to_string(), id],
        )?;
    }
    for key in converted
        .keys()
        .filter(|k| remove.contains(*k))
        .chain(remove.iter().filter(|k| !converted.contains_key(*k)))
    {
        tx.execute("DELETE FROM objects WHERE hash=?1 AND NOT EXISTS(SELECT 1 FROM versions WHERE instr(doc,?1)) AND NOT EXISTS(SELECT 1 FROM objects WHERE instr(data,CAST(?1 AS BLOB)))",[key])?;
    }
    tx.execute_batch("PRAGMA user_version=1")?;
    tx.commit()?;
    if !remove.is_empty() {
        db.execute_batch("VACUUM")?;
    }
    Ok(())
}
pub fn update_cards(home: &Path, k: &str, p: &mut Project, c: &V, ui: bool, expected: &V) -> R<()> {
    let mut db = sync(home, k, p)?;
    if expected.as_str() != p.history_stamp.as_deref() || p.history_stamp != card_version(p) {
        return Err("资料卡已变化，请重试".into());
    }
    let tx = db.transaction()?;
    let mut x = doc(&tx, head(&tx)?)?;
    x["cards"] = store(&tx, c)?;
    let id = append(
        &tx,
        &x,
        if ui { "user" } else { "agent" },
        "cards",
        "更新资料卡图片",
    )?;
    tx.execute(
        "INSERT INTO pending VALUES(?,'cards',?)",
        params![id, p.history_stamp],
    )?;
    tx.commit()?;
    finish(&db, home, k, p)
}
pub fn sync(home: &Path, k: &str, p: &mut Project) -> R<Connection> {
    let mut db = open_db(home, k, p)?;
    migrate_images(&mut db, p)?;
    if head(&db)? == 0 {
        p.tracked = false;
    }
    finish(&db, home, k, p)?;
    let stamp = card_version(p);
    if p.template.is_some() && stamp.is_none() {
        return Err("资料卡文件不可用".into());
    }
    if !p.tracked || stamp != p.history_stamp {
        let tx = db.transaction()?;
        let id = head(&tx)?;
        let base = store(&tx, &json!(p.rows))?;
        let mut x = json!({"base":base,"cards":cards(&tx,p)?,"state":pack(&tx,&p.state)?,"pub":store(&tx,&load_publication(home,k,p)?)?});
        if stamp != card_version(p) {
            return Err("资料卡正在更新".into());
        }
        if id == 0 {
            if let Some(old) = fs::read(p.file(home, k, "bak"))
                .ok()
                .and_then(|s| serde_json::from_slice::<V>(&s).ok())
            {
                if old["rev"].is_u64() && old["rev"] != p.state["rev"] && check(p, &old).is_ok() {
                    x["state"] = pack(&tx, &old)?;
                    append(
                        &tx,
                        &x,
                        "system",
                        "legacy",
                        "旧备份 · 仅剪辑，资料卡与文案沿用导入时内容",
                    )?;
                    x["state"] = pack(&tx, &p.state)?;
                }
            }
            append(&tx, &x, "system", "initial", "启用历史记录")?;
        } else if doc(&tx, id)? != x {
            append(&tx, &x, "external", "external", "外部文件更新")?;
        }
        tx.commit()?;
        p.tracked = true;
        p.history_stamp = stamp;
    }
    Ok(db)
}
pub fn save(
    home: &Path,
    k: &str,
    p: &mut Project,
    ui: bool,
    kind: &str,
    next: &V,
    label: &str,
) -> R<()> {
    let mut db = sync(home, k, p)?;
    let tx = db.transaction()?;
    let mut x = doc(&tx, head(&tx)?)?;
    if kind == "publication" {
        x["pub"] = store(&tx, next)?
    } else {
        x["state"] = pack(&tx, next)?
    }
    let id = append(&tx, &x, if ui { "user" } else { "agent" }, kind, label)?;
    tx.execute(
        "INSERT INTO pending VALUES(?,?,NULL)",
        params![
            id,
            if kind == "publication" {
                "publication"
            } else {
                "state"
            }
        ],
    )?;
    tx.commit()?;
    p.tracked = false;
    finish(&db, home, k, p)?;
    p.tracked = true;
    Ok(())
}
fn diff(db: &Connection, p: &Project, a: &V, b: &V) -> R<V> {
    let mut out = Vec::new();
    let mut change = |label: String, x: &V, y: &V| {
        if x != y {
            out.push(json!({"label":label,"before":x,"after":y}))
        }
    };
    let left = unpack(db, &a["state"])?;
    let right = unpack(db, &b["state"])?;
    let rows = |x: &V, state: &V| -> R<Vec<V>> {
        let mut base = Project {
            duration: p.duration,
            ..Default::default()
        };
        base.rows = serde_json::from_value(read(db, &x["base"])?)?;
        resolve(&base, state)
    };
    let l = rows(a, &left)?;
    let r = rows(b, &right)?;
    for i in 0..l.len().max(r.len()) {
        let x = l.get(i).unwrap_or(&V::Null);
        let y = r.get(i).unwrap_or(&V::Null);
        for (j, title) in ["开始时间", "结束时间", "原文", "中文"].iter().enumerate() {
            change(format!("#{} {title}", i + 1), &x[j], &y[j]);
        }
    }
    for (key, name) in [
        ("code", "Motion 脚本"),
        ("layers", "动效图层"),
        ("tracks", "独立轨道"),
        ("chapters", "章节"),
        ("settings", "工程规格"),
        ("muteSource", "主轨静音"),
        ("hideSource", "主画面隐藏"),
        ("background", "背景色"),
        ("cut", "剪辑区间"),
    ] {
        change(name.into(), &left[key], &right[key]);
    }
    let mut other = |name: &str, x: &V, y: &V, skip: &[&str]| {
        let keys = x
            .as_object()
            .into_iter()
            .chain(y.as_object())
            .flat_map(|o| o.keys())
            .collect::<std::collections::BTreeSet<_>>();
        for key in keys {
            if !skip.contains(&key.as_str()) {
                let field = match key.as_str() {
                    "pinned" => "置顶评论",
                    "description" => "视频简介",
                    "base" => "全片样式",
                    "ending" => "片尾",
                    "fx" => "单句特效",
                    "clips" => "主视频片段",
                    "placements" => "布局",
                    "chapterData" => "章节",
                    "lifeCards" => "卡片样式",
                    _ => key.as_str(),
                };
                change(format!("{name} · {field}"), &x[key], &y[key])
            }
        }
    };
    other(
        "特效与设置",
        &left["edit"],
        &right["edit"],
        &["edits", "times", "zh", "id"],
    );
    other(
        "发布文案",
        &read(db, &a["pub"])?,
        &read(db, &b["pub"])?,
        &["rev"],
    );
    if a["cards"] != b["cards"] {
        let x = read(db, &a["cards"])?;
        let y = read(db, &b["cards"])?;
        other(
            "资料卡",
            &x,
            &y,
            &["creditImages", "creditInfo", "creditSlots"],
        );
        let slots = |c: &V| {
            let mut by_card = json!({});
            for slot in c["creditSlots"].as_array().into_iter().flatten() {
                for key in slot
                    .as_array()
                    .into_iter()
                    .flatten()
                    .skip(2)
                    .filter_map(V::as_str)
                {
                    let title = y["creditInfo"][key][1]
                        .as_str()
                        .or_else(|| x["creditInfo"][key][1].as_str())
                        .unwrap_or(key);
                    let ranges = by_card
                        .as_object_mut()
                        .unwrap()
                        .entry(format!("{title} ({key})"))
                        .or_insert(json!([]));
                    ranges
                        .as_array_mut()
                        .unwrap()
                        .push(json!(format!("#{} – #{}", slot[0], slot[1])));
                }
            }
            by_card
        };
        other("资料卡区间", &slots(&x), &slots(&y), &[]);
        other("卡片文案", &x["creditInfo"], &y["creditInfo"], &[]);
        other("卡片图片", &x["creditImages"], &y["creditImages"], &[]);
    }
    Ok(json!(out))
}
pub fn handle_history(
    s: &App,
    k: &str,
    p: &mut Project,
    ui: bool,
    op: &str,
    get: bool,
    b: &V,
) -> R<Response> {
    let mut db = sync(&s.home, k, p)?;
    let last = head(&db)?;
    let actor = if ui { "user" } else { "agent" };
    let target = || b["id"].as_i64().ok_or("缺少历史编号");
    if get && op == "history" {
        let mut stmt =
            db.prepare("SELECT id,stamp,actor,kind,label FROM versions ORDER BY id DESC")?;
        let entries=stmt.query_map([],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"time":r.get::<_,i64>(1)?,"actor":r.get::<_,String>(2)?,"kind":r.get::<_,String>(3)?,"label":r.get::<_,String>(4)?})))?.collect::<Result<Vec<_>,_>>()?;
        return Ok(ok(
            json!({"head":last,"rev":p.state["rev"],"entries":entries}),
        ));
    }
    if get {
        return Ok(err(405, "请使用 POST"));
    }
    if op == "history/diff" {
        let to = b["to"].as_i64().unwrap_or(last);
        return Ok(ok(
            json!({"head":last,"to":to,"changes":diff(&db,p,&doc(&db,target()?)?,&doc(&db,to)?)?}),
        ));
    }
    if b["head"] != last || b["rev"] != p.state["rev"] {
        return Ok(err(409, "工程已更新，请重新载入历史后再操作"));
    }
    let mut x = doc(&db, last)?;
    if op == "history/snapshot" {
        let title = b["name"].as_str().unwrap_or("").trim();
        if title.is_empty() || title.chars().count() > 80 {
            return Err("快照名需为 1–80 个字符".into());
        }
        return Ok(ok(
            json!({"head":append(&db,&x,actor,"snapshot",title)?,"rev":p.state["rev"]}),
        ));
    }
    if op != "history/restore" {
        return Ok(err(404, "未知历史接口"));
    }
    if media::busy_for(s, k) || (!ui && p.live["draft"] == true) {
        return Ok(err(409, "请先结束导出或保存草稿"));
    }
    let id = target()?;
    let old = doc(&db, id)?;
    if old["base"] != x["base"] {
        return Ok(err(409, "基础字幕文件已改变，不能按旧序号覆盖"));
    }
    let mut state = unpack(&db, &old["state"])?;
    check(p, &state)?;
    state["rev"] = json!(p.state["rev"].as_u64().ok_or("版本无效")? + 1);
    let mut publication = read(&db, &old["pub"])?;
    publication["rev"] = json!(
        load_publication(&s.home, k, p)?["rev"]
            .as_u64()
            .ok_or("文案版本无效")?
            + 1
    );
    let mode = if old["cards"] != x["cards"] {
        template(&db, p, &old["cards"])?;
        "cards"
    } else {
        "restore"
    };
    if p.history_stamp != card_version(p) {
        return Ok(err(409, "资料卡已更新，请重试"));
    }
    let tx = db.transaction()?;
    x["state"] = pack(&tx, &state)?;
    x["pub"] = store(&tx, &publication)?;
    x["cards"] = old["cards"].clone();
    let new = append(&tx, &x, actor, "restore", &format!("恢复至记录 #{id}"))?;
    tx.execute(
        "INSERT INTO pending VALUES(?,?,?)",
        params![new, mode, p.history_stamp],
    )?;
    tx.commit()?;
    p.tracked = false;
    finish(&db, &s.home, k, p)?;
    p.tracked = true;
    Ok(ok(json!({"head":new,"rev":p.state["rev"]})))
}
