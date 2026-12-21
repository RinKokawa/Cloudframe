# 云帧 Studio 0.2 · Windows 本机版

双击 Yunframe.exe 即可启动，先进入工程列表页。保持「云帧2」文件夹与三个视频工程目录同级。桌面窗口由 Tauri 2 和系统 WebView2 提供，Rust 负责工程、HTTP API、媒体分段读取和导出调度。运行需要 Windows x64、WebView2 和 Path 中的 ffmpeg、ffprobe。导入时通过 Windows PowerShell 弹出文件对话框。首次启动会复制旧版本地工程，之后两版各自保存。压缩包不含原片或个人工程。

React 和 TypeScript 构建时间轴工具栏、画布容器和上下文菜单。旧字幕编辑器、资料卡、预览和 Motion 仍复用 JavaScript。WebGPU 批量绘制轨道、片段和波形，失去设备后自动切换 Canvas 2D。时间刻度文字与 Motion 使用 Canvas 2D。

## 剪辑

- 启动后进入工程列表页：搜索、排序（最近修改 / 名称 / 时长）、网格或列表视图。点击工程进入编辑器，左上角「工程列表」返回，旁边的下拉框仍可直接切换。也可以导入本地 H.264 MP4 和 UTF-8 SRT。导入时选双语 SRT 用中文在上、原文在下的格式。原片保留在原路径，移动后需重新导入。取消选择 SRT 可试做纯动效，先关闭字幕，导出时取消烧录。
- 工程菜单（右上角 ⋯）可以重命名、查看工程信息、删除。删除导入的工程会移除本机保存的编辑数据、发布文案、波形和字幕缓存，不会删除原视频。删除内置工程只是从列表移除，工程目录和已保存的编辑都保留，列表底部可以恢复。
- 底部依次显示动效、资料卡、字幕、音频。滚轮平移，Ctrl + 滚轮缩放。缩放到 160 秒以内可移动字幕，拖两端改区间，右键字幕列表中的句子或时间轴字幕块可对轴、跳转、选取区间、复制双语字幕。双击直接进入波形对轴。可用 Ctrl+Z / Ctrl+Y 撤销和重做本次会话的工程修改。
- I / O 标记导出区间，逗号和句号按帧查看。未选区间时导出全片。SRT 始终按整条时间轴导出。
- Motion 中的示例是草稿。Ctrl + Enter 编译、保存并预览。切换工程前先运行或导出脚本。无法撤销的丢失风险可通过备份整个数据目录降低。旧网页里仅在浏览器中保存的修改需用齿轮按钮导出项目备份，并在这里导入。
- 导出 MP4 使用 1920×1080、H.264、AAC，优先使用 NVENC，失败后尝试 libx264。支持原片、Motion 和可选的固定样式双语字幕。资料卡、网页弹幕和字幕样式、片尾特效目前只在工作台预览。请先导出几秒测试，不要直接用来替代周年成片。动效较长时会生成临时透明 PNG，需要额外空间。
- 数据在 %LOCALAPPDATA%\YunframeStudio2 下。每个项目有独立 JSON，上一版保存在 .bak。Exports 是视频输出目录。关闭窗口时 API 同时退出。如正在导出，请先等待完成或取消任务。

## JavaScript 场景

画布为 1920 × 1080，位置按中心点给出，时间为秒。text、rect、circle、line 每次调用创建一层，后写的在上。style 可包含 x、y、scale、rotate（度）、opacity、color、size、width、height、radius、thickness、stroke、outline、glow、blur。cue(n) 按 1 起始读取字幕，返回 start、end、zh、original。time 是编译时的播放位置。字幕修改后需重新运行依赖 cue 的脚本。

```js
const start = cue(1).start
text({start, duration: 3, text: '晚安', x: 960, y: 200, opacity: 0, scale: .5},
  parallel(to(.5, {opacity: 1}), to(.7, {scale: 1}, 'back')),
  wait(1.6), to(.6, {y: 100, opacity: 0}, 'in'))
```

to 仅插值数值，支持 linear、smooth、in、out、back。多个步骤默认依次执行，parallel 让它们同时开始。层时长取 duration 和所有步骤完成时间的较大值。脚本在独立 Worker 中运行，2 秒超时，最多 300 层。请只运行自己信任的代码。不直接运行 React、Remotion 或 Motion Canvas 项目。

## Agent 接口

仅监听 http://127.0.0.1:18762。请确保该端口未被占用。请求头使用 Authorization: Bearer 加上本机 %LOCALAPPDATA%\YunframeStudio2\agent.token 的文本。不要把令牌放进聊天或代码仓库。同一 Windows 用户下的程序可以读取令牌。请勿转发到公网。

- GET /health 无需认证。GET /api/v1/projects 列出可见项目，每项包含 id、name、rev、duration、fps、cues、builtin、hidden、updated、video、wave。加 ?all=1 会连同已从列表移除的内置工程一起返回。GET /api/v1/last 返回最近打开的工程 id。以下路径统一加前缀 /api/v1/projects/{id}。
- GET /wave 返回最多 160 个波形峰值（0–255），供列表页绘制缩略图，没有波形文件时返回空数组。
- POST /rename、POST /delete、POST /restore 只接受工作台窗口的请求，令牌调用返回 403。rename 提交 {"name":"新名称"}，名称为 1–80 个字符。delete 对导入工程返回 {"deleted":true}，对内置工程返回 {"hidden":true}。restore 把移除的内置工程放回列表。
- GET /status 查询最近一次打开窗口的播放状态，updated 为 Unix 时间。POST /transport 提交 {"action":"seek","time":66} 或 play、pause，需已打开对应工程。只保留最近一条未处理命令。
- GET /cues 返回 rev 和 [[起始秒,结束秒,原文,中文], ...]。POST /cues 例如 {"rev":0,"changes":[{"id":1,"zh":"晚上好","original":"こんばんは","ms":[60320,61760]}]}。序号从 1 开始，ms 的两个值均为毫秒。仅提交需要更改的字段。GET /srt 获取完整双语 SRT。
- GET /publication 读取发布文案。POST /publication 提交文案自己的 rev 和 description（视频简介）、pinned（置顶评论），未提交的字段保持原样。文案按工程在本机保存，不会发布到外部平台。
- GET /motion 读取编译后的动效。PUT /motion 或 POST /motion 全量替换，例如 {"rev":0,"code":"","layers":[{"type":"text","start":1,"end":4,"style":{"text":"标题","opacity":0},"frames":[{"at":0,"sec":0.5,"to":{"opacity":1},"ease":"out"}]}]}。at 为相对图层开头的秒数。code 是编辑器源码，接口不会在本机自动执行任意脚本。请使用配套模块同时提交代码和编译结果。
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
| POST /history/diff | {"id":2,"to":4} | changes 含 label、before、after。省略 to 时对比当前记录，图片用内容摘要表示 |
| POST /history/restore | {"id":2,"head":4,"rev":17} | 新增恢复记录，递增工程及文案的修订号，返回 head、rev |

head 是历史末端记录编号。rev 用于检测编辑冲突。即使工程 rev 相同，发布文案、资料卡和命名快照也可能更新 head。写入前从 GET /history 取两个值，遇到 409 后重新比较，避免覆盖其他人的编辑。恢复会同时更新资料卡模板中的数据和本机文案，不能用于撤销工程删除。

在 yunframe.mjs 的 project(id) 返回值上调用 history()、snapshot(name, head)、diff(id, to) 和 restoreHistory(id, head)。恢复后重新获取 project(id)。
