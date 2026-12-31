# Cloudframe 0.8 · Windows 本机版

双击 Cloudframe.exe 即可启动，先进入工作台。通过「打开工程」选择 .cloudframe 文件，也可用程序旁的 projects.local 指定扫描根目录（扫描本层和一级子目录）。桌面窗口由 Tauri 2 和系统 WebView2 提供，Rust 负责工程、HTTP API、媒体分段读取和导出调度。安装版内置 FFmpeg 和 FFprobe，需 Windows x64 与 WebView2。开发版从 PATH 查找媒体工具。导入时通过 Windows PowerShell 弹出文件对话框。压缩包不含原片或个人工程。

React 和 TypeScript 构建时间轴工具栏、画布容器和上下文菜单。旧字幕编辑器、资料卡、预览和 Motion 仍复用 JavaScript。WebGPU 批量绘制轨道、片段和波形，失去设备后自动切换 Canvas 2D。时间刻度文字与 Motion 使用 Canvas 2D。

## 剪辑

- 启动后进入工作台。点击「继续剪辑」恢复本机播放位置，点击动态可查看对应工程的历史记录。点击「新建工程」选择原片、可选的 UTF-8 SRT 和父目录。双语字幕每条中文在上，原文在下。原片保留在原位置，移动后需更新 .cloudframe 的 video 路径。
- 「全部工程」支持搜索、筛选、排序、网格和列表。点击星标收藏，点击状态标签设置阶段，右键可重命名、查看信息或移除。编辑器左上角云帧标志返回工作台。「Agent」提供接口信息、示例和文档目录。「本机与输出」提供数据目录、最近输出和上次工程的输出目录。
- 工程菜单（右上角 ⋯）可以重命名、查看工程信息、删除。删除导入的工程会移除本机保存的编辑数据、发布文案、波形和字幕缓存，不会删除原视频。删除内置工程只是从列表移除，工程目录和已保存的编辑都保留，列表底部可以恢复。
- 底部依次显示动效、资料卡、字幕、音频。滚轮平移，Ctrl + 滚轮缩放。缩放到 160 秒以内可移动字幕，拖两端改区间，右键字幕列表中的句子或时间轴字幕块可对轴、跳转、选取区间、复制双语字幕。双击直接进入波形对轴。可用 Ctrl+Z / Ctrl+Y 撤销和重做本次会话的工程修改。
- I / O 标记导出区间，逗号和句号按帧查看。未选区间时导出全片。SRT 始终按整条时间轴导出。
- Motion 中的示例是草稿。Ctrl + Enter 编译、保存并预览。切换工程前先运行或导出脚本。无法撤销的丢失风险可通过备份整个数据目录降低。旧网页里仅在浏览器中保存的修改需用齿轮按钮导出项目备份，并在这里导入。
- 导出 MP4 使用工程规格、H.264、AAC，优先使用 NVENC，失败后尝试 libx264。支持主轨、Motion 资料卡和可选双语字幕，字幕动画为近似效果。旧版资料卡、网页弹幕和片尾特效目前只在工作台预览。请先导出几秒测试，不要直接用来替代周年成片。动效较长时会生成临时透明 PNG，需要额外空间。
- 新工程的时间线、素材、发布文案和 .cloudframe/history.sqlite3 都在工程目录。%LOCALAPPDATA%\Cloudframe 保存令牌、最近工程索引和旧版工程数据。Exports 是视频输出目录。关闭窗口时 API 同时退出。如正在导出，请先等待完成或取消任务。

## JavaScript 场景

逻辑坐标为 1920 × 1080，位置按中心点给出，时间为秒。text、rect、circle、line 每次调用创建一层，后写的在上。style 可包含 x、y、scale、rotate（度）、opacity、color、size、width、height、radius、thickness、stroke、outline、glow、blur。cue(n) 按 1 起始读取字幕，返回 start、end、zh、original。time 是编译时的播放位置。字幕修改后需重新运行依赖 cue 的脚本。

```js
const start = cue(1).start
text({start, duration: 3, text: '晚安', x: 960, y: 200, opacity: 0, scale: .5},
  parallel(to(.5, {opacity: 1}), to(.7, {scale: 1}, 'back')),
  wait(1.6), to(.6, {y: 100, opacity: 0}, 'in'))
```

to 仅插值数值，支持 linear、smooth、in、out、back。多个步骤默认依次执行，parallel 让它们同时开始。层时长取 duration 和所有步骤完成时间的较大值。脚本在独立 Worker 中运行，2 秒超时，最多 300 层。请只运行自己信任的代码。不直接运行 React、Remotion 或 Motion Canvas 项目。

### 实验性三维场景 scene3D（v0.8.2 标签之后的开发版）

`scene3D()` 创建 `scene3d` 图层，当前提供一个程序化瓶身与双色胶囊场景，需要 WebGL2。旧版不能打开含此图层的工程。图层可与 2D 图形、文字叠加；非通用模型导入器。完整案例见 `source/examples/space.mjs`。

```js
scene3D({start:0,duration:5,count:96,seed:47,label:'AX–01',color:'#03c5cb',
  shell:'#fff8ef',distance:12,yaw:-118,fov:37,speed:1},
  to(1.7,{distance:8.55,yaw:6},'out'),to(3.3,{yaw:19,distance:7.8}))
```

`count` 为实例数（1–256，不代表同时在画面内的数量），`seed` 固定分布，`bottle:false` 隐藏瓶身。`distance` 取 6.5–20，`fov` 取 20–85 度，`yaw` 为瓶身朝向偏移（度），`heroScale` 为瓶身缩放。`speed` 是相对图层起点的本地时间倍率，推荐使用常量。直接提交图层时要提供正的 `width` 和 `height`；脚本默认是 1920×1080。瓶身文字由运行时绘制成材质，无需图片、模型文件或预渲染视频。

### 纯文本文章 article

`article()` 生成一个原生 `text` 图层。标题 `title`、副标题 `subtitle`、作者 `author`、日期 `date`、栏目 `section` 均可选。正文用 `paragraphs` 字符串数组或换行分段的 `text`（优先，最多排版 50000 个 UTF-16 代码单元）。默认 `width:1440`、`size:36`、`leading:1.72`。换行由实际字体测量决定，不需要素材文件。

```js
const phrase='单次处理延迟从 80 毫秒降至 50 毫秒。'
article({start:0,duration:3,title:'AX 实验记录',date:'模拟数据',
  paragraphs:['两次测试使用相同输入。','在并行模式下，'+phrase],
  highlight:phrase,lens:'reading',travel:0,reveal:0},
  to(.65,{travel:1.1},'out'),to(.24,{travel:1,reveal:1}),wait(2.11))
```

`highlight` 按正文第一次字面匹配生成跨行色带，`ink` 和 `inkText` 控制底色与文字颜色。`focus` 可单独指定要居中的正文短语，默认跟随高亮。没有命中时保留页首。`travel` 从 0（首行上沿 `top`）到 1（目标中心 `focusY`），二者相对于图层中心；略大于 1 可做回弹。`reveal` 从 0 到 1 按阅读顺序展开高亮。两项不设置时都为 1；使用动画需显式给出初值。完整示例见 `source/examples/article.mjs`。

### 广角镜头与反色高亮

连续图层在 style 中设置相同的非空字符串 `lens`，即按照原顺序合成为一张透明画面再做镜头处理。普通图层或其他镜头会分隔组。以组内当前可见的第一层为镜头参数来源，支持 `to` 数值动画。关闭镜头时把整组 `lens` 设为 `''`。不影响主轨、外部图层与字幕。

```js
const shot = {lens:'article', start:0, duration:3}
card({...shot,asset:'Assets/Images/brief.png',width:1480,height:2400,x:960,y:320,
  distortion:.14,edgeBlur:1.35,chroma:1.3,vignette:.13,motionY:6},to(.5,{motionY:0}))
rect({...shot,highlight:'invert',color:'#38ffbb',x:628,y:320,width:.01,height:48},
  to(.35,{width:896,x:1076}))
```

`distortion` 默认 .13（−.24～.45），`lensX/Y` 默认 960/540，`edgeBlur`、`chroma` 默认 1.35 和 1.3（0～8 逻辑像素），`vignette` 默认 .13（0～1），`motionY` 默认 0（纵向拖影长度，绝对值不超过 48）。`highlight:'invert'` 用于黑底白字，先反色再正片叠底着色；底图应与矩形同组。WebGL2 不可用时使用软件近似，边缘和拖影会有差异。

### 双翼透视字

`text` 设置 `wing:'left'` 或 `'right'` 时，`x/y` 表示展开中心，`gap` 是中心到文字内沿的距离。`width/height` 是单翼宽度和外侧字高；`near` 是内外字高比，`depth` 控制外侧横向放大，`rise` 是外侧相对内侧抬高的距离（负数向下）。`spread` 从 0 到 1 让文字从中心展开，`scanlines` 设置扫描线强度，`boldness` 设置额外加粗量。

```js
for(const [wing,value] of [['left','12.5'],['right','亿美元']]) {
  text({wing,text:value,start:0,duration:2.4,x:960,y:480,gap:150,width:750,height:177,
    spread:0,near:.6,depth:.69,rise:32,color:'#17ffbe',glow:'#00ffae',blur:33,
    scanlines:.39,boldness:1}, to(.56,{spread:1},'out'))
}
```

图层可选 `holdout:[x1,y1,x2,y2,x3,y3,...]`，按 1920×1080 舞台坐标手工指定不绘制的前景多边形；`holdoutX/Y` 平移遮挡区，可用关键帧调整。不会自动识别人像。

## 用 Agent 制作视频

在安装目录用 Node.js 运行以下 ES 模块，替换为实际路径。已有视频可将 mode 改为 video，传入 video 和可选 srt 绝对路径，省略 duration。blank 和 motion 使用 30 fps 黑色底片。素材复制不自动上轨。

```js
import { capabilities, createProject, project, waitForJob } from './cloudframe.mjs'
if ((await capabilities()).access !== 'edit') throw Error('请启用读写权限')
const { id } = await createProject({ directory:'D:/Video', name:'片头', mode:'motion', duration:4 })
const editor = await project(id)
await editor.scene(({text}) => {
  text({text:'Cloudframe',start:0,duration:3})
})
const updated = await project(id) // 写入后重新取版本
const {jobId} = await updated.exportVideo()
const job = await waitForJob(jobId)
if (job.status !== 'completed') throw Error(job.error || job.status)
console.log(job.output)
```

导出到工程 Exports 目录，按工程规格编码 H.264，带原片音频、可选双语字幕与 Motion，不含旧版资料卡和弹幕。导出期间保持应用运行，Motion 需要工作台或编辑页在线。手动切换工程使用 activate()，已有工程通过 openProject(绝对路径) 注册。getJob 和 cancelJob 接收 jobId，任务状态只保留到退出。

## Agent 接口

在工作台左侧选「Agent」，或用 `Cloudframe.exe --agent` 直接进入。以下入口随程序提供，离线可用。

- [Swagger UI](http://127.0.0.1:18762/docs) 可按分组查阅和调试。点击 Authorize，只粘贴令牌正文，刷新即清除。建议先选只读，执行 listProjects 核对目标。写操作会影响真实工程。
- [OpenAPI 3.1](http://127.0.0.1:18762/openapi.json) 供工具读取。每个操作都有 operationId 和 x-agent，标注所需权限、版本字段、历史记录和播放窗口要求。
- [Agent 指南](http://127.0.0.1:18762/llms.txt) 介绍调用顺序、时间单位和冲突处理。写入前读取对应版本，遇到 409 先比较差异。

本机授权默认读写，可切换为只读或关闭，重启后保留。设置适用于所有使用本机令牌的调用，包括 Swagger 调试，不影响桌面剪辑。公开文档和健康检查无需令牌。最近调用只保留本次运行的 100 条操作摘要，不保存令牌或正文。


仅监听 http://127.0.0.1:18762。请确保该端口未被占用。请求头使用 Authorization: Bearer 加上本机 %LOCALAPPDATA%\Cloudframe\agent.token 的文本。不要把令牌放进聊天或代码仓库。同一 Windows 用户下的程序可以读取令牌。请勿转发到公网。

- GET /health 无需认证。GET /api/v1/projects 列出可见项目，每项包含 id、name、rev、duration、fps、cues、builtin、hidden、updated、video、wave、manifest、offline。manifest 为工程入口路径，旧版工程返回 null。加 ?all=1 会连同已从列表移除的工程一起返回。GET /api/v1/last 返回最近打开的工程 id。以下路径统一加前缀 /api/v1/projects/{id}。
- GET /wave 返回最多 160 个波形峰值（0–255），供列表页绘制缩略图，没有波形文件时返回空数组。
- GET /api/v1/home 返回本机概览：projects、hidden、cues、edits、bytes、exports（最近 5 个输出文件的名称、大小和时间）、exportsTotal、api、dataDir、tokenPath、version。列表页顶部的概览条用它。
- POST /rename、POST /delete、POST /restore 只接受工作台窗口的请求，令牌调用返回 403。rename 提交 {"name":"新名称"}，名称为 1–80 个字符。delete 对旧版导入工程返回 {"deleted":true}，对 .cloudframe 和内置工程返回 {"hidden":true}。restore 把移除的工程放回列表。
- GET /status 查询最近一次打开窗口的播放状态，updated 为 Unix 时间。POST /transport 提交 {"action":"seek","time":66} 或 play、pause，需已打开对应工程。只保留最近一条未处理命令。
- GET /cues 返回 rev 和 [[起始秒,结束秒,原文,中文], ...]。POST /cues 例如 {"rev":0,"changes":[{"id":1,"zh":"晚上好","original":"こんばんは","ms":[60320,61760]}]}。序号从 1 开始，ms 的两个值均为毫秒。仅提交需要更改的字段。GET /srt 获取完整双语 SRT。
- GET /publication 读取发布文案。POST /publication 提交文案自己的 rev 和 description（视频简介）、pinned（置顶评论），未提交的字段保持原样。文案按工程在本机保存，不会发布到外部平台。
- GET /motion 读取编译后的动效。POST /motion 全量替换，例如 {"rev":0,"code":"","layers":[{"type":"text","start":1,"end":4,"style":{"text":"标题","opacity":0},"frames":[{"at":0,"sec":0.5,"to":{"opacity":1},"ease":"out"}]}]}。at 为相对图层开头的秒数。code 是编辑器源码，接口不会在本机自动执行任意脚本。请使用配套模块同时提交代码和编译结果。
- GET /state 获取完整工程数据。写操作必须使用最新 rev，收到 409 后请重新读取并检查差异，不要盲目覆盖。

## Node.js 调用

在本目录执行 node demo.mjs 列出工程。node demo.mjs bCBLdvLw7zI 读取首句。添加 --apply 才会写入示例，并在原本已有动效时拒绝覆盖。示例中传给 scene 的箭头函数应当自包含，只使用解构参数和函数体内声明的变量。每次写入后重新调用 project(id) 取最新版本。仅运行可信的本地 Node.js 文件。

## 后续开发

source 目录保留源码与构建脚本。使用 Node.js 24、Rust MSVC 1.95、Visual Studio 2022 C++ 生成工具。关闭新版后在 source 中运行 .\build.ps1。脚本通过 npm ci 安装依赖，执行 TypeScript 检查、Vite 打包和 Cargo release 构建，将 exe 复制回上一级。

## 工程历史 API

以下接口位于 /api/v1/projects/{id} 下，使用同一套本机认证。记录编号只在当前工程内有效。接口写入标为 agent，工作台写入标为 user，模板文件变更标为 external，初次导入标为 system。

| 方法与路径 | 请求 | 结果 |
| --- | --- | --- |
| GET /history | 无 | head、rev、entries，按新到旧排序，time 为 Unix 毫秒 |
| POST /history/snapshot | {"name":"校对完成","head":3,"rev":17} | 创建命名快照，返回新 head 和原 rev |
| POST /history/diff | {"id":2,"to":4} | changes 含 label、before、after。省略 to 时对比当前记录，新工程按图片引用路径比较 |
| POST /history/restore | {"id":2,"head":4,"rev":17} | 新增恢复记录，递增工程及文案的修订号，返回 head、rev |

head 是历史末端记录编号。rev 用于检测编辑冲突。即使工程 rev 相同，发布文案、资料卡和命名快照也可能更新 head。写入前从 GET /history 取两个值，遇到 409 后重新比较，避免覆盖其他人的编辑。恢复会同时更新资料卡模板中的数据和本机文案，不能用于撤销工程删除。

在 cloudframe.mjs 的 project(id) 返回值上调用 history()、snapshot(name, head)、diff(id, to) 和 restoreHistory(id, head)。恢复后重新获取 project(id)。


## 资料卡图片（.cloudframe 工程）

以下路径统一加前缀 /api/v1/projects/{id}。GET /card-images 返回 version 和 images（图片键到文件路径的映射）。GET /cards 仍会为预览临时读取图片并返回 data URI。

POST /card-image 使用 GET /card-images 返回的 version。示例请求如下。

~~~json
{"version":"替换为实际版本","key":"cover","path":"D:/Pictures/cover.png","mode":"copy"}
~~~

默认 copy 将图片按内容去重后写入 Assets/Images。link 保留本机绝对路径。支持 PNG、JPEG、WebP、GIF、SVG，单张最大 32 MiB。版本冲突返回 409。相同图片键的全部资料卡会同步替换。新增键后还需要在卡片数据中使用该键。

历史只记录引用，恢复时不会复原被覆盖的外部文件。搬迁工程请保留整个 Assets 目录，包括仅供旧版本使用的图片。外链失效后可在资料卡缩略图上右键重新选择。

## 工作台接口

- GET /api/v1/dashboard 按可见工程 ID 返回状态、收藏、资料卡与图层数量、历史库大小及每个工程最近 12 条历史摘要。时间为 Unix 毫秒。
- POST /api/v1/projects/{id}/organize 接受部分更新，例如 {"status":"校对中","favorite":true}。状态最多 16 个字符，空字符串清空。新工程写入 .cloudframe，旧工程保存在本机。整理操作不改变剪辑修订号和工程历史。
- GET /api/v1/projects/{id}/thumbnail 优先读取 Assets/cover.jpg 或 Assets/cover.png，否则用 FFmpeg 截取原片。传入 ?t=123.4 按秒获取原片预览帧。缓存保留默认缩略图与最近一张指定时间的预览帧。

## 主视频与 Motion 资料卡

- 在编辑页点「主视频」导入素材、追加片段，设置入点和出点并排序。应用后生成 1080p30 播放缓存，字幕和 Motion 保持原时间码。保留工程 Cache 内的主轨文件以便恢复历史。
- Agent 先 importAsset，读取 getSequence，再 setSequence 提交 rev 和 clips 数组。每段使用 asset、start、end，时间按素材秒数计算，@source 代表原片。clips 传 null 恢复原片。Node SDK 使用 getSequence() 和 setSequence(clips)，写入后重新获取 project。
- 通过「＋ 资料卡」插入图片或静音视频。脚本示例 `card({asset:'Assets/Videos/demo.mp4',start:0,duration:2,offset:0,x:320,y:540,width:480,height:270})`。replaceMotion 全量写入时保留需要的 manual 图层。
- 右键字幕选择「单句样式」。updateSubtitles 的 changes 可传 `{"id":1,"style":{"x":50,"bottom":12,"size":110,"color":"#ffffff","anim":"rise","outFx":"fade","outMs":200}}`。部分字段合并，style 传 null 恢复全片样式。

## 0.8 多轨、章节和导出

- 在现有工程先 GET /api/v1/projects/{id}/timeline。返回 rev、settings、tracks、chapters、muteSource、hideSource、background 和 duration。主视频、基础字幕和原有 Motion 脚本仍用 sequence、cues、motion 管理。不要手改清单或重新生成底片。
- 在同一工程下 POST /batch 提交 rev 和要修改的字段，省略 duration。tracks 和 chapters 各自全量替换，先保留已有条目。settings 按字段合并。也可分别 POST /tracks、/chapters、/settings。提交成功产生一条历史。409 时重新读取，保留他人修改。
- 创建工程时也可传 settings。例 {"width":3840,"height":2160,"fps":{"numerator":60,"denominator":1},"sampleRate":48000}。导出可传 settings 覆盖本次规格，默认跟随工程。预览缓存不用于成片。黑色底片可继续使用，片段超出原片自动延长背景。hideSource 隐藏主画面，muteSource 关闭主轨原声，background 为 #RRGGBB。
- 每轨有唯一 id、type、name、clips，可设置 hidden、muted、locked。每个片段有唯一 id、start、duration，时间单位为秒。video 和 audio 引用 importAsset 返回的 relative 或 @source。offset 为素材入点，volume 范围 0–4。视频可设 x/y 中心、width/height 和 muted，后面的轨道覆盖前面的轨道。字幕片段用 text 和 style，motion 另支持 kind 和 frames。固定逻辑坐标 1920×1080。编辑页点「＋ 轨道」或双击独立轨道进入编辑。M 或右键标尺添加章节，拖动菱形调整时间。
- 音视频轨改动同步生成低分辨率预览，请设置足够长的请求超时并批量提交。一次最多 300 个合成图层。Motion 使用临时 PNG，长动画需额外磁盘空间。新章节按时间排序并写入 MP4，可在章节面板复制目录。旧资料卡中的章节索引保留，设置原生章节后优先显示新章节。

Node SDK 示例，假设工程时长至少 3 秒，voice 是已导入且足够长的相对路径。

```js
const p = await project(id)
const t = await p.getTimeline()
await p.batch({
  settings: {width:3840, height:2160, fps:{numerator:60, denominator:1}},
  tracks: [...t.tracks, {id:'voice-1', type:'audio', name:'配音',
    clips:[{id:'intro-1', asset:voice, start:0, duration:3, volume:1}]}],
  chapters: t.chapters.length ? t.chapters : [{time:0, title:'序章'}]
})
const task = await (await project(id)).exportVideo({start:0,end:3})
console.log(await waitForJob(task.jobId))
```
