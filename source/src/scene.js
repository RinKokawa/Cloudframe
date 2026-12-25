import {icon,iconButton} from './icons'
import {poses, toLocal, localPose, recordPose} from './render.js'

export function scene(api) {
  const {screen,video} = api
  const toolbar=document.createElement('div')
  toolbar.className='sceneTools wsRow'
  toolbar.innerHTML=`<button class="picked">场景</button><button>成片</button><span class="grow"></span><button title="安全框和参考线"></button><button title="缩小"></button><button title="适应画布">适应</button><button title="放大"></button>`
  const [edit,preview,guide,minus,fit,plus]=toolbar.querySelectorAll('button')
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
  const box=plane.querySelector('.selectionBox')
  let editing=true, zoom=1, dx=0, dy=0, drag=null, player=null
  const ctx=document.createElement('canvas').getContext('2d')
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
    const width=Math.max(1,Math.min(viewport.clientWidth-24,(viewport.clientHeight-24)*ratio))
    const transform=`translate(${dx}px,${dy}px) scale(${zoom})`
    Object.assign(screen.style,{width:width+'px',height:width/ratio+'px',transform})
    const w=Math.min(width,width/ratio*16/9)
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
    const layer=api.current()
    box.hidden=true
    if(!editing||!layer||player)return
    const p=poses(api.layers(),video.currentTime).get(layer)
    if(!p||!visible(layer,p))return
    const [w,h]=size(layer,p)
    box.hidden=false
    box.classList.toggle('locked',!!layer.locked)
    Object.assign(box.style,{left:p.x/19.2+'%',top:p.y/10.8+'%',width:w*Math.abs(p.scale)/19.2+'%',height:h*Math.abs(p.scale)/10.8+'%',transform:`translate(-50%,-50%) rotate(${p.rotate}deg)`})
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
  function setMode(on){
    closeMedia();editing=on;plane.hidden=!on
    edit.classList.toggle('picked',on);preview.classList.toggle('picked',!on)
    guide.hidden=minus.hidden=fit.hidden=plus.hidden=!on
    if(!on)reset();else update()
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
    if(e.button===1||e.altKey)drag={pan:true,x:e.clientX-dx,y:e.clientY-dy}
    else {
      const handle=box.contains(e.target)
      const layer=handle?api.current():layers.findLast(l=>{
        const p=world.get(l)
        if(!visible(l,p)||l.locked||!p.scale)return false
        const [w,h]=size(l,p), q=toLocal(start,p)
        return Math.abs(q.x)<=w/2&&Math.abs(q.y)<=h/2
      })
      api.select(layer)
      if(!layer||layer.locked)return
      const parent=layers.find(l=>l.uid&&l.uid===layer.parent)
      drag={layer,start,pose:world.get(layer),parent:world.get(parent),original:layer.style,frames:layer.frames,
        style:localPose(layer,video.currentTime),mode:handle?e.target.tagName:'DIV'}
    }
    viewport.setPointerCapture(e.pointerId)
  }
  viewport.onpointermove=e=>{
    if(!drag)return
    if(drag.pan){dx=e.clientX-drag.x;dy=e.clientY-drag.y;locate();return}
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
    if(!d.changed)return
    if(cancel){d.layer.style=d.original;d.layer.frames=d.frames;api.repaint();api.syncFields();update()}
    else api.save()
  }
  viewport.onpointercancel=()=>end(true)
  viewport.onlostpointercapture=()=>end(false)
  viewport.addEventListener('click',e=>{if(editing&&!document.fullscreenElement&&!player)e.stopPropagation()},true)
  viewport.ondblclick=()=>{if(editing&&!player&&api.current()?.type==='text')api.editText()}
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!document.querySelector('dialog[open]')){end(true);closeMedia()}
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
