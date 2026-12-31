//! The operation table drives both discovery and the bearer access boundary.
use crate::{json, BTreeMap, V};
use std::sync::OnceLock;
use utoipa::{OpenApi, ToSchema};

#[allow(dead_code, non_snake_case)]
mod models {
    use super::*;
    use serde::Deserialize;
    use serde_json::Value;
    // Dynamic JSON objects keep the extensible editor fields intact.

    #[derive(ToSchema)]
    pub struct Error {
        error: String,
    }
    #[derive(ToSchema)]
    pub struct Health {
        app: String,
        version: String,
    }
    #[derive(ToSchema)]
    pub struct ProjectInfo {
        id: String,
        name: String,
        rev: u64,
        duration: f64,
        fps: f64,
        cues: u64,
        builtin: bool,
        hidden: bool,
        /// Unix 时间（秒）
        updated: f64,
        video: String,
        manifest: Option<String>,
        offline: bool,
        wave: bool,
    }
    #[derive(ToSchema)]
    pub struct Last {
        id: String,
    }
    #[derive(ToSchema)]
    pub struct Output {
        name: String,
        size: u64,
        at: f64,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct Overview {
        projects: u64,
        hidden: u64,
        cues: u64,
        edits: u64,
        bytes: u64,
        exports: Vec<Output>,
        exportsTotal: u64,
        api: String,
        dataDir: String,
        tokenPath: String,
        version: String,
    }
    #[derive(ToSchema)]
    pub struct Entry {
        id: i64,
        actor: String,
        label: String,
        kind: String,
        /// Unix 时间（毫秒）
        time: i64,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct Summary {
        status: Option<String>,
        favorite: Option<bool>,
        entries: Vec<Entry>,
        cards: Option<u64>,
        layers: Option<u64>,
        historyBytes: u64,
    }
    #[derive(ToSchema)]
    pub struct History {
        head: i64,
        rev: u64,
        entries: Vec<Entry>,
    }
    #[derive(ToSchema)]
    pub struct Tip {
        head: i64,
        rev: u64,
    }
    #[derive(ToSchema)]
    pub struct Change {
        label: String,
        before: Value,
        after: Value,
    }
    #[derive(ToSchema)]
    pub struct Differences {
        head: i64,
        to: i64,
        changes: Vec<Change>,
    }
    #[derive(ToSchema)]
    pub struct Revision {
        rev: u64,
    }
    #[derive(ToSchema)]
    pub struct Saved {
        ok: bool,
    }
    #[derive(ToSchema)]
    pub struct Wave {
        peaks: Vec<u16>,
    }
    #[derive(ToSchema)]
    pub struct Queued {
        queued: bool,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct Playback {
        rev: u64,
        time: Option<f64>,
        playing: Option<bool>,
        gpu: Option<String>,
        cards: Option<u64>,
        cardVersion: Option<String>,
        draft: Option<bool>,
        updated: Option<f64>,
    }
    #[derive(ToSchema)]
    pub struct Captions {
        rev: u64,
        /// 每行按顺序为起始秒、结束秒、原文、中文。行号从 1 开始。
        cues: Vec<Vec<Value>>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct CueChange {
        /// 从 1 开始的字幕序号。
        #[schema(minimum = 1)]
        pub id: u64,
        /// 单句样式覆盖。x 为水平中心百分比，bottom 为底距百分比，size 为字号百分比。null 恢复继承。
        pub style: Option<CaptionStyle>,
        pub original: Option<String>,
        pub zh: Option<String>,
        /// [起始毫秒,结束毫秒]。不要直接传入 GET 返回的秒数。
        pub ms: Option<[u64; 2]>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct EditCaptions {
        pub rev: u64,
        pub changes: Vec<CueChange>,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Keyframe {
        at: f64,
        sec: f64,
        to: BTreeMap<String, Value>,
        ease: Option<String>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(rename_all = "lowercase")]
    pub enum Shape {
        Text,
        Rect,
        Circle,
        Line,
        Card,
        Scene3d,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Layer {
        r#type: Shape,
        start: f64,
        end: f64,
        style: Option<BTreeMap<String, Value>>,
        frames: Option<Vec<Keyframe>>,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Motion {
        rev: u64,
        code: String,
        #[schema(max_items = 300)]
        layers: Vec<Layer>,
    }
    #[derive(ToSchema)]
    pub struct State {
        rev: u64,
        edit: BTreeMap<String, Value>,
        layers: Vec<Layer>,
        code: String,
        cut: Value,
    }
    #[derive(ToSchema)]
    pub struct Publication {
        rev: u64,
        description: String,
        pinned: String,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct EditPublication {
        rev: u64,
        description: Option<String>,
        pinned: Option<String>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Organize {
        #[schema(max_length = 16)]
        status: Option<String>,
        favorite: Option<bool>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(rename_all = "lowercase")]
    pub enum CommandName {
        Play,
        Pause,
        Seek,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Transport {
        action: CommandName,
        time: Option<f64>,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Compare {
        id: i64,
        to: Option<i64>,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Snapshot {
        head: i64,
        rev: u64,
        #[schema(min_length = 1, max_length = 80)]
        name: String,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct Restore {
        head: i64,
        rev: u64,
        id: i64,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct CardData {
        version: String,
        creditSlots: Vec<Vec<Value>>,
        creditInfo: BTreeMap<String, Value>,
        creditImages: BTreeMap<String, String>,
        placements: Vec<Value>,
        chapterData: Option<Vec<Value>>,
        lifeCards: Option<Value>,
    }
    #[derive(ToSchema)]
    pub struct ImageMap {
        version: String,
        images: BTreeMap<String, String>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(rename_all = "lowercase")]
    pub enum ImageMode {
        Copy,
        Link,
    }
    #[derive(ToSchema, Deserialize)]
    pub struct SetImage {
        version: String,
        key: String,
        path: String,
        mode: Option<ImageMode>,
    }
    #[derive(ToSchema)]
    pub struct ImageResult {
        version: String,
        path: String,
        file: String,
    }

    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct CreateProject {
        settings: Option<VideoSettings>,
        /// 已存在的本地父目录绝对路径，创建同名子目录。
        directory: String,
        name: String,
        /// video（默认）、blank 或 motion。
        mode: Option<String>,
        /// video 模式必填。引用本地 MP4、MOV、M4V 原片。
        video: Option<String>,
        /// 可选 UTF-8 SRT 文件绝对路径，导入为时间线字幕。
        srt: Option<String>,
        /// 黑色底片时长，默认 10 秒。
        #[schema(minimum = 0.1, maximum = 600)]
        duration: Option<f64>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct LocalFile {
        path: String,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Empty {}
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct ExportVideo {
        settings: Option<VideoSettings>,
        rev: u64,
        start: Option<f64>,
        end: Option<f64>,
        subtitles: Option<bool>,
        motion: Option<bool>,
    }
    #[derive(ToSchema)]
    pub struct Registered {
        id: String,
        manifest: String,
        rev: u64,
    }
    #[derive(ToSchema)]
    pub struct Imported {
        path: String,
        relative: String,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct Task {
        jobId: String,
        projectId: String,
        status: String,
        progress: u64,
        output: Option<String>,
        error: Option<String>,
    }
    #[derive(ToSchema)]
    #[allow(non_snake_case)]
    pub struct Capabilities {
        version: String,
        access: String,
        projectModes: Vec<String>,
        export: BTreeMap<String, Value>,
        headless: bool,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    #[allow(non_snake_case)]
    pub struct CaptionStyle {
        x: Option<f64>,
        bottom: Option<f64>,
        size: Option<f64>,
        color: Option<String>,
        anim: Option<String>,
        outFx: Option<String>,
        outMs: Option<u64>,
        preset: Option<u8>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Clip {
        asset: String,
        start: f64,
        end: f64,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct SequenceEdit {
        rev: u64,
        clips: Option<Vec<Clip>>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Rate {
        numerator: u32,
        denominator: u32,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct VideoSettings {
        width: Option<u32>,
        height: Option<u32>,
        fps: Option<Rate>,
        sampleRate: Option<u32>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Marker {
        time: f64,
        title: String,
        color: Option<String>,
        id: Option<String>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Segment {
        id: String,
        start: f64,
        duration: f64,
        asset: Option<String>,
        offset: Option<f64>,
        volume: Option<f64>,
        muted: Option<bool>,
        x: Option<f64>,
        y: Option<f64>,
        width: Option<f64>,
        height: Option<f64>,
        text: Option<String>,
        kind: Option<String>,
        style: Option<BTreeMap<String, Value>>,
        frames: Option<Vec<BTreeMap<String, Value>>>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Track {
        id: String,
        name: Option<String>,
        /// video / audio / motion / subtitle
        r#type: String,
        hidden: Option<bool>,
        muted: Option<bool>,
        locked: Option<bool>,
        clips: Vec<Segment>,
    }
    #[derive(ToSchema, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct TimelineEdit {
        rev: u64,
        settings: Option<VideoSettings>,
        tracks: Option<Vec<Track>>,
        chapters: Option<Vec<Marker>>,
        muteSource: Option<bool>,
        hideSource: Option<bool>,
        background: Option<String>,
    }
    #[derive(ToSchema)]
    pub struct TimelineView {
        rev: u64,
        settings: VideoSettings,
        tracks: Vec<Track>,
        chapters: Vec<Marker>,
        duration: f64,
        muteSource: bool,
        hideSource: bool,
        background: String,
    }
    #[derive(ToSchema)]
    pub struct Catalog {
        rev: u64,
        clips: Option<Vec<Clip>>,
        assets: Vec<BTreeMap<String, Value>>,
    }
}
pub use models::*;
#[derive(OpenApi)]
#[openapi(components(schemas(
    Error,
    CaptionStyle,
    Clip,
    SequenceEdit,
    TimelineEdit,
    TimelineView,
    Rate,
    VideoSettings,
    Track,
    Segment,
    Marker,
    Catalog,
    Health,
    CreateProject,
    LocalFile,
    Empty,
    ExportVideo,
    Registered,
    Imported,
    Task,
    Capabilities,
    ProjectInfo,
    Last,
    Output,
    Overview,
    Entry,
    Summary,
    History,
    Tip,
    Change,
    Differences,
    Revision,
    Saved,
    Wave,
    Queued,
    Playback,
    Captions,
    CueChange,
    EditCaptions,
    Keyframe,
    Shape,
    Layer,
    Motion,
    State,
    Publication,
    EditPublication,
    Organize,
    CommandName,
    Transport,
    Compare,
    Snapshot,
    Restore,
    CardData,
    ImageMap,
    ImageMode,
    SetImage,
    ImageResult
)))]
struct Api;

fn reference(name: &str) -> V {
    json!({"$ref":format!("#/components/schemas/{name}")})
}
fn build() -> V {
    let mut spec = serde_json::to_value(Api::openapi()).unwrap();
    spec["info"] = json!({"title":"Cloudframe Agent API","version":env!("CARGO_PKG_VERSION"),"description":"本机剪辑工作台。先读取工程列表，再按工程 ID 查询。示例中的版本号和路径均为示意。写入前请读取实际版本，遇到 409 先比较再决定。Try it out 操作真实工程。"});
    spec["servers"] = json!([{"url":"/"}]);
    spec["components"]["securitySchemes"] = json!({"localToken":{"type":"http","scheme":"bearer","description":"粘贴本机 agent.token 内容，不含 Bearer 前缀。仅在本机使用，刷新后清除。"}});
    spec["security"] = json!([{"localToken":[]}]);
    spec["components"]["schemas"]["Captions"]["properties"]["cues"]["items"] = json!({"type":"array","minItems":4,"maxItems":4,"prefixItems":[{"type":"number"},{"type":"number"},{"type":"string"},{"type":"string"}]});
    spec["components"]["schemas"]["CueChange"]["properties"]["ms"] = json!({"type":"array","description":"[起始毫秒,结束毫秒]","minItems":2,"maxItems":2,"items":{"type":"integer","minimum":0}});
    let mut paths = json!({});
    let mut add = |path: &str,
                   tag: &str,
                   id: &str,
                   summary: &str,
                   description: &str,
                   input: &str,
                   example: V,
                   output: &str,
                   effect: &str,
                   requires: &[&str]| {
        let path = if path.starts_with('/') {
            path.to_owned()
        } else {
            format!("/api/v1/projects/{{id}}/{path}")
        };
        let mut params = vec![];
        if path.contains("{jobId}") {
            params.push(
                json!({"name":"jobId","in":"path","required":true,"schema":{"type":"string"}}),
            );
        }
        if path.contains("{id}") {
            params.push(json!({"name":"id","in":"path","required":true,"description":"listProjects 返回的工程 ID","schema":{"type":"string","minLength":1}}));
        }
        if id == "listProjects" {
            params.push(json!({"name":"all","in":"query","description":"传 1 包含已移除工程","schema":{"type":"integer","enum":[0,1]}}))
        }
        if id == "getThumbnail" {
            params.push(json!({"name":"t","in":"query","description":"截取原片的时间（秒），省略时优先使用封面","schema":{"type":"number","minimum":0}}))
        }
        let (mime, schema) = match output {
            "jpg" => ("image/jpeg", json!({"type":"string","format":"binary"})),
            "srt" => ("text/plain", json!({"type":"string"})),
            "projects" => (
                "application/json",
                json!({"type":"array","items":reference("ProjectInfo")}),
            ),
            "dashboard" => (
                "application/json",
                json!({"type":"object","additionalProperties":reference("Summary")}),
            ),
            _ => ("application/json", reference(output)),
        };
        let history = matches!(effect, "history" | "restore" | "snapshot");
        let mut responses =
            json!({"200":{"description":"成功","content":{(mime):{"schema":schema}}}});
        if output == "jpg" {
            responses["200"]["content"]["image/png"] = responses["200"]["content"][mime].clone();
        }
        for (code, msg) in [
            ("400", "输入或工程数据无效"),
            ("401", "缺少或无效的本机令牌"),
            ("403", "权限不足或跨站请求"),
            ("404", "资源不可用"),
            (
                "409",
                "版本冲突或编辑器忙，请重新读取状态后比较，禁止盲目重试",
            ),
            ("415", "请求体必须是 application/json"),
        ] {
            if id == "health"
                || code == "409" && requires.is_empty() && effect == "read"
                || code == "415" && input.is_empty()
            {
                continue;
            }
            responses[code] = json!({"description":msg,"content":{"application/json":{"schema":reference("Error")}}});
        }
        let mut op = json!({"tags":[tag],"operationId":id,"summary":summary,"description":description,"parameters":params,"responses":responses,
 "x-agent":{"readOnly":effect=="read","effect":effect,"requiresRevision":!requires.is_empty(),"revisionFields":requires,"createsHistory":history,"reversible":matches!(effect,"history"|"restore"),"requiresOpenEditor":id=="controlPlayback","permission":if id=="health"{"public"}else if effect=="read"{"read"}else{"edit"}}});
        if id == "health" {
            op["security"] = json!([])
        }
        let method = if input.is_empty() {
            "get"
        } else {
            op["requestBody"] = json!({"required":true,"content":{"application/json":{"schema":reference(input),"example":example}}});
            "post"
        };
        paths[path][method] = op;
    };
    add(
        "/health",
        "System",
        "health",
        "检查连接",
        "无需令牌。",
        "",
        V::Null,
        "Health",
        "read",
        &[],
    );
    add(
        "/api/v1/projects",
        "Projects",
        "listProjects",
        "列出工程",
        "先取得工程 ID。duration 为秒，updated 为 Unix 秒。",
        "",
        V::Null,
        "projects",
        "read",
        &[],
    );
    add(
        "/api/v1/last",
        "Projects",
        "getLastProject",
        "上次打开的工程",
        "没有记录时 id 为空。",
        "",
        V::Null,
        "Last",
        "read",
        &[],
    );
    add(
        "/api/v1/home",
        "System",
        "getHome",
        "本机及输出概览",
        "返回本机路径和最近输出，不返回令牌内容。",
        "",
        V::Null,
        "Overview",
        "read",
        &[],
    );
    add(
        "/api/v1/dashboard",
        "Projects",
        "getDashboard",
        "工作台摘要",
        "按工程 ID 索引，每个可见工程最多 12 条历史。",
        "",
        V::Null,
        "dashboard",
        "read",
        &[],
    );
    add(
        "organize",
        "Projects",
        "organizeProject",
        "更改状态与收藏",
        "部分更新。状态最多 16 字，空字符串清空。不会创建剪辑历史。",
        "Organize",
        json!({"status":"校对中","favorite":true}),
        "Saved",
        "metadata",
        &[],
    );
    add(
        "thumbnail",
        "Assets",
        "getThumbnail",
        "获取工程封面或原片帧",
        "按需生成缓存，不改时间线。",
        "",
        V::Null,
        "jpg",
        "read",
        &[],
    );
    add(
        "state",
        "Timeline",
        "getState",
        "读取剪辑状态",
        "包含字幕覆盖、Motion 和选区。完整状态写入仅限桌面编辑器。",
        "",
        V::Null,
        "State",
        "read",
        &[],
    );
    add(
        "wave",
        "Timeline",
        "getWaveform",
        "波形摘要",
        "最多 160 个 0–255 的峰值。",
        "",
        V::Null,
        "Wave",
        "read",
        &[],
    );
    add(
        "status",
        "Timeline",
        "getPlayback",
        "查询播放状态",
        "仅 rev 始终存在。未打开或已离开时可能没有实时数据，请核对 updated（Unix 秒）。",
        "",
        V::Null,
        "Playback",
        "read",
        &[],
    );
    add(
        "transport",
        "Timeline",
        "controlPlayback",
        "控制播放或跳转",
        "需要已打开的编辑器。seek 的 time 使用秒。仅保留最后一条排队指令，queued 不代表已执行。",
        "Transport",
        json!({"action":"seek","time":66.5}),
        "Queued",
        "playback",
        &[],
    );
    add(
        "cues",
        "Subtitles",
        "getSubtitles",
        "读取双语字幕",
        "每行依次为开始秒、结束秒、原文、中文。行号从 1 起。",
        "",
        V::Null,
        "Captions",
        "read",
        &[],
    );
    add(
        "cues",
        "Subtitles",
        "updateSubtitles",
        "批量编辑字幕与对轴",
        "先读 getSubtitles 的 rev。仅修改指定字段，ms 是毫秒整数对，不能重叠。",
        "EditCaptions",
        json!({"rev":2,"changes":[{"id":1,"zh":"晚上好","ms":[60320,61760]}]}),
        "Revision",
        "history",
        &["rev"],
    );
    add(
        "srt",
        "Subtitles",
        "getSrt",
        "导出双语 SRT",
        "返回 UTF-8 文本。",
        "",
        V::Null,
        "srt",
        "read",
        &[],
    );
    add(
        "motion",
        "Motion",
        "getMotion",
        "读取动效",
        "返回剪辑 rev、脚本和编译后的图层。",
        "",
        V::Null,
        "Motion",
        "read",
        &[],
    );
    add(
        "motion",
        "Motion",
        "replaceMotion",
        "替换全部动效",
        "先读 getMotion。写入全部图层和代码，不在服务端执行脚本。最多 300 层，时间单位为秒。card 图层的 style 包含 asset（相对工程的图片或视频路径）、x/y 中心像素坐标、width/height、offset 素材起点和 title。",
        "Motion",
        json!({"rev":2,"code":"","layers":[{"type":"text","start":1,"end":4,"style":{"text":"Hello","x":120,"y":120},"frames":[]}]}),
        "Revision",
        "history",
        &["rev"],
    );
    add(
        "cards",
        "Cards",
        "getCards",
        "读取资料卡和章节",
        "包含预览用的图片数据，查询路径建议用 getCardImages。",
        "",
        V::Null,
        "CardData",
        "read",
        &[],
    );
    add(
        "card-images",
        "Assets",
        "getCardImages",
        "读取资料卡图片引用",
        "仅 .cloudframe 工程。返回图片键、路径和独立版本号。",
        "",
        V::Null,
        "ImageMap",
        "read",
        &[],
    );
    add("card-image","Assets","setCardImage","添加或替换图片引用","先读 getCardImages 的 version。copy 复制至工程，link 链接绝对路径。相同键共享图片。恢复只恢复引用。","SetImage",json!({"version":"替换为实际版本","key":"cover","path":"D:/Pictures/cover.png","mode":"copy"}),"ImageResult","history",&["version"]);
    add(
        "publication",
        "Publication",
        "getPublication",
        "读取发布草稿",
        "文案使用独立 rev。",
        "",
        V::Null,
        "Publication",
        "read",
        &[],
    );
    add("publication","Publication","updatePublication","保存简介或置顶评论","先读 getPublication 的 rev。未传字段保留，空字符串清空。每项最多 512000 字节，不会对外发布。","EditPublication",json!({"rev":1,"description":"视频简介草稿"}),"Publication","history",&["rev"]);
    add(
        "history",
        "History",
        "getHistory",
        "读取工程历史",
        "最新在前，包含当前 head 与剪辑 rev。",
        "",
        V::Null,
        "History",
        "read",
        &[],
    );
    add(
        "history/diff",
        "History",
        "compareHistory",
        "比较两个版本",
        "只读。id 为历史记录编号，to 省略时对比当前记录。",
        "Compare",
        json!({"id":1}),
        "Differences",
        "read",
        &[],
    );
    add(
        "history/snapshot",
        "History",
        "createSnapshot",
        "创建命名快照",
        "先读 getHistory 的 head 与 rev。name 最多 80 字，新增记录但不改变剪辑 rev。",
        "Snapshot",
        json!({"head":3,"rev":1,"name":"人工校对完成"}),
        "Tip",
        "snapshot",
        &["head", "rev"],
    );
    add("history/restore","History","restoreHistory","恢复工程版本","先比较差异，并读取最新 head 和 rev。会一起恢复剪辑、资料卡和发布文案，生成新记录，保留原记录。","Restore",json!({"head":3,"rev":1,"id":2}),"Tip","restore",&["head","rev"]);
    add(
        "/api/v1/capabilities",
        "System",
        "getCapabilities",
        "查询当前权限和能力",
        "Motion 需要工作台在线。",
        "",
        V::Null,
        "Capabilities",
        "read",
        &[],
    );
    add("/api/v1/projects","Projects","createProject","新建剪辑工程","同步分析波形。directory 是已有父目录，name 不可重名。video 引用原片，blank 和 motion 生成黑底。可传 srt。","CreateProject",json!({"name":"测试短片","directory":"D:/Video","mode":"video","video":"D:/Video/source.mp4"}),"Registered","create",&[]);
    add(
        "/api/v1/projects/open",
        "Projects",
        "openProject",
        "打开并注册工程",
        "传入 .cloudframe 文件的绝对路径，不跳转窗口。",
        "LocalFile",
        json!({"path":"D:/Video/测试短片/测试短片.cloudframe"}),
        "Registered",
        "open",
        &[],
    );
    add(
        "activate",
        "Projects",
        "activateProject",
        "切换工作台到此工程",
        "15 秒内工作台空闲时切换。queued 仅表示排队。",
        "Empty",
        json!({}),
        "Queued",
        "activate",
        &[],
    );
    add(
        "assets",
        "Assets",
        "importAsset",
        "复制素材到 Assets",
        "支持 MP4 MOV M4V MP3 WAV M4A FLAC AAC PNG JPG JPEG GIF WEBP SRT。不覆盖，不修改时间线。",
        "LocalFile",
        json!({"path":"D:/Video/music.wav"}),
        "Imported",
        "import",
        &[],
    );
    add("export","Export","exportVideo","异步导出 MP4","读取 getState 的 rev。start/end 为秒，默认全片，字幕和 Motion 默认开启。按工程规格 H.264，可传 settings 覆盖本次导出规格，保留原片音频，支持 Motion 资料卡，不含旧版网页卡片和弹幕。保持工作台运行。","ExportVideo",json!({"rev":0,"subtitles":true,"motion":true}),"Task","export",&["rev"]);
    add("/api/v1/jobs/{jobId}","Export","getJob","查询导出任务","本次启动有效。preparing/encoding 期间每秒轮询，completed 返回 output，failed 查看 error，cancelled 已取消。","",V::Null,"Task","read",&[]);
    add(
        "/api/v1/jobs/{jobId}/cancel",
        "Export",
        "cancelJob",
        "取消任务",
        "取消后继续查询至终态。已完成的文件不删除。",
        "Empty",
        json!({}),
        "Task",
        "cancel",
        &[],
    );
    add(
        "sequence",
        "Timeline",
        "getSequence",
        "读取主轨和素材",
        "@source 是原片。clips 为 null 时播放原片。素材路径相对工程。",
        "",
        V::Null,
        "Catalog",
        "read",
        &[],
    );
    add("sequence","Timeline","setSequence","拼接和裁剪主视频","按数组顺序拼接，start/end 是素材秒数。传 clips:null 还原原片。同步生成 1080p30 缓存，字幕和叠加层保持绝对时间。","SequenceEdit",json!({"rev":0,"clips":[{"asset":"@source","start":0,"end":3}]}),"Revision","history",&["rev"]);
    for (op, id, title) in [
        ("timeline", "getTimeline", "读取完整轨道和规格"),
        ("tracks", "getTracks", "读取独立轨道"),
        ("settings", "getSettings", "读取工程规格"),
        ("chapters", "getChapters", "读取章节"),
    ] {
        add(
            op,
            "Timeline",
            id,
            title,
            "返回轨道、原生章节、规格、时长及共享版本号。时间单位为秒。",
            "",
            "".into(),
            "TimelineView",
            "read",
            &[],
        );
    }
    let tracks = json!([{"type":"audio","id":"a1","name":"配音","clips":[{"id":"n1","asset":"Assets/Audio/voice.wav","start":0,"duration":2,"volume":1}]}]);
    let cfg = json!({"width":3840,"height":2160,"fps":{"numerator":60,"denominator":1},"sampleRate":48000});
    let marks = json!([{"time":0,"title":"序章"}]);
    for (op, id, title, example) in [
        (
            "tracks",
            "setTracks",
            "替换独立轨道",
            json!({"rev":0,"tracks":tracks}),
        ),
        (
            "settings",
            "setSettings",
            "修改工程规格",
            json!({"rev":0,"settings":cfg}),
        ),
        (
            "chapters",
            "setChapters",
            "替换章节",
            json!({"rev":0,"chapters":marks}),
        ),
        (
            "batch",
            "editTimeline",
            "批量编辑时间轴",
            json!({"rev":0,"tracks":tracks,"settings":cfg,"chapters":marks}),
        ),
    ] {
        add(op,"Timeline",id,title,"先读 getTimeline。仅提交改动字段，tracks 和 chapters 为全量数组。轨道支持 video/audio/motion/subtitle，片段时间为秒。视频坐标以 1920×1080 为基准，volume 为 0–4。音视频改动会同步生成预览缓存，建议批量提交。","TimelineEdit",example,"TimelineView","history",&["rev"]);
    }
    spec["paths"] = paths;
    spec
}
pub fn document() -> &'static V {
    static DOC: OnceLock<V> = OnceLock::new();
    DOC.get_or_init(build)
}
pub fn operation(path: &str, method: &str) -> Option<&'static V> {
    let key = if let Some(rest) = path.strip_prefix("/api/v1/jobs/") {
        let (id, suffix) = rest.split_once('/').unwrap_or((rest, ""));
        if id.is_empty() || (!suffix.is_empty() && suffix != "cancel") {
            return None;
        }
        if suffix == "cancel" {
            "/api/v1/jobs/{jobId}/cancel".into()
        } else {
            "/api/v1/jobs/{jobId}".into()
        }
    } else if let Some((id, op)) = path
        .strip_prefix("/api/v1/projects/")
        .and_then(|s| s.split_once('/'))
    {
        if id.is_empty() {
            return None;
        }
        format!("/api/v1/projects/{{id}}/{op}")
    } else {
        path.to_owned()
    };
    document()["paths"].get(key)?.get(match method {
        "GET" => "get",
        "POST" => "post",
        _ => return None,
    })
}
pub fn validate(path: &str, b: &V) -> crate::R<()> {
    let op = operation(path, "POST").ok_or("未定义的请求")?;
    let model = op["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        .as_str()
        .and_then(|s| s.rsplit('/').next())
        .ok_or("缺少参数模型")?;
    macro_rules! check_model {
 ($($ty:ident),*)=>{match model{
 $(stringify!($ty)=>{serde_json::from_value::<$ty>(b.clone())?;}),*
 _=>return Err("未知参数模型".into())
 }}
 }
    check_model!(
        SequenceEdit,
        TimelineEdit,
        CreateProject,
        LocalFile,
        Empty,
        ExportVideo,
        EditCaptions,
        Motion,
        Transport,
        EditPublication,
        SetImage,
        Compare,
        Restore,
        Snapshot,
        Organize
    );
    if model == "Transport" && b["action"] == "seek" && !b["time"].is_number() {
        return Err("seek 需要 time（秒）".into());
    }
    if model == "EditPublication" && b.get("description").is_none() && b.get("pinned").is_none() {
        return Err("缺少简介或置顶评论".into());
    }
    Ok(())
}
