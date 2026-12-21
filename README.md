# Cloudframe · 云帧

A local-first Windows video editor for humans and AI agents. Edit bilingual subtitles against a waveform, animate overlays with JavaScript, and control playback through a local API.

云帧是一款本地视频剪辑工具，支持双语字幕对轴、脚本动效和 Agent 协作。当前版本为早期预览版 **0.2**，桌面程序和本地数据目录沿用 Yunframe 名称。

## 在 Windows 上构建

准备 Windows x64、WebView2、Node.js 24、Rust MSVC 1.95 和 Visual Studio 2022 C++ 生成工具。将 FFmpeg 和 FFprobe 加入 PATH，使用 PowerShell 运行以下命令。

```powershell
.\source\build.ps1
.\Yunframe.exe
```

## 开始剪辑

1. 启动后进入工程列表页，可以搜索、排序、切换网格或列表。点击「＋ 导入视频」导入本地 H.264 MP4 和 UTF-8 SRT，双语 SRT 每条的第一行放中文，第二行放原文。点击工程进入编辑器，左上角「工程列表」返回；工程菜单可以重命名、查看信息或删除。
2. 右键字幕列表或时间轴中的字幕片段打开菜单，双击进入波形对轴。按住 Ctrl 滚动鼠标滚轮缩放时间轴。
3. 在 Motion 面板编写 JavaScript，按 Ctrl+Enter 预览。按 I 和 O 标记导出区间。

MP4 导出支持原片、Motion 图层和固定样式的双语字幕。资料卡、翻译弹幕、字幕动效和片尾特效目前仅支持预览。仓库不含视频、字幕工程或预编译程序。

## Agent API

应用运行时监听 `http://127.0.0.1:18762`。在同一 Windows 用户下运行 `node demo.mjs` 可列出工程。请勿公开本机令牌或将端口转发到公网。

[API 文档与 Motion 示例](API.md) · [Node.js 客户端](yunframe.mjs)

## 技术栈

Tauri 2 和 Rust 负责桌面窗口、媒体读取、工程存储和 HTTP 服务。React 与 TypeScript 构建时间轴工具栏及菜单，WebGPU 绘制波形和片段，Canvas 2D 提供兼容模式。字幕编辑和 Motion 预览沿用 JavaScript，FFmpeg 负责导出。

## 工程历史

编辑器顶部的「工程历史」会先保存正在进行的编辑。左栏选择一条记录，右侧默认对比当前工程，也可以换成其他记录。点击「恢复所选记录」并确认后会新增一条恢复记录，原进度可以再次恢复。命名快照可单独筛选。

- 追踪已保存的字幕、对轴、特效、剪辑区间、Motion、发布文案和模板中的资料卡数据。外部资料卡改动在程序检测到时记录，连续改动可能合并。未保存的草稿、工程名称、播放位置、视频和 HTML 模板代码不在恢复范围内。
- 每个工程首次打开或通过工程接口访问时初始化。旧版最多导入一个有效且修订号不同的剪辑备份，配套资料卡和发布文案沿用初始化时的数据。若基础字幕文件改变，可对比旧记录，但不能直接按旧序号恢复。
- 历史存储在 %LOCALAPPDATA%\YunframeStudio2 下的独立 .history.sqlite3 文件。相同图片和未改变的数据分块复用。历史不会自动过期，永久删除导入工程也会删除它的历史。需要备份时先关闭程序，连同素材、模板和本机数据目录一起备份。
- 如内置工程不在程序的上一级目录，可在 Yunframe.exe 旁放一个 UTF-8 格式的 projects.local 文件，单行填写三个工程文件夹的父目录绝对路径。只使用受信任的本地工程模板。该文件不提交到 Git。

构建后运行 python source/tests/history.py 可在隔离的临时目录测试历史接口，测试使用 18763 端口。
