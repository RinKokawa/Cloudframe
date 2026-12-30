import {desktop} from './desktop.js'
import {filmstrip} from './filmstrip.js'
import {chapterRuler} from './chapterRuler'
import {icon,iconButton} from './icons'
import {captionInspector} from './captionInspector.js'
import {workspace} from './workspace.js'
import {blockAt,clipBlocks,layerBlock} from './timeBlocks.js'
import {trackGroups} from './trackGroups'
import {mixer} from './mixer'
import {arrange} from './arrange'
import {paintExport,paint,frameTimes,listen} from './render'
export function startStudio(ui){
 const el=id=>document.getElementById(id),one=s=>document.querySelector(s),mount=(p,html)=>p.insertAdjacentHTML('beforeend',html)
 const api='/api/v1/projects/'+YF.id+'/'
 async function req(op,body){
  const r=await fetch(op.startsWith('/')?op:api+op,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  let x=await r.json();if(!r.ok)throw Error(x.error||'请求失败');return x
 }
 try{localStorage.setItem('yf.open.'+YF.id,String(Date.now()))}catch{}
 document.title='Cloudframe · '+YF.projects.find(p=>p.id===YF.id).name
 document.body.classList.add('studio')
 const logo=one('header .brand')
 const brand=document.createElement('button')
 brand.className='brand'
 brand.type='button'
 brand.title='返回首页'
 brand.setAttribute('aria-label','Cloudframe · 返回首页')
 brand.append(...logo.querySelectorAll('svg'))
 logo.replaceWith(brand)
 one('header .title').innerHTML='<select id="library" aria-label="切换工程" title="切换工程"></select>'
 for(let p of YF.projects)if(!p.hidden||p.id===YF.id)el('library').add(new Option(p.name,p.id,false,p.id===YF.id))
 el('library').after(icon('arrow',13))
 el('saved').before(Object.assign(document.createElement('button'),{id:'hub',textContent:'API :'+location.port,title:'本机 Agent API'}))
 el('saved').setAttribute('role','status')
 const transport=document.createElement('div')
 transport.className='transport'
 el('prev').before(transport)
 transport.append(el('prev'),el('play'),el('next'))
 mount(one('main'),' <div id="rail"><button data-tab="properties" class="picked">属性</button><button data-tab="looks">字幕样式</button><button data-tab="motion">Motion</button></div><div id="looks" hidden></div><div id="motionEdit" hidden><div class="bar"><strong>场景脚本</strong><span class="grow"></span><button id="insert">示例</button><button id="runCode" class="blue">运行</button></div><textarea id="codeBox" spellcheck="false" placeholder="JavaScript · Ctrl + Enter 运行"></textarea><div id="result"></div><div class="hint">1920 × 1080　·　秒　·　中心锚点<br>text / rect / line / circle / card<br>cue(1).start　wait(1)　parallel(…)　to(…) </div><div class="bar"><button id="jumpFx">定位动效</button><button id="clearFx">清空场景</button><button id="saveFx">导出 JS</button></div></div>')
 for(const c of [...document.querySelectorAll('main>section>.fx')])el('looks').append(c)
 let studio, mediaPending=false, resumeMedia=null, originalDuration
 const prepare=async()=>{
  if(renderBusy||drag||studio?.dragging()||box.dataset.modified==='1')throw Error('请先完成导出、拖动或保存 Motion 草稿')
  v.pause()
  await flush()
  while(writing||polling)await new Promise(r=>setTimeout(r,30))
  if(blocked||pending)throw Error('当前修改尚未保存')
  return rev
 }
 ui.mount(YF.id,YF.projects.find(p=>p.id===YF.id).name,prepare)
 el('hub').onclick=()=>{el('address').textContent=location.origin+'/api/v1';el('apiInfo').showModal()}
 el('hideApi').onclick=()=>el('apiInfo').close()
 el('openData').onclick=()=>req('/folder',{});el('openDocs').onclick=()=>req('/docs',{})
 const base=el('screen'),mc=document.createElement('canvas');mc.width=1920;mc.height=1080;mc.id='stageFx';base.append(mc)
 const ctx=mc.getContext('2d'),cv=el('tracks'),gc=cv.getContext('2d'),box=el('codeBox')
 let start=0,span=45,auto=true,loop=false,cut=YF.cut||[null,null],layers=YF.layers,rev=YF.rev,code=YF.code,dirty=true,lastPaint=-1,drag=null,head=0
 const project=()=>JSON.stringify({edit:data,code,layers,cut})
 let last=project(),undo=[],redo=[],pending=false,writing=false,blocked=false,task=null
 const status=s=>{
  const saved=el('saved')
  saved.title=s
  saved.replaceChildren()
  if(s==='已保存'||s==='已同步')saved.append(icon('check',14))
  saved.append(s)
 }
 async function flush(){
  if(blocked||writing||!pending)return
  writing=true;pending=false
  try{const x=await req('state',{...JSON.parse(last),rev});rev=x.rev;status('已保存')}
  catch(e){blocked=true;status(e.message);toast('未保存，请先备份当前编辑。'+e.message)}
  finally{writing=false;if(pending&&!blocked)flush()}
 }
 async function leave(url){
  await flush();while(writing)await new Promise(r=>setTimeout(r,40))
  if(blocked){toast('尚未保存，请先备份当前编辑再离开');return}
  if(renderBusy){toast('正在导出，请先结束导出');return}
  if(box.dataset.modified==='1'){
   if(box.value!==code&&!confirm('当前脚本尚未运行，放弃草稿并切换？'))return
   box.dataset.modified='0'
  }
  try{if(v.readyState>=1)localStorage.setItem(key+'.pos',String(v.currentTime))}catch{}
  location.href=url
 }
 el('library').onchange=e=>leave('/edit/'+e.target.value)
 brand.onclick=()=>leave('/')
 const arrangeMedia=arrange({req,video:v,getLayers:()=>layers,change:list=>{layers=list;window.studioSave();lastPaint=-1;dirty=true;tick();studio?.refresh()},prepare,seek:t=>seekTo(t)})
 const subtitlesVisible=()=>data.showSubtitleLane ?? (tl.tracks.some(t=>t.type==='subtitle'&&t.clips.length>0)||rows.some((r,i)=>!!(zh(i)||txt(i))))
 const openMixer=mixer({req,video:v,prepare,seek:t=>seekTo(t),notify:toast,subtitlesVisible,
  setSubtitles:async value=>{data.showSubtitleLane=value;window.studioSave();tick();return prepare()}})
 const tl=YF.timeline,cfg=tl.settings
 for(const [id,name] of Object.entries({insert:'plus',runCode:'play',hub:'status'}))el(id).prepend(icon(name))
 const strip=filmstrip(v,el('filmFrames'))
 const stripButton=el('filmstrip')
 stripButton.setAttribute('aria-pressed',String(localStorage.getItem('cf.filmstrip')!=='off'))
 stripButton.onclick=()=>{
  const on=stripButton.getAttribute('aria-pressed')!=='true'
  stripButton.setAttribute('aria-pressed',String(on))
  localStorage.setItem('cf.filmstrip',on?'on':'off')
  dirty=true;tick()
 }
 el('splitMain').onclick=()=>{v.pause();studio.closeMedia();studio.primary(v.currentTime,true)}
 for(const [id,name,label] of [['zoomout','zoomout','缩小'],['zoomin','zoomin','放大']])if(el(id))iconButton(el(id),name,label)
 el('mixOpen').onclick=()=>openMixer()
 el('mixMarks').onclick=()=>openMixer('chapters')
 el('mixCfg').onclick=()=>openMixer('settings')
 const resume=sessionStorage.getItem('cf.mix.'+YF.id)
 if(resume!==null){
 sessionStorage.removeItem('cf.mix.'+YF.id)
 const jump=()=>seekTo(+resume)
 if(v.readyState)queueMicrotask(jump);else v.addEventListener('loadedmetadata',jump,{once:true})
 }
 const ruler=chapterRuler(el('lanes'),tl.chapters,t=>X(t))
 const rulerHeight=27+ruler.height
 const layout=trackGroups(el('lanes'),{
  rulerHeight,
  x:t=>X(t),length:()=>length(),pause:()=>v.pause(),error:toast,
  wheel:(e,x)=>timelineWheel(e,x),seek:x=>{v.pause();seekTo(at(x))},
  pick:(item,jump)=>studio?.pick(item,jump),preview:item=>studio?.previewTime(item),
  add:type=>openMixer('tracks',0,false,{type}),
  edit:item=>{
   if(item.clip)return openMixer('tracks',item.index,false,{position:item.position})
   if(item.layer?.manual)return studio.pick(item)
   if(item.layer)return one('[data-tab=motion]').click()
   seekTo(item.start)
  },
  async commit(item,next){
   if(item.locked||renderBusy)return
   if(item.layer){
    if(layers[item.index]!==item.layer)throw Error('对象已更新，请重试')
    Object.assign(item.layer,next)
    if(next.offset!=null){item.layer.style.offset=next.offset;delete item.layer.offset}
    window.studioSave();tick();studio.refresh()
    return
   }
   if(tl.tracks[item.index]?.clips[item.position]!==item.clip)throw Error('片段已更新，请重试')
   const tracks=structuredClone(tl.tracks)
   const clip=tracks[item.index].clips[item.position]
   clip.start=next.start;clip.duration=next.end-next.start
   if(next.offset!=null)clip.offset=next.offset
   await saveMedia({tracks})
  }
 })
 const [motionLane,videoLane,subtitleLane,audioLane]=layout.sections
 const isCaption=(y,t)=>layout.hit(y)===subtitleLane&&rows.some((r,i)=>r.a<=t&&t<r.b&&(zh(i)||txt(i)))
  cv.addEventListener('contextmenu',e=>{if(e.offsetY<rulerHeight){e.preventDefault();seekTo(at(e.offsetX));openMixer('chapters',0,true)}})
 el('addFilm').onclick=el('sequenceName').onclick=()=>arrangeMedia('main')
 el('addCard').onclick=()=>arrangeMedia('card')
 window.studioSave=()=>{let x=project();if(last===x)return;undo.push(last);if(undo.length>50)undo.shift();redo=[];last=x;schedule()}
 function schedule(){pending=true;dirty=true;lastPaint=-1;status('保存中…');clearTimeout(task);task=setTimeout(flush,150)}
 function apply(x){
  data={id:key,base:defaults(),edits:{},fx:{},...x.edit};sourceTimes.forEach((t,i)=>assign(i,t));restoreTimes(data);render()
  if(typeof loadEnding==='function')loadEnding()
  cut=x.cut||[null,null];code=x.code;layers=x.layers;box.value=code;box.dataset.modified='0';lastPaint=-1;dirty=true;last=project()
  // Restoring an edit replaces layer objects. Rebuild the timeline bindings
  // immediately, even if the transport is paused and no seek will fire.
  active=-2;sync(true);studio?.refresh();tick()
  el('result').textContent=layers.length+' 个图层'
 }
 function travel(from,to){if(studio?.dragging()||mediaPending||!from.length||document.querySelector('dialog[open]'))return;to.push(last);apply(JSON.parse(from.pop()));schedule()}
 el('undoBtn').onclick=()=>travel(undo,redo);el('redoBtn').onclick=()=>travel(redo,undo)
 window.addEventListener('beforeunload',e=>{if(pending||writing||blocked||renderBusy||box.dataset.modified==="1"){flush();e.preventDefault();e.returnValue=''}})
 let cardVersion=YF.cardVersion, retryCards=0
 function refreshCards(next){
  const {creditSlots:slots,creditInfo:info,creditImages:images,placements:places,chapterData:chapters,lifeCards:life}=next
  const dictionary=x=>x&&typeof x==='object'&&!Array.isArray(x)
  const validRange=r=>Array.isArray(r)&&Number.isInteger(r[0])&&Number.isInteger(r[1])&&r[0]>=1&&r[0]<=r[1]&&r[1]<=rows.length
  const hasSidebar=typeof chapterData!=='undefined'
  if(!dictionary(info)||!dictionary(images)||!Array.isArray(slots)||
     !slots.every(r=>validRange(r)&&r.length>2&&r.slice(2).every(k=>Array.isArray(info[k])))||
     !Array.isArray(places)||!places.every(validRange)||
     (hasSidebar&&(!Array.isArray(chapters)||!chapters.every(c=>Array.isArray(c)&&Number.isInteger(c[0])&&c[0]>=0&&c[0]<=rows.length)))||
     (typeof lifeCards!=='undefined'&&!dictionary(life)))throw Error('资料卡数据尚未就绪')
  const replace=(target,value)=>{
   for(const k of Object.keys(target))delete target[k]
   for(const [k,v] of Object.entries(value))if(k!=='__proto__')target[k]=v
  }
  replace(creditInfo,info);replace(creditImages,images)
  creditSlots.splice(0,creditSlots.length,...slots)
  placements.splice(0,placements.length,...places)
  if(typeof lifeCards!=='undefined')replace(lifeCards,life)
  if(hasSidebar){
   chapterData.splice(0,chapterData.length,...chapters)
   el('cardN').textContent=slots.length;el('chapterN').textContent=chapters.length
   if(markerPane!=='subs'){
    const scroll=pointBox.scrollTop
    renderPoints();pointBox.scrollTop=scroll
   }
  }
  creditSlot=null;syncProducts(v.currentTime);dirty=true;tick()
  cardVersion=next.version
  toast('资料卡已更新 · '+slots.length+' 张')
 }
 mount(document.body,'<dialog id="assetChoice"><form method="dialog"><strong>替换资料卡图片</strong><p>使用同一张图片的卡片会一起更新。</p><button value="copy" autofocus>复制到工程</button> <button value="link">链接原文件</button> <button value="cancel">取消</button><small>链接只保存绝对路径，移动或删除原图会导致图片离线。</small></form></dialog>')
 const choice=el('assetChoice')
 document.addEventListener('contextmenu',e=>{
  const img=e.target.closest('img[data-card-image]')
  if(!img||renderBusy||choice.open)return
  e.preventDefault();e.stopImmediatePropagation()
  const key=img.dataset.cardImage,version=cardVersion
  choice.returnValue='cancel'
  choice.onclose=async()=>{
   const mode=choice.returnValue
   if(!['copy','link'].includes(mode))return
   try{
    const result=await req('card-image',{key,version,mode})
    if(!result.cancelled)refreshCards(await req('cards'))
   }catch(err){toast(err.message)}
  }
  choice.showModal()
 },true)
 let polling=false
 setInterval(async()=>{
  if(mediaPending||polling||writing||blocked||pending||renderBusy||drag||studio?.dragging()||document.querySelector('dialog[open]'))return
  polling=true
  try{
   const x=await req('poll',{time:v.currentTime,gpu:el('device').textContent,cards:creditSlots.length,cardVersion,draft:box.dataset.modified==='1',playing:!v.paused})
   if(x.cardVersion&&x.cardVersion!==cardVersion&&Date.now()>retryCards){
    try{
     const next=await req('cards')
     if(!drag&&!renderBusy&&!document.querySelector('dialog[open]'))refreshCards(next)
    }catch(err){retryCards=Date.now()+3000;status('资料卡更新失败，稍后重试');console.warn(err)}
   }
   if(x.rev!==rev&&!pending&&!writing){
    const fresh=await req('state')
    if(!pending&&!writing&&!studio?.dragging()&&box.dataset.modified!=='1'){if(['tracks','settings','chapters','background','muteSource','hideSource'].some(key=>JSON.stringify(fresh[key])!==JSON.stringify(YF[key]))){sessionStorage.setItem('cf.mix.'+YF.id,String(v.currentTime));location.reload();return}if(JSON.stringify(fresh.edit?.clips??null)!==JSON.stringify(data.clips??null)){location.reload();return}undo.push(last);redo=[];apply(fresh);rev=fresh.rev;status('已同步')}
    else status('有新版本，请备份草稿')
   }
   if(x.event){const e=x.event;if(e.action==='seek')seekTo(e.time);else if(e.action==='play')v.play();else v.pause()}
  }catch(e){status('服务未连接')}finally{polling=false}
 },500)
 const limit=(x,a,b)=>Math.max(a,Math.min(b,x))
 function drawFx(t){
  if(lastPaint===t)return
  const visual=layers.concat(YF.extraLayers);if(!visual.length&&lastPaint>=0)return
  if(lastPaint<0||visual.some(l=>l.start<=t&&t<l.end||l.start<=lastPaint&&lastPaint<l.end))ctx.clearRect(0,0,1920,1080)
  lastPaint=t;mc.hidden=true
  paint(visual,t,ctx,mc,YF.id,v,()=>{if(!renderBusy){lastPaint=-1;drawFx(v.currentTime)}})
 }
 function sample(){return '// 从当前帧开始 · 运行后试看\n{\n const start = '+v.currentTime.toFixed(3)+';\n const fx = [parallel(\n   to(.65, {scale:1}, "back"),\n   to(.38, {opacity:1}, "out")\n ), wait(1.7), to(.55, {opacity:0,y:144}, "in")];\n const common = {start, duration:3, x:960, y:212, scale:.6, opacity:0};\n rect({...common,width:680,height:132,radius:22,color:"#102b53"}, ...fx);\n text({...common,text:"z² 周年纪念",size:62,color:"#a1efff"}, ...fx);\n}'}
 box.value=code||sample();box.oninput=()=>{box.dataset.modified='1';el('result').textContent='脚本已修改 · Ctrl + Enter 运行'}
 el('insert').onclick=()=>{box.value=(box.dataset.modified==='1'||code?box.value+'\n':'')+sample();box.oninput()}
 el('clearFx').onclick=()=>{box.value='';compile()}
 let compiler=null
 function compile(){
  const src=box.value
  if(compiler)compiler.terminate()
  const w=compiler=new Worker('/worker.js')
  const end=msg=>{w.terminate();el('result').textContent=msg}
  const timer=setTimeout(()=>{if(w===compiler)end('运行超时，已停止')},2000)
  w.onerror=e=>{clearTimeout(timer);end(e.message)}
  w.onmessage=e=>{
   clearTimeout(timer);const d=e.data
   if(d.error||!Array.isArray(d.layers)||d.layers.length>300)return end(d.error||'请控制在 300 层内')
   if(d.layers.some(l=>!Number.isFinite(l.end)||l.start>=v.duration))return end('图层超出片长')
   code=src;layers=[...d.layers,...layers.filter(l=>l.manual)];box.dataset.modified='0';window.studioSave();lastPaint=-1;drawFx(v.currentTime);studio.refresh()
   end(layers.length+' 个图层 · 已编译')
   if(layers.length){seekTo(layers.some(l=>v.currentTime>=l.start&&v.currentTime<l.end)?v.currentTime:layers[0].start);v.play()}
  }
  w.postMessage({code:src,time:v.currentTime,cues:rows.map((r,i)=>({start:r.a,end:r.b,zh:zh(i),original:txt(i)}))})
 }
 box.onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter')compile()}
 el('runCode').onclick=compile;el('saveFx').onclick=()=>save('motion.js',box.value)
 el('jumpFx').onclick=()=>{if(layers.length)seekTo(layers[0].start)}
 const length=()=>v.duration||rows.at(-1).b
 const X=t=>88+(t-start)*(cv.clientWidth-88)/span
 const at=x=>limit(start+(x-88)*span/(cv.clientWidth-88),0,length())
 function seekTo(t){v.currentTime=limit(t,0,length());sync(true);tick()}
 function zoomAt(p=.5){const marker=start+span*p;span=Math.min(length(),4*Math.pow(length()/4,Number(el('zoomTime').value)/100));start=limit(marker-span*p,0,length()-span);dirty=true;tick()}
 function flag(b,x){el(b).classList.toggle('picked',x);el(b).setAttribute('aria-pressed',String(x))}
 function scrollFollow(x){auto=x;flag('followTime',auto)}
 el('followTime').onclick=()=>{scrollFollow(!auto);tick()}
 el('zoomTime').oninput=()=>zoomAt(limit((v.currentTime-start)/span,0,1))
 for(let [id,n] of [['minusZ',8],['plusZ',-8],['whole',100]])el(id).onclick=()=>{el('zoomTime').value=+el('zoomTime').value+n;el('zoomTime').oninput()}
 for(let [id,n] of [['stepL',-1],['stepR',1]])el(id).onclick=()=>{v.pause();seekTo(v.currentTime+n/YF.fps)}
 function mark(i){let a=v.currentTime;if(i===0&&cut[1]!=null&&a>=cut[1])cut[1]=null;if(i===1&&cut[0]!=null&&a<=cut[0])cut[0]=null;cut[i]=a;window.studioSave();tick()}
 el('inPt').onclick=()=>mark(0);el('outPt').onclick=()=>mark(1);el('clearPt').onclick=()=>{cut=[null,null];loop=false;flag('loopPt',false);window.studioSave();tick()}
 el('loopPt').onclick=()=>{loop=!loop;flag('loopPt',loop);if(loop){seekTo(cut[0]||0);v.play()}}
 addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||['TEXTAREA','INPUT','SELECT'].includes(e.target.tagName))return
  const b=({i:'inPt',o:'outPt',',':'stepL','.':'stepR','ctrl+z':'undoBtn','ctrl+y':'redoBtn'})[(e.ctrlKey?'ctrl+':'')+e.key.toLowerCase()]
  if(b){e.preventDefault();el(b).click()}
 })
 function drawTracks(){
  const w=cv.clientWidth,d=devicePixelRatio
  const subs=subtitlesVisible()
  motionLane.items=layers.map(layerBlock)
  for(const [a,b,k] of [...creditSlots,...placements])if(rows[a-1]&&rows[b-1])
   motionLane.items.push({start:rows[a-1].a,end:Math.max(rows[b-1].b,rows[a-1].a+2.6),name:creditInfo[k]?.[1]||'资料卡',locked:true})
  motionLane.items.push(...clipBlocks(tl.tracks,'motion'))
  audioLane.items=clipBlocks(tl.tracks,'audio')
  layout.update(subs)
  const h=cv.clientHeight
  cv.width=Math.round(w*d);cv.height=Math.round(h*d);gc.scale(d,d)
  const rect=ui.batch(gc,w,h)
  function label(v,x,y,c='#b7c6da',max=20000){gc.fillStyle=c;gc.fillText(v,x,y,max)}
  rect(0,0,w,h,'#13161a')
  for(const lane of layout.rows)rect(0,lane.top,w,lane.pitch-1,'#1d2127')
  gc.save();gc.beginPath();gc.rect(88,0,w-88,h);gc.clip()
  gc.font='11px Consolas, monospace'
  const gap=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,1800,3600,7200].find(s=>s*(w-88)/span>88)||14400
  const step=gap/5
  for(let n=Math.ceil(start/step);n*step<start+span;n++){
   const t=n*step,x=Math.round(X(t))
   const major=n%5===0
   rect(x,rulerHeight-(major?9:5),1,major?9:5,major?'#657080':'#3c4451')
   if(major){
    rect(x,rulerHeight,1,h-rulerHeight,'#252b34')
    label(fmt(ms(t)).slice(length()>=3600?0:3,gap<1?11:8),x+4,ruler.height+15,'#a1abba')
   }
  }
  gc.font='12px "Microsoft YaHei UI",sans-serif'
  function block(a,b,lane,c,name){
   if(b<start||a>start+span)return
   const {y,height}=lane
   const x=Math.max(88,X(a)),width=Math.max(1,Math.min(w,X(b))-x-1)
   rect(x,y,width,height,c)
   rect(x,y,width,1,lane.color)
   if(width>2)rect(x,y,2,height,lane.color)
   if(name&&width>27){
    gc.save();gc.beginPath();gc.rect(x,y,width-3,height);gc.clip()
    label(name,x+7,y+height/2+4,'#e4efff');gc.restore()
   }
  }
  ruler.draw(w)
  for(const mark of tl.chapters){
   const x=X(mark.time)
   if(x>=88&&x<w)rect(x,rulerHeight,1,h-rulerHeight,/^#[a-f0-9]{6}$/i.test(mark.color)?mark.color:'#eeb968')
  }
  let cursor=0
  const clips=data.clips??[{asset:'@source',start:0,end:length()}]
  const showStrip=stripButton.getAttribute('aria-pressed')==='true'
  for(const c of clips){
   const next=cursor+c.end-c.start
   block(cursor,next,videoLane,'#20495a',showStrip?'':c.asset==='@source'?'原片':c.asset.split('/').pop())
   cursor=next
  }
  strip(showStrip,w-88,videoLane,start,span,clips)
  // Summarize concurrent objects, without changing their drawing order.
  function summary(lane,colors){
   const {height}=lane
   const events=[]
   for(const item of lane.items){
    if(item.end<=start||item.start>=start+span)continue
    events.push([item.start,1,item],[item.end,-1,item])
   }
   let previous=start
   const active=new Set()
   for(const [time,change,item] of events.sort((a,b)=>a[0]-b[0])){
    const count=active.size
    if(count&&time>previous){
     const x=Math.max(88,X(previous))
     rect(x,lane.y,Math.max(1,X(time)-x-1),height,colors[Math.min(count,colors.length)-1])
     rect(x,lane.y,Math.max(1,X(time)-x-1),1,lane.color)
     if(lane===motionLane&&X(time)-x>36){
      const name=count>1?count+' 个对象':active.values().next().value.name
      gc.save();gc.beginPath();gc.rect(x,lane.y,X(time)-x-5,height);gc.clip()
      label(name,x+7,lane.y+height/2+4,'#ebe6ff');gc.restore()
     }
    }
    if(change>0)active.add(item);else active.delete(item)
    previous=time
   }
  }
  summary(motionLane,['#47396b','#60528c','#7561a8','#8c70bf'])
  if(subs){
   for(const c of clipBlocks(tl.tracks,'subtitle'))if(!tl.tracks[c.index].hidden)block(c.start,c.end,subtitleLane,'#34517a',c.name)
   for(let i=0;i<rows.length;i++){const r=rows[i];if(r.a>start+span)break;if(r.b<start)continue;if(zh(i)||txt(i))block(r.a,r.b,subtitleLane,'#294f81',zh(i)||txt(i))}
  }
  summary(audioLane,['#123b37','#174a42','#215e50'])
  const center=audioLane.y+audioLane.height/2
  rect(88,center,w-88,1,'#366159')
  for(let x=88;x<w;x+=2){
   const a=Math.floor(at(x)*100),b=Math.ceil(at(x+2)*100)
   let amp=0
   for(let i=a;i<b;i+=Math.max(1,Math.floor((b-a)/30)))amp=Math.max(amp,peaks[i]||0)
   const y=Math.max(0,Math.sqrt(amp/255)*(audioLane.height/2-1))
   if(y>0)rect(x,center-y,1.6,y*2,'#56cfb3')
  }
  if(cut[0]!=null||cut[1]!=null){let l=X(cut[0]??0),r=X(cut[1]??length());rect(l,rulerHeight-5,r-l,3,'#f1c375');rect(l,rulerHeight-2,r-l,h-rulerHeight+2,'#ffc76012')}
  gc.restore();rect(0,0,88,h,'#202329')
  el('selection').textContent=cut.some(x=>x!==null)?fmt(ms(cut[0]||0))+' – '+fmt(ms(cut[1]??length())):''
  ui.submit();dirty=false
 }
 function tick(){
  if(!rows.length)return
  let t=v.currentTime
  if(loop&&!v.paused&&t>=(cut[1]??length())-.01){v.currentTime=cut[0]||0;return}
  if(auto&&!drag&&(t<start||t>start+span*.94&&start+span<length()-.01)){start=limit(t-span*.18,0,length()-span);dirty=true}
  if(dirty)drawTracks()
  head=X(t);el('headLine').hidden=head<88||head>cv.clientWidth;el('headLine').style.transform='translateX('+head+'px)'
  layout.playhead(head)
  el('tc').textContent=fmt(ms(t));drawFx(t);studio?.update()
 }
 function timelineWheel(e,x){
  if(e.ctrlKey){el('zoomTime').value=+el('zoomTime').value+Math.sign(e.deltaY)*4;zoomAt((x-88)/(cv.clientWidth-88))}
  else{scrollFollow(false);start=limit(start+(e.deltaX||e.deltaY)*span/1400,0,length()-span);dirty=true;tick()}
 }
 cv.onwheel=e=>{e.preventDefault();timelineWheel(e,e.offsetX)}
 cv.onpointerleave=()=>{el('hoverTime').hidden=true}
 cv.onpointerdown=e=>{if(e.button!==0)return;
  el('hoverTime').hidden=true
  if(e.offsetX<88)return
  v.pause();cv.setPointerCapture(e.pointerId);let t=at(e.offsetX);drag={seek:true}
  if(e.offsetY<rulerHeight){
   const hit=ruler.hit(e.offsetX,e.offsetY)
   if(hit){
    const mark=hit.mark
    drag={mark,time:mark.time,x:e.offsetX}
    seekTo(mark.time);return
   }
  }
  studio.closeMedia()
  const lane=layout.hit(e.offsetY)
  if(lane===videoLane)studio.primary(t)
  if(lane===motionLane||lane===audioLane){
   studio.pick(blockAt(lane.items,t,studio.selection(),e.altKey),false)
  }
  if(lane===subtitleLane&&!isCaption(e.offsetY,t)){
   studio.pick(blockAt(clipBlocks(tl.tracks,'subtitle').filter(b=>!tl.tracks[b.index].hidden),t,studio.selection(),e.altKey),false)
  }else if(lane===subtitleLane){
   const i=rows.findIndex((r,i)=>r.a<=t&&t<r.b&&(zh(i)||txt(i)))
   if(i>=0)studio.subtitle(i)
   if(i>=0&&span<160){const r=rows[i],edge=e.offsetX-X(r.a)<7?'a':X(r.b)-e.offsetX<7?'b':'move';drag={i,a:r.a,b:r.b,t,edge,x:e.clientX}}
  }
  seekTo(t)
 }
 cv.onpointermove=e=>{
  if(!drag){
   const hit=ruler.hit(e.offsetX,e.offsetY)
   const hint=el('hoverTime')
   hint.hidden=e.offsetX<88||e.offsetY<ruler.height
   if(!hint.hidden){
    hint.style.left=e.offsetX+'px'
    hint.style.top=ruler.height+'px'
    hint.dataset.time=fmt(ms(at(e.offsetX)))
    hint.classList.toggle('nearRight',e.offsetX>cv.clientWidth-106)
   }
   cv.style.cursor=hit?'grab':'crosshair'
   const lane=layout.hit(e.offsetY)
   cv.title=hit?hit.group.map(m=>fmt(ms(m.time))+'  '+m.title).join('\n'):
    lane===motionLane||lane===audioLane?'Alt + 单击切换重叠对象 · 双击展开合成 · Ctrl + 滚轮缩放':'右键字幕片段打开菜单 · 双击对轴 · Ctrl + 滚轮缩放'
   return
  }
  let t=at(e.offsetX)
  if(drag.mark){
   if(Math.abs(e.offsetX-drag.x)>3){drag.mark.time=+limit(drag.time+(e.offsetX-drag.x)*span/(cv.clientWidth-88),0,length()-.001).toFixed(3);dirty=true;seekTo(drag.mark.time)}
   return
  }
  if(drag.seek){
   drag.dest=t
   if(!drag.raf)drag.raf=requestAnimationFrame(()=>{if(drag?.seek){drag.raf=0;seekTo(drag.dest)}})
   return
  }
  if(!drag.changed&&Math.abs(e.clientX-drag.x)<3)return
  drag.changed=true
  const {i,a,b,edge}=drag,lo=rows[i-1]?.b||0,hi=rows[i+1]?.a??length(),delta=limit(t-drag.t,lo-a,hi-b)
  const aa=edge==='a'?limit(t,lo,b-.08):edge==='b'?a:a+delta,bb=edge==='b'?limit(t,a+.08,hi):edge==='a'?b:b+delta
  assign(i,[ms(aa),ms(bb)]);dirty=true;seekTo(t)
 }
 cv.onlostpointercapture=async()=>{
  if(drag?.mark){
   const {mark,time}=drag;drag=null
   if(time===mark.time)return
   try{
    const version=await prepare()
    await req('chapters',{rev:version,chapters:tl.chapters})
   }catch(e){mark.time=time;dirty=true;tick();toast(e.message)}
   return
  }
  if(drag?.seek&&drag.dest!=null)seekTo(drag.dest)
  // Selecting a cue, even near its trim handles, must not write a timing edit.
  if(drag?.changed){
   const {i,a,b}=drag,r=rows[i]
   if(ms(a)!==ms(r.a)||ms(b)!==ms(r.b)){
    data.times??={};data.times[i]=[ms(r.a),ms(r.b)]
    window.studioSave();render();sync(true)
   }
  }
  drag=null
 }
 cv.ondblclick=e=>{let t=at(e.offsetX);if(e.offsetY<rulerHeight)return openMixer('chapters');const lane=layout.hit(e.offsetY)
 if(!lane)return
 if(lane===videoLane)return arrangeMedia('main')
 if(lane===motionLane||lane===audioLane)return layout.show(lane)
 if(!isCaption(e.offsetY,t)){
  const match=clipBlocks(tl.tracks,'subtitle').findLast(c=>!tl.tracks[c.index].hidden&&c.start<=t&&t<c.end)
  if(match)return openMixer('tracks',match.index,false,{position:match.position})
 }
 if(isCaption(e.offsetY,t)){let i=rows.findIndex(r=>r.a<=t&&t<=r.b);if(i>=0)edit(i)}}
 el('bottom').parentElement.insertAdjacentHTML('afterend','<label>水平<input id="posX" type="range" min="0" max="100"><output id="posOut"></output></label>')
 const refreshCaptions=captionInspector()
 window.syncStyleControls=()=>{queueMicrotask(refreshCaptions);const x=(local()?fx(idx):data.base).x??50;el('posX').value=x;el('posOut').textContent=x+'%';el('scope').options[1].textContent='仅第 '+(idx+1)+' 句'}
 el('posX').oninput=()=>update({x:+el('posX').value})
 panel()
 v.addEventListener('pause',()=>{if(!renderBusy){lastPaint=-1;drawFx(v.currentTime)}})
 ui.connect({at,rows,edit,isCaption,style:i=>{v.pause();go(i);el('scope').selectedIndex=1;one('[data-tab=looks]').click();panel()},seek:seekTo,stop:()=>v.pause(),copy:i=>zh(i)+'\n'+txt(i),refresh:()=>{dirty=true;tick()},select:i=>{cut=[rows[i].a,rows[i].b];window.studioSave();dirty=true;seekTo(cut[0])},jump:i=>{scrollFollow(true);seekTo(rows[i].a)}})
 new ResizeObserver(()=>{dirty=true;tick()}).observe(cv)
 async function saveMedia(payload){
  if(mediaPending)throw Error('正在准备上一项修改')
  const version=await prepare()
  mediaPending=true
  document.body.inert=true
  status('正在准备预览…')
  try{
   const saved=await req(payload.tracks?'batch':'sequence',{rev:version,...payload})
   rev=saved.rev
   // The media proxy can change after an AV edit. Rebind the player, not the editor.
   const currentTime=v.currentTime
   try{
    const preview=await req('preview-data')
    if(preview.rev!==rev)throw Error('工程已更新')
    peaks=Uint8Array.from(atob(preview.wave),c=>c.charCodeAt(0))
    YF.extraLayers=preview.layers
    if(payload.tracks){
     YF.tracks=tl.tracks=saved.tracks
     tl.duration=saved.duration
    }else{
     const state=await req('state')
     if(state.rev!==rev)throw Error('工程已更新')
     apply(state);undo=[];redo=[]
    }
    lastPaint=-1;dirty=true
    resumeMedia={currentTime,volume:v.volume,rate:v.playbackRate,whole:span>=length()-.01}
    if(payload.tracks)studio.rebind();else studio.project()
    studio.assets()
    v.src='/media/'+encodeURIComponent(YF.id)+'/video?rev='+rev
    await new Promise((resolve,reject)=>{
     const done=e=>{
      clearTimeout(timer)
      v.removeEventListener('loadedmetadata',done);v.removeEventListener('error',done)
      if(e?.type==='loadedmetadata')resolve();else reject(Error('预览加载失败'))
     }
     const timer=setTimeout(done,15000)
     v.addEventListener('loadedmetadata',done);v.addEventListener('error',done)
    })
    status('已保存')
   }catch{
    sessionStorage.setItem('cf.mix.'+YF.id,String(currentTime))
    location.reload()
   }
  }catch(e){status('未应用修改');throw e}
  finally{mediaPending=false;document.body.inert=false}
 }
 studio=workspace({
  screen:base,video:v,req,notify:toast,seek:seekTo,at,length,tl,layers:()=>layers,
  main:()=>arrangeMedia('main'),openMixer,highlight:layout.select,retiming:layout.dragging,lane:y=>layout.hit(y)?.type,
  repaint:()=>{lastPaint=-1;drawFx(v.currentTime)},
  save:()=>{window.studioSave();tick()},
  batch:tracks=>saveMedia({tracks}).catch(e=>toast(e.message)),
  source:value=>{originalDuration=value},sourceLength:()=>originalDuration||tl.duration||length(),
  sequence:clips=>saveMedia({clips}).catch(e=>toast(e.message)),
  async append(item,offset){
   const catalog=await req('sequence')
   const clips=catalog.clips??[{asset:'@source',start:0,end:catalog.assets[0].duration}]
   clips.push({asset:item.asset,start:offset,end:offset+item.duration})
   await saveMedia({clips})
  }
 })
 v.addEventListener('seeked',tick);v.addEventListener('pause',tick)
 v.addEventListener('loadedmetadata',()=>{
  dirty=true
  if(resumeMedia){
   const {currentTime,volume,rate,whole}=resumeMedia;resumeMedia=null
   tl.duration=length()
   v.volume=volume;v.playbackRate=rate
   span=whole?length():Math.min(span,length());start=limit(start,0,length()-span)
   const total=one('.controls .sub.time');if(total)total.textContent='/ '+fmt(ms(length())).slice(0,8)
   dirty=true;seekTo(currentTime);return
  }
  const t=Number(localStorage.getItem(key+'.pos')??localStorage.getItem('yunframe.'+YF.id+'.1.pos'))
  if(!location.hash&&t>0&&t<length()-.2)seekTo(t)
  if(!code&&!box.dataset.modified)box.value=sample()
  zoomAt(0);tick()
 })
 setInterval(()=>{if(v.currentTime)localStorage.setItem(key+'.pos',v.currentTime)},2000)
 function animate(){if(!v.paused)tick();requestAnimationFrame(animate)}animate()
 status('已保存')
 const outputButton=document.createElement('button');outputButton.className='blue';outputButton.id='videoOut';outputButton.title='导出 MP4  Ctrl+M';outputButton.setAttribute('aria-label','导出 MP4');outputButton.append(icon('upload'),'导出');el('export').after(outputButton)
 desktop()
 mount(document.body,'<dialog id="renderDialog"><h3>视频导出</h3><p id="exportSpan"></p><p><select id="outputPreset"><option value="">跟随工程</option><option value="1920">1080p30</option><option value="3840">4K60</option></select> · H.264 · AAC · 内嵌章节</p><p>包含主轨、Motion 图层和新资料卡。字幕动效为近似效果。</p><p>暂不合成旧版资料卡、翻译弹幕和片尾特效。</p><label><input id="withSubs" type="checkbox" checked> 烧录双语字幕</label><p id="exportStat"></p><progress id="exportProgress" max="100" value="0"></progress><div class="bar"><button id="renderRun">开始导出</button><button id="renderStop" hidden>取消任务</button><button id="dest">打开输出目录</button><button id="doneBtn">关闭</button></div></dialog>')
 let job='',renderBusy=false,stopping=false
 listen(()=>!drag&&!mediaPending&&!studio?.dragging()&&!renderBusy&&!blocked&&!pending&&!writing&&box.dataset.modified!=='1'&&!document.querySelector('dialog[open]'),id=>{if(id!==YF.id)leave('/edit/'+id)})
 const rd=el('renderDialog')
 outputButton.onclick=()=>{v.pause();el('outputPreset').options[0].textContent='跟随工程 '+cfg.width+' × '+cfg.height+' · '+YF.fps.toFixed(2)+' fps';el('exportSpan').textContent='范围　'+fmt(ms(cut[0]??0))+' – '+fmt(ms(cut[1]??length()));rd.showModal()}
 el('doneBtn').onclick=()=>rd.close()
 el('dest').onclick=()=>req('exports',{})
 rd.oncancel=e=>{if(renderBusy)e.preventDefault()}
 el('renderStop').onclick=async()=>{stopping=true;if(job)await req('render',{op:'cancel',id:job})}
 const delay=ms=>new Promise(r=>setTimeout(r,ms))
 el('renderRun').onclick=async()=>{
  if(renderBusy)return
  renderBusy=true;stopping=false;job='';el('doneBtn').disabled=true;el('renderStop').hidden=false;el('renderRun').disabled=true
  const stat=(s,p)=>{el('exportStat').textContent=s;el('exportProgress').value=p}
  const a=cut[0]??0,b=cut[1]??length()
  try{
   await flush();while(writing)await delay(40)
   if(blocked)throw Error('请解决版本冲突后再导出')
   const w=+el('outputPreset').value,settings=w?{width:w,height:w*9/16,fps:{numerator:w===3840?60:30,denominator:1}}:cfg
   const canvas=document.createElement('canvas');canvas.width=settings.width;canvas.height=settings.height
   const context=canvas.getContext('2d');context.scale(canvas.width/1920,canvas.height/1080)
   job=(await req('render',{op:'create',a,b,settings,subs:el('withSubs').checked})).id
   const items=layers.concat(YF.extraLayers.filter(l=>!l.subtitle||el('withSubs').checked))
   if(items.some(l=>l.end>a&&l.start<b&&!l.hidden)){
    const ordered=frameTimes(items,a,b);let i=0
    for(let frame of ordered){
     if(stopping)break
     const t=frame/60;await paintExport(items,a+t,context,canvas,YF.id)
     const png=canvas.toDataURL().split(',')[1]
     await req('render',{id:job,op:'frame',t,png})
     stat('绘制 Motion　'+(++i)+' / '+ordered.length,i/ordered.length*20)
    }
    drawFx(v.currentTime)
   }
   let x=await req('render',{id:job,op:stopping?'cancel':'export'})
   while(x.phase==='编码中'){
    stat('正在编码　'+x.progress+'%',20+x.progress*.8);await delay(420)
    x=await req('render',{op:'status',id:job})
   }
   stat(x.phase,x.progress)
  }catch(e){stat(e.message,0);if(job)req('render',{op:'cancel',id:job})}
  finally{renderBusy=false;lastPaint=-1;el('doneBtn').disabled=false;el('renderStop').hidden=true;el('renderRun').disabled=false;drawFx(v.currentTime)}
 }
 mount(el('apiInfo'),'<button id="quitAll">退出服务</button>')
 el('quitAll').onclick=async()=>{await flush();while(writing)await delay(40);if(!blocked&&confirm('关闭云帧和本机 API 服务？')){await req('/quit',{});window.close();document.body.textContent='服务已退出，可以关闭窗口。'}}

}
