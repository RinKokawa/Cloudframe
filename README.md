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
