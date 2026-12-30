import type {ReactNode} from 'react'
import {Icon} from './icons'

export function Dock({children}:{children:ReactNode}){
  return <>
    <nav id="toolRail" aria-label="工具栏">
      <div id="canvasTools" role="group" aria-label="画布工具"/>
      <div className="railGroup">
        <button id="addFilm" title="主视频编排" aria-label="主视频编排"><Icon name="film"/></button>
        <button id="addCard" title="资料卡编排" aria-label="资料卡编排"><Icon name="addImage"/></button>
      </div>
      <div className="grow"/>
      <div className="railGroup">{children}</div>
    </nav>
    <footer id="cfStatus">
      <span id="toolStatus"/><span id="toolTip"/><span className="grow"/>
      <span id="sequenceFormat"/><span id="device" title="时间轴渲染">Canvas 2D</span>
    </footer>
    <div id="dock">
      <div id="dockGrip" title="拖动调整时间轴高度，双击恢复默认" />
      <div className="bar">
        <button id="sequenceName" title="主视频编排"><Icon name="sequence"/>主序列</button>
        <b id="tc" title="当前时间"/>
        <div className="toolsCluster">
          <button id="undoBtn" title="撤销 Ctrl+Z" aria-label="撤销"><Icon name="undo"/></button>
          <button id="redoBtn" title="重做 Ctrl+Y" aria-label="重做"><Icon name="redo"/></button>
        </div>
        <div className="toolsCluster">
          <button id="stepL" title="上一帧 (,)" aria-label="上一帧"><Icon name="stepL"/></button>
          <button id="stepR" title="下一帧 (.)" aria-label="下一帧"><Icon name="stepR"/></button>
          <button id="splitMain" title="在播放头分割主视频  Ctrl+K" aria-label="分割主视频"><Icon name="cut"/></button>
        </div>
        <div className="toolsCluster">
          <button id="inPt" aria-label="设置入点" title="设置入点 (I)"><Icon name="in"/><span>入点</span></button>
          <button id="outPt" aria-label="设置出点" title="设置出点 (O)"><Icon name="out"/><span>出点</span></button>
          <button id="clearPt" title="清除入点和出点" aria-label="清除选区"><Icon name="clear"/></button>
          <button id="loopPt" aria-pressed="false" title="循环选区" aria-label="循环选区"><Icon name="repeat"/></button>
        </div>
        <div className="toolsCluster">
          <button id="mixOpen" title="添加合成对象"><Icon name="plus"/>对象</button>
          <button id="mixMarks" title="管理章节，按 M 添加章节"><Icon name="flag"/>章节</button>
          <button id="mixCfg" title="工程规格与字幕轴"><Icon name="settings"/>规格</button>
        </div>
        <span id="selection"/>
        <span id="objectSelection" hidden/>
        <span className="grow"/>
        <div className="toolsCluster">
          <button id="filmstrip" title="视频缩略图" aria-label="视频缩略图" aria-pressed="true"><Icon name="film"/></button>
          <button id="followTime" aria-pressed="true" className="picked" title="时间轴跟随播放头" aria-label="跟随播放头"><Icon name="focus"/><span>跟随</span></button>
        </div>
        <div className="toolsCluster">
          <button id="minusZ" aria-label="缩小时间轴" title="缩小时间轴"><Icon name="minus"/></button>
          <input id="zoomTime" aria-label="时间轴缩放" type="range" min="0" max="100" defaultValue="42"/>
          <button id="plusZ" aria-label="放大时间轴" title="放大时间轴"><Icon name="plus"/></button>
          <button id="whole" aria-label="全览时间轴" title="全览时间轴"><Icon name="fit"/><span>全览</span></button>
        </div>
      </div>
      <div id="lanes"><canvas id="gpu"/><canvas id="tracks"/><canvas id="filmFrames" hidden/><div id="focusRange" aria-hidden="true" hidden/><i id="headLine"/><div id="hoverTime" hidden/></div>
    </div>
    <dialog id="apiInfo"><h3>本机 Agent API</h3><p id="address"/><p>凭据和项目自动保存在本机。外部程序需读取 agent.token。</p><button id="openData">数据目录</button> <button id="openDocs">API 文档</button> <button id="hideApi">关闭</button></dialog>
  </>
}
