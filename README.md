# Cloudframe · 云帧

A local-first Windows video editor for humans and AI agents. Edit bilingual subtitles against a waveform, animate overlays with JavaScript, and control playback through a local API.

云帧是一款本地视频剪辑工具，支持双语字幕对轴、脚本动效和 Agent 协作。当前版本为早期预览版 **0.8**。

## 安装与升级

在 Windows x64 上运行 Cloudframe-Setup-0.8.2.exe，可选择当前用户可写的空目录。安装版包含媒体工具，需要 WebView2。关闭应用后原地升级。程序退出时可双击 .cloudframe 文件打开，运行期间请从工作台打开工程。卸载保留工程和 %LOCALAPPDATA%\Cloudframe 下的用户数据。首次启动自动沿用旧版令牌、最近工程及本机播放位置。工程扫描根目录可写入该用户目录下的 projects.local。

[GitHub 源码](https://github.com/RinKokawa/Cloudframe) · [Gitee 源码](https://gitee.com/rinkokawa/Cloudframe)

## 在 Windows 上构建

准备 Windows x64、WebView2、Node.js 24、Rust MSVC 1.95 和 Visual Studio 2022 C++ 生成工具。将 FFmpeg 和 FFprobe 加入 PATH，使用 PowerShell 运行以下命令。

```powershell
.\source\build.ps1
.\Cloudframe.exe
```

用 PowerShell 运行 `.\source\package.ps1` 生成当前用户安装包到 dist。可传 -Nsis 指定 makensis.exe，-MediaBin 指向 FFmpeg 的 bin 文件夹，上一级应有 LICENSE.txt。安装包不包含工程、个人配置和令牌。

## 工作台

左侧可切换全部工程、收藏、最近打开、Agent 和本机输出。首页从本机上次的播放位置继续剪辑，最近动态可跳转到工程历史。缩略图优先使用工程内的 Assets/cover.jpg 或 Assets/cover.png，缺少封面时自动截取原片。点击工程状态可设置自定义阶段，点击星标收藏。状态与收藏随 .cloudframe 保存，调整它们不会新增剪辑历史。

## 开始剪辑

1. 启动后进入工作台，可以搜索、排序、切换网格或列表。点击「新建工程」导入本地 H.264 MP4 和 UTF-8 SRT，双语 SRT 每条的第一行放中文，第二行放原文。点击工程进入编辑器，点击左上角云帧标志返回首页；工程菜单可以重命名、查看信息或删除。
2. 右键字幕列表或时间轴中的字幕片段打开菜单，双击进入波形对轴。按住 Ctrl 滚动鼠标滚轮缩放时间轴。
3. 在 Motion 面板编写 JavaScript，按 Ctrl+Enter 预览。按 I 和 O 标记导出区间。

MP4 导出支持主轨、Motion 资料卡与双语字幕，字幕动画为近似效果。旧版资料卡、翻译弹幕和片尾特效仅支持预览。仓库不含视频、字幕工程或预编译程序。

## 云帧工程 v1

在「打开工程」中选择工程名以 .cloudframe 结尾的 JSON 文件。应用未运行时也可以执行 `.\Cloudframe.exe "D:\剪辑\示例\示例.cloudframe"`。导入视频时选择父目录，云帧会在其中创建与视频同名的新文件夹。若该文件夹已存在，请选择其他位置。

[本地格式定义](source/schemas/project/v1.json) 使用 cloudframe.tissue.studio 作为标识，打开时无需联网。v1 支持一条主时间线。工程 ID 在重命名时保持不变，同一份工程的两份副本应避免同时打开。

- Timelines/main.json 保存剪辑修订号、字幕修改、Motion 脚本和图层。
- Data 保存基础字幕、资料卡、弹幕和发布文案。Assets/Images 保存卡片图片，Motion 目录预留给外部脚本。
- .cloudframe 目录保存历史数据库和周年工程专用布局。Cache 保存波形，Exports 保存导出成片。
- 迁移时关闭编辑器，复制整个工程文件夹。导入的视频默认通过绝对路径引用，移动后需在入口文件里更新 video。周年原片使用相对路径，可连同工程搬移。请仅打开来自可信来源的工程。

### 资料卡图片

右键资料卡缩略图，选择「复制到工程」或「链接原文件」。默认复制到 Assets/Images，相同内容只保留一份。选择链接时，移动或覆盖原图会影响所有引用它的历史版本。历史库只保存路径，请保留旧版本用过的图片。旧式 HTML 工程仍沿用原来的存储方式。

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

## Agent API

在工作台左侧选「Agent」，或用 `Cloudframe.exe --agent` 直接进入。以下入口随程序提供，离线可用。

- [Swagger UI](http://127.0.0.1:18762/docs) 可按分组查阅和调试。点击 Authorize，只粘贴令牌正文，刷新即清除。建议先选只读，执行 listProjects 核对目标。写操作会影响真实工程。
- [OpenAPI 3.1](http://127.0.0.1:18762/openapi.json) 供工具读取。每个操作都有 operationId 和 x-agent，标注所需权限、版本字段、历史记录和播放窗口要求。
- [Agent 指南](http://127.0.0.1:18762/llms.txt) 介绍调用顺序、时间单位和冲突处理。写入前读取对应版本，遇到 409 先比较差异。

本机授权默认读写，可切换为只读或关闭，重启后保留。设置适用于所有使用本机令牌的调用，包括 Swagger 调试，不影响桌面剪辑。公开文档和健康检查无需令牌。最近调用只保留本次运行的 100 条操作摘要，不保存令牌或正文。


应用运行时监听 `http://127.0.0.1:18762`。在同一 Windows 用户下运行 `node demo.mjs` 可列出工程。请勿公开本机令牌或将端口转发到公网。

[API 文档与 Motion 示例](API.md) · [Node.js 客户端](cloudframe.mjs)

## 技术栈

Tauri 2 和 Rust 负责桌面窗口、媒体读取、工程存储和 HTTP 服务。React 与 TypeScript 构建时间轴工具栏及菜单，WebGPU 绘制波形和片段，Canvas 2D 提供兼容模式。字幕编辑和 Motion 预览沿用 JavaScript，FFmpeg 负责导出。

## 工程历史

编辑器顶部的「工程历史」会先保存正在进行的编辑。左栏选择一条记录，右侧默认对比当前工程，也可以换成其他记录。点击「恢复所选记录」并确认后会新增一条恢复记录，原进度可以再次恢复。命名快照可单独筛选。

- 追踪已保存的字幕、对轴、特效、剪辑区间、Motion、发布文案和模板中的资料卡数据。外部资料卡改动在程序检测到时记录，连续改动可能合并。未保存的草稿、工程名称、播放位置、视频和 HTML 模板代码不在恢复范围内。
- 每个工程首次打开或通过工程接口访问时初始化。旧版最多导入一个有效且修订号不同的剪辑备份，配套资料卡和发布文案沿用初始化时的数据。若基础字幕文件改变，可对比旧记录，但不能直接按旧序号恢复。
- 新工程的历史存储在工程内的 .cloudframe/history.sqlite3。相同图片和未改变的数据分块复用。历史不会自动过期，从列表移除新工程会保留目录和历史。旧版导入工程仍使用本机数据目录，永久删除时会清除历史。
- 如内置工程不在程序的上一级目录，可在 Cloudframe.exe 旁放一个 UTF-8 格式的 projects.local 文件，单行填写三个工程文件夹的父目录绝对路径。只使用受信任的本地工程模板。该文件不提交到 Git。

构建后运行 python source/tests/history.py 可在隔离的临时目录测试历史接口，测试使用 18763 端口。

## 编辑工作区

- 左侧「素材库」切换项目素材与用户素材。用户素材存入本机数据目录的 Library；插入时复制到工程，重名同内容复用，不同内容不覆盖。文件夹为本机分类，不移动原文件。单击预览，双击插入，或拖到画布、Motion、音频轴。拖到主视频轴会追加视频；点击已有主片段可裁剪、分割。
- 「层级」管理 Motion 对象。上方对象覆盖下方对象，时间块避让不改变层级。可锁定、隐藏、复制、排序和指定父对象。子对象继承父级变换、透明度和隐藏状态，拥有独立时间范围。脚本生成的图层在重跑脚本时会重新生成。
- 中央「场景」拖动选择框移动，角点等比缩放，上方手柄旋转（Shift 吸附 15°），滚轮缩放视图，Alt 拖动或中键平移，「适应」复位。「成片」隐藏辅助线和控制框。右侧属性可记录变换关键帧，已有变换关键帧的对象在播放头修改变换时会自动写入。
- 选择左侧「字幕」或时间轴上的字幕可编辑双语内容，双击调出对轴编辑器。保存主视频或音频片段修改仍需后台生成预览缓存。外部 Agent 继续使用原有 API；用户库和界面偏好仅在本机工作台管理。

## 主视频与 Motion 资料卡

- 在编辑页点「主视频」导入素材、追加片段，设置入点和出点并排序。应用后生成 1080p30 播放缓存，字幕和 Motion 保持原时间码。保留工程 Cache 内的主轨文件以便恢复历史。
- Agent 先 importAsset，读取 getSequence，再 setSequence 提交 rev 和 clips 数组。每段使用 asset、start、end，时间按素材秒数计算，@source 代表原片。clips 传 null 恢复原片。Node SDK 使用 getSequence() 和 setSequence(clips)，写入后重新获取 project。
- 通过「＋ 资料卡」插入图片或静音视频。脚本示例 `card({asset:'Assets/Videos/demo.mp4',start:0,duration:2,offset:0,x:320,y:540,width:480,height:270})`。replaceMotion 全量写入时保留需要的 manual 图层。
- 右键字幕选择「单句样式」。updateSubtitles 的 changes 可传 `{"id":1,"style":{"x":50,"bottom":12,"size":110,"color":"#ffffff","anim":"rise","outFx":"fade","outMs":200}}`。部分字段合并，style 传 null 恢复全片样式。

## 0.8 多轨、章节和导出

- 在现有工程先 GET /api/v1/projects/{id}/timeline。返回 rev、settings、tracks、chapters、muteSource、hideSource、background 和 duration。主视频、基础字幕和原有 Motion 脚本仍用 sequence、cues、motion 管理。不要手改清单或重新生成底片。
- 在同一工程下 POST /batch 提交 rev 和要修改的字段，省略 duration。tracks 和 chapters 各自全量替换，先保留已有条目。settings 按字段合并。也可分别 POST /tracks、/chapters、/settings。提交成功产生一条历史。409 时重新读取，保留他人修改。
- 创建工程时也可传 settings。例 {"width":3840,"height":2160,"fps":{"numerator":60,"denominator":1},"sampleRate":48000}。导出可传 settings 覆盖本次规格，默认跟随工程。预览缓存不用于成片。黑色底片可继续使用，片段超出原片自动延长背景。hideSource 隐藏主画面，muteSource 关闭主轨原声，background 为 #RRGGBB。
- 每轨有唯一 id、type、name、clips，可设置 hidden、muted、locked。每个片段有唯一 id、start、duration，时间单位为秒。video 和 audio 引用 importAsset 返回的 relative 或 @source。offset 为素材入点，volume 范围 0–4。视频可设 x/y 中心、width/height 和 muted，后面的轨道覆盖前面的轨道。字幕片段用 text 和 style，motion 另支持 kind 和 frames。固定逻辑坐标 1920×1080。编辑页点「＋ 对象」添加片段。点 Motion 或音频轴名称向上展开自由时间块；补充视频归入 Motion。拖动时间块移动，拖动边缘调整时长，双击编辑，Esc 收起。上下排列只用于避让，不改变合成顺序。可在「规格」中切换独立字幕轴，不影响字幕烧录。M 或右键标尺添加章节，拖动菱形调整时间。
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
