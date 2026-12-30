import {icon,iconButton} from './icons'
import {blockAt} from './timeBlocks.js'
import {poses, toLocal, localPose, recordPose} from './render.js'

export function scene(api) {
  const {screen,video} = api
  const toolbar=document.createElement('div')
  toolbar.className='sceneTools wsRow'
  toolbar.innerHTML=`<button class="sceneTab picked" aria-pressed="true">场景</button><button class="sceneTab" aria-pressed="false">成片</button><span class="grow"></span><span class="monitorFormat"></span><button title="安全框和参考线"></button><button title="缩小"></button><button title="适应画布">适应</button><button title="放大"></button>`
  const [edit,preview,guide,minus,fit,plus]=toolbar.querySelectorAll('button')
  fit.id='fitCanvas'
  toolbar.querySelector('.monitorFormat').textContent=YF.timeline.settings.width+' × '+YF.timeline.settings.height
  iconButton(guide,'grid','安全框和参考线')
  iconButton(minus,'minus','缩小')
  iconButton(plus,'plus','放大')
  const viewport=document.createElement('div')
  viewport.id='viewport'
  screen.before(toolbar,viewport)
  viewport.append(screen)
  const plane=document.createElement('div')
  plane.className='scenePlane'
  plane.innerHTML='<div class="safeFrame"></div><div class="selectionBox" hidden><i></i><i></i><i></i><i></i><b title="旋转"></b></div>'
  viewport.append(plane)
  const box=plane.querySelector('.selectionBox'),letters=screen.querySelector('#letters')
  const tag=document.createElement('span')
  tag.className='objectTag';tag.hidden=true
  viewport.append(tag)
  let tagged,planeWidth=0,viewWidth=0,viewHeight=0
  let editing=true, zoom=1, dx=0, dy=0, drag=null, player=null
  const ctx=document.createElement('canvas').getContext('2d')
  const rack=document.getElementById('canvasTools'), status=document.getElementById('toolStatus'), tip=document.getElementById('toolTip')
  const draft=document.createElement('div')
  draft.className='shapeDraft';draft.hidden=true;plane.append(draft)
  let tool='pointer'
  const tools=[
    ['pointer','选择','V','拖动对象移动，拖动控制点缩放或旋转 · Ctrl + 单击切换重叠对象'],
    ['hand','抓手','H','拖动画布平移，滚轮缩放'],
    ['zoomin','缩放','Z','单击放大，按住 Alt 单击缩小'],
    ['type','文字','T','在画布中单击以添加文字'],
    ['rect','矩形','R','单击添加或拖动绘制矩形'],
    ['circle','圆形','U','单击添加或拖动绘制圆形'],
    ['line','线条','L','单击添加或拖动绘制线条']
  ]
  function chooseTool(name){
    if(drag)return
    tool=name;viewport.dataset.tool=name
    for(const b of rack.children)b.setAttribute('aria-pressed',String(editing&&b.dataset.tool===name))
    const [,label,,hint]=tools.find(t=>t[0]===name)
    status.replaceChildren(icon(editing?name:'monitor',14),editing?label:'成片')
    tip.textContent=editing?hint:'空格 播放 / 暂停　　F 全屏'
    update()
  }
  for(const [name,label,key] of tools){
    const b=iconButton(document.createElement('button'),name,label)
    b.title=label+'工具  ('+key+')'
    Object.assign(b.dataset,{tool:name,icon:name,key})
    b.onclick=()=>setMode(true,name)
    rack.append(b)
  }
  chooseTool('pointer')
  function size(l,p){
    if(l.type==='text'){
      ctx.font=`${p.weight||700} ${p.size}px "Microsoft YaHei UI",sans-serif`
      return [Math.max(50,ctx.measureText(p.text||'').width+18),p.size*1.3]
    }
    if(l.type==='circle')return Array(2).fill(2*(p.radius||50))
    return [p.width,l.type==='line'?Math.max(14,p.thickness||4):p.height]
  }
  function locate(){
    const ratio=YF.timeline.settings.width/YF.timeline.settings.height
    viewWidth=viewport.clientWidth;viewHeight=viewport.clientHeight
    const width=Math.max(1,Math.min(viewWidth-24,(viewHeight-24)*ratio))
    const transform=`translate(${dx}px,${dy}px) scale(${zoom})`
    Object.assign(screen.style,{width:width+'px',height:width/ratio+'px',transform})
    const w=Math.min(width,width/ratio*16/9)
    planeWidth=w
    Object.assign(plane.style,{width:w+'px',height:w*9/16+'px',transform})
    fit.textContent=zoom===1&&!dx&&!dy?'适应':Math.round(zoom*100)+'%'
    update()
  }
  function point(e){
    const r=plane.getBoundingClientRect()
    return {x:(e.clientX-r.left)*1920/r.width,y:(e.clientY-r.top)*1080/r.height}
  }
  function visible(l,p){return !p.hidden && video.currentTime>=l.start && video.currentTime<l.end}
  function update(){
    const item=api.selection(),layer=item?.layer||item?.visual
    const show=editing&&tool==='pointer'&&!player
    letters.classList.toggle('selectedCue',!!(show&&video.paused&&item?.lane==='subtitle'&&!item.clip&&
      video.currentTime>=item.start&&video.currentTime<item.end))
    if(!show||!layer){box.hidden=tag.hidden=true;return}
    const p=item.layer?poses(api.layers(),video.currentTime).get(layer):localPose(layer,video.currentTime)
    if(!p||!visible(layer,p)){box.hidden=tag.hidden=true;return}
    const [w,h]=size(layer,p)
    const width=w*Math.abs(p.scale),height=h*Math.abs(p.scale)
    box.hidden=false
    box.classList.toggle('locked',!!layer.locked||!item.layer)
    Object.assign(box.style,{left:p.x/19.2+'%',top:p.y/10.8+'%',width:width/19.2+'%',height:height/10.8+'%',transform:`translate(-50%,-50%) rotate(${p.rotate}deg)`})
    // The label is not part of the output canvas or the rotated/scaled gizmo.
    if(tagged!==item){
      tagged=item
      const name=document.createElement('span');name.textContent=item.name
      tag.replaceChildren(icon(item.icon,13),name)
      if(item.locked)tag.append(icon('lock',12))
    }
    const scale=planeWidth*zoom/1920,rad=p.rotate*Math.PI/180
    const x=viewWidth/2+dx+(p.x-960)*scale,y=viewHeight/2+dy+(p.y-540)*scale
    const c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad))
    const halfW=(width*c+height*s)*scale/2,halfH=(width*s+height*c)*scale/2
    tag.hidden=!video.paused||x+halfW<0||x-halfW>viewWidth||y+halfH<0||y-halfH>viewHeight
    if(!tag.hidden){
      const left=Math.max(6,Math.min(x-halfW,viewWidth-96))
      const gap=box.classList.contains('locked')?6:Math.max(26,26*zoom)
      const top=y-halfH>gap+30?y-halfH-gap-26:Math.min(viewHeight-27,y+halfH+gap)
      Object.assign(tag.style,{left:left+'px',top:top+'px',maxWidth:Math.min(200,viewWidth-left-6)+'px'})
    }
  }
  function reset(){dx=dy=0;zoom=1;locate()}
  function changeZoom(factor){zoom=Math.min(4,Math.max(.25,zoom*factor));locate()}
  fit.onclick=reset;minus.onclick=()=>changeZoom(.8);plus.onclick=()=>changeZoom(1.25)
  guide.onclick=()=>guide.classList.toggle('picked',plane.classList.toggle('guides'))
  function closeMedia(){
    if(!player)return
    player.querySelector('video,audio')?.pause()
    player.remove();player=null;update()
  }
  function setMode(on,name='pointer'){
    closeMedia();editing=on;plane.hidden=!on
    edit.classList.toggle('picked',on);preview.classList.toggle('picked',!on)
    edit.setAttribute('aria-pressed',String(on));preview.setAttribute('aria-pressed',String(!on))
    viewport.classList.toggle('cleanPreview',!on)
    guide.hidden=minus.hidden=fit.hidden=plus.hidden=!on
    if(!on)reset()
    chooseTool(name)
  }
  edit.onclick=()=>setMode(true);preview.onclick=()=>setMode(false)
  video.addEventListener('play',closeMedia)
  viewport.onwheel=e=>{
    if(!editing||player)return
    e.preventDefault();changeZoom(e.deltaY>0?.9:1/.9)
  }
  viewport.onpointerdown=e=>{
    if(player||!editing||document.fullscreenElement||e.button>1||drag)return
    e.preventDefault();video.pause()
    const start=point(e), layers=api.layers(), world=poses(layers,video.currentTime)
    if(tool==='zoomin'&&e.button===0){changeZoom(e.altKey?.8:1.25);return}
    if(e.button===1||e.altKey||tool==='hand')drag={pan:true,x:e.clientX-dx,y:e.clientY-dy}
    else if(tool!=='pointer'){
      if(start.x<0||start.y<0||start.x>1920||start.y>1080)return
      drag={shape:tool==='type'?'text':tool,start,style:{x:Math.round(start.x),y:Math.round(start.y)}}
    }else {
      const handle=!e.ctrlKey&&box.contains(e.target)
      let item=api.selection()
      if(!handle){
        const caption=letters.getBoundingClientRect()
        if(!e.ctrlKey&&caption.width&&e.clientX>=caption.left&&e.clientX<=caption.right&&
            e.clientY>=caption.top&&e.clientY<=caption.bottom)return api.pickCaption()
        const hits=api.objects().filter(({layer,visual,locked})=>{
          const l=layer||visual
          if(locked||!l||video.currentTime<l.start||video.currentTime>=l.end)return false
          const p=layer?world.get(layer):localPose(l,video.currentTime)
          if(p.hidden||!p.scale)return false
          const [w,h]=size(l,p), q=toLocal(start,p)
          return Math.abs(q.x)<=w/2&&Math.abs(q.y)<=h/2
        })
        item=blockAt(hits,video.currentTime,e.ctrlKey?item:null,e.ctrlKey)
      }
      api.pick(item)
      const layer=item?.layer
      if(!layer||layer.locked)return
      const parent=layers.find(l=>l.uid&&l.uid===layer.parent)
      drag={layer,start,x:e.clientX,y:e.clientY,pose:world.get(layer),parent:world.get(parent),original:layer.style,frames:layer.frames,
        style:localPose(layer,video.currentTime),mode:handle?e.target.tagName:'DIV'}
    }
    viewport.setPointerCapture(e.pointerId)
  }
  viewport.onpointermove=e=>{
    if(!drag)return
    if(drag.pan){dx=e.clientX-drag.x;dy=e.clientY-drag.y;locate();return}
    if(drag.shape){
      const {shape,start}=drag
      if(shape==='text')return
      const cur=point(e), dx=cur.x-start.x,dy=cur.y-start.y
      if(Math.hypot(dx,dy)<4&&draft.hidden)return
      const width=Math.max(1,Math.abs(dx)), height=Math.max(1,Math.abs(dy)), radius=Math.max(width,height)/2
      const style=drag.style={x:(cur.x+start.x)/2,y:(cur.y+start.y)/2}
      if(shape==='circle')style.radius=Math.max(1,radius)
      else if(shape==='line')Object.assign(style,{width:Math.max(1,Math.hypot(dx,dy)),rotate:Math.atan2(dy,dx)*180/Math.PI,thickness:4})
      else Object.assign(style,{width,height})
      draft.hidden=false
      Object.assign(draft.style,{left:style.x/19.2+'%',top:style.y/10.8+'%',
        width:(style.width??radius*2)/19.2+'%',height:(style.thickness??style.height??radius*2)/10.8+'%',
        transform:'translate(-50%,-50%) rotate('+(style.rotate||0)+'deg)',borderRadius:shape==='circle'?'50%':'0'})
      return
    }
    if(!drag.changed&&Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<2)return
    const {layer,start,pose,parent,style,mode}=drag
    const cur=point(e), out={}
    const distance=q=>Math.hypot(q.x-pose.x,q.y-pose.y)
    const angle=q=>Math.atan2(q.y-pose.y,q.x-pose.x)*180/Math.PI
    if(mode==='I')out.scale=Math.max(.01,Math.min(100,(style.scale??1)*distance(cur)/Math.max(1,distance(start))))
    else if(mode==='B')out.rotate=Math.round(((style.rotate||0)+angle(cur)-angle(start))/(e.shiftKey?15:1))*(e.shiftKey?15:1)
    else {
      const dest={x:pose.x+cur.x-start.x,y:pose.y+cur.y-start.y}
      for(const [key,center] of [['x',960],['y',540]]){
        const snap=!e.shiftKey&&Math.abs(dest[key]-center)<10/zoom
        if(snap)dest[key]=center
        plane.classList.toggle('snap-'+key,snap)
      }
      const a=toLocal(pose,parent), b=toLocal(dest,parent)
      out.x=Math.round((style.x??960)+b.x-a.x);out.y=Math.round((style.y??540)+b.y-a.y)
    }
    if(drag.frames?.some(f=>f.pose))recordPose(layer,video.currentTime,out)
    else layer.style={...drag.original,...out}
    drag.changed=true;api.repaint();api.syncFields();update()
  }
  function end(cancel){
    if(!drag)return
    const d=drag;drag=null
    plane.classList.remove('snap-x','snap-y')
    if(d.shape){
      draft.hidden=true
      if(!cancel){
        chooseTool('pointer')
        for(const key in d.style)d.style[key]=Math.round(d.style[key])
        api.addShape(d.shape,d.style)
        if(d.shape==='text')api.editText()
      }
      return
    }
    if(!d.changed)return
    if(cancel){d.layer.style=d.original;d.layer.frames=d.frames;api.repaint();api.syncFields();update()}
    else api.save()
  }
  viewport.onpointercancel=()=>end(true)
  viewport.onlostpointercapture=()=>end(false)
  viewport.addEventListener('click',e=>{if(editing&&!document.fullscreenElement&&!player)e.stopPropagation()},true)
  viewport.ondblclick=()=>{if(editing&&!player&&api.selection()?.layer?.type==='text')api.editText()}
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!document.querySelector('dialog[open]')){end(true);closeMedia();chooseTool('pointer')}
  })
  function media(item,url,type){
    closeMedia();video.pause()
    player=document.createElement('div');player.className='mediaPreview'
    const node=document.createElement(type==='图片'?'img':type==='音频'?'audio':'video')
    node.controls=true;node.src=url
    const close=document.createElement('button');close.append('返回工程',icon('close'));close.onclick=closeMedia
    player.append(node,close);viewport.append(player);update()
  }
  new ResizeObserver(locate).observe(viewport)
  return {viewport,update,point,media,closeMedia,editing:()=>setMode(true),dragging:()=>!!drag}
}
