import {icon,iconButton} from './icons'
import {library} from './library.js'
import {scene} from './scene.js'
import {localPose, poses, toLocal, recordPose} from './render.js'
import {clipBlocks,layerBlock,layerTitle as title,shapeNames as names,shapeIcons,sameBlock,sceneBlocks} from './timeBlocks.js'

const el=id=>document.getElementById(id)

const uid=()=>crypto.randomUUID()
function node(parent,tag,text='',cls=''){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;parent.append(n);return n
}
function button(parent,text,action,cls=''){
  const b=node(parent,'button',text,cls);b.onclick=action;return b
}
function row(parent){return node(parent,'div','','wsRow')}
function heading(parent,text){return node(parent,'h4',text)}
function field(parent,label,value,change,options={}){
  const wrap=node(parent,'label',label,'wsField')
  const f=node(wrap,'input')
  f.type=options.type||'number'
  if(f.type==='number')f.step='any'
  Object.assign(f,options)
  const numeric=f.type==='number'
  f.value=numeric?Number(value.toFixed(4)):value
  f.onchange=()=>{
    if(!f.checkValidity()||numeric&&!Number.isFinite(f.valueAsNumber)){f.value=value;return}
    change(numeric?f.valueAsNumber:f.value)
  }
  return f
}

export function workspace(api){
  const {layers,video,notify,req,seek,tl}=api
  const main=document.querySelector('main'), aside=main.querySelector(':scope > aside')
  const left=node(main,'div','','leftTabs wsRow'), bin=node(main,'div','','wsPane'), tree=node(main,'div','','wsPane')
  bin.id='assetBin';tree.id='hierarchy'
  const inspector=node(main,'div','','wsPane');inspector.id='inspector'
  const leftPanes={assets:bin,hierarchy:tree,subs:aside}
  const rightPanes={properties:inspector,looks:el('looks'),motion:el('motionEdit')}
  let focus=null, properties={}, mode='project', binView
  const captionList=el('list')
  function tab(bar,panes,name,reveal=true){
    if(reveal)main.classList.remove(bar===left?'leftClosed':'rightClosed')
    for(const [key,pane] of Object.entries(panes))pane.hidden=key!==name
    for(const b of bar.querySelectorAll('[data-tab]')){
      const active=b.dataset.tab===name
      b.classList.toggle('picked',active);b.setAttribute('aria-pressed',String(active))
    }
  }
  const showRight=name=>tab(el('rail'),rightPanes,name)
  const inspect=()=>tab(el('rail'),rightPanes,'properties',false)
  const showLeft=name=>{
    tab(left,leftPanes,name)
    if(name==='hierarchy')drawTree()
    if(name==='subs')center()
  }
  for(const [key,label] of [['assets','素材库'],['hierarchy','层级'],['subs','字幕']]){
    const b=button(left,label,()=>showLeft(key));b.dataset.tab=key
  }
  for(const b of el('rail').querySelectorAll('[data-tab]'))b.onclick=()=>showRight(b.dataset.tab)
  const objects=()=>sceneBlocks(layers(),tl.tracks,YF.extraLayers,tl.settings)
  const sceneView=scene({...api,objects,selection:()=>focus,pick:item=>pick(item,false),
    pickCaption:()=>subtitle(active),save:commit,
    syncFields,addShape,editText:()=>{properties.text?.focus();properties.text?.select()}})
  // Selection lives only in the editor. It never changes the document revision
  // or the order of the layers, even when several have the same title.
  function setFocus(item,nextMode){
    if(!sameBlock(focus,item))inspector.scrollTop=0
    focus=item;mode=nextMode
    api.highlight(item)
    if(!tree.hidden)drawTree()
    sceneView.update()
  }
  function refresh(){
    if(focus?.layer){
      const l=focus.layer, list=layers()
      const index=list.findIndex(other=>other===l||l.uid&&other.uid===l.uid)
      if(index<0)setFocus(null,'project')
      else setFocus(layerBlock(list[index],index),'layer')
    }else if(!tree.hidden)drawTree()
    if(mode==='layer')layerInspector()
    else if(mode==='project')projectInspector()
    else if(mode==='subtitle')subtitle(focus.index,false)
    sceneView.update();binView?.usage()
  }
  function commit(){api.save();refresh()}
  function select(l,jump=true){
    sceneView.closeMedia()
    inspect()
    if(!l){
      setFocus(null,'project');projectInspector()
    }else{
      video.pause()
      setFocus(layerBlock(l,layers().indexOf(l)),'layer')
      if(jump&&(video.currentTime<l.start||video.currentTime>=l.end))seek(l.start+Math.min(.05,(l.end-l.start)/2))
      sceneView.editing()
      layerInspector()
    }
    binView?.usage()
  }
  function create(type,style={},time=video.currentTime,duration=4){
    if(layers().length>=300)throw Error('一个工程最多 300 个 Motion 对象')
    const start=Math.min(time,Math.max(0,api.length()-.08))
    const l={uid:uid(),type,manual:true,start,end:Math.min(start+duration,api.length()),
      style:{x:960,y:540,color:'#ffffff',...style},frames:[]}
    if(!(l.end>l.start))throw Error('请先等待工程加载完成')
    layers().push(l);api.save();select(l);return l
  }
  function addShape(type,place={}){
    const defaults=type==='text'?{text:'新文字',size:78}:{color:'#579ff4',width:420,height:220,radius:type==='circle'?100:8}
    try{create(type,{...defaults,...place})}
    catch(e){notify(e.message)}
  }
  function parentOf(l){return l?.parent?layers().find(p=>p.uid===l.parent):null}
  function ancestor(l,possible){
    const seen=new Set()
    while(l&&!seen.has(l)){
      if(l===possible)return true
      seen.add(l);l=parentOf(l)
    }
    return false
  }
  function reparent(l,parent){
    if(ancestor(parent,l)||l.locked)return
    const world=poses(layers(),video.currentTime),p=world.get(l),base=world.get(parent)
    if(base&&!base.scale)return notify('父对象缩放为零，暂时无法挂接')
    const local=toLocal(p,base)
    const changes={x:local.x,y:local.y,rotate:p.rotate-(base?.rotate||0),scale:p.scale/(base?.scale||1)}
    if(l.frames?.some(f=>f.pose))recordPose(l,video.currentTime,changes)
    else Object.assign(l.style??={},changes)
    if(parent)l.parent=parent.uid??=uid()
    else delete l.parent
  }
  function drawTree(){
    tree.replaceChildren()
    const actions=row(tree)
    for(const type of ['text','rect','circle'])button(actions,names[type],()=>addShape(type)).prepend(icon(shapeIcons[type],14))
    heading(tree,`Motion · ${layers().length} 个图层`)
    const seen=new Set(), order=[...layers()].reverse()
    function item(l,depth){
      if(seen.has(l))return
      seen.add(l)
      const line=row(tree);line.classList.add('objectRow');line.classList.toggle('selected',focus?.layer===l)
      line.style.paddingLeft=Math.min(depth*12,60)+'px'
      const b=button(line,title(l),()=>select(l),'objectName');b.title=`${title(l)} · ${l.start.toFixed(2)} – ${l.end.toFixed(2)} s`
      b.prepend(icon(shapeIcons[l.type]||'layers',14))
      b.setAttribute('aria-pressed',String(focus?.layer===l))
      iconButton(button(line,'',()=>{l.hidden=!l.hidden;commit()}),l.hidden?'hidden':'eye',l.hidden?'显示':'隐藏')
      iconButton(button(line,'',()=>{l.locked=!l.locked;commit()}),l.locked?'lock':'unlock',l.locked?'解锁':'锁定')
      if(l.uid)for(const child of order)if(child.parent===l.uid)item(child,depth+1)
    }
    for(const l of order)if(!parentOf(l))item(l,0)
    for(const l of order)if(!seen.has(l))item(l,0)
    for(const type of ['motion','audio','subtitle']){
      const objects=clipBlocks(tl.tracks,type)
      if(!objects.length)continue
      heading(tree,{motion:'合成片段',audio:'音频',subtitle:'字幕片段'}[type])
      for(const obj of objects){
        const b=button(tree,obj.name,()=>selectClip(obj,true),'objectName')
        b.prepend(icon(obj.icon,14))
        b.classList.toggle('picked',sameBlock(focus,obj))
        b.setAttribute('aria-pressed',String(sameBlock(focus,obj)))
      }
    }
    heading(tree,'主视频')
    button(tree,'主视频编排…',api.main)
    tree.querySelector('.objectName[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }
  const folded=new Set()
  function section(parent,name){
    const details=node(parent,'details','','propertySection')
    details.open=!folded.has(name)
    const title=node(details,'summary',name);title.prepend(icon('arrow',13))
    details.ontoggle=()=>{if(details.isConnected){if(details.open)folded.delete(name);else folded.add(name)}}
    return node(details,'div','','propertyBody')
  }
  function begin(title){
    if(inspector.firstElementChild?.textContent!==title)inspector.scrollTop=0
    properties={};inspector.replaceChildren();heading(inspector,title)
  }
  function updateTiming({start,end}=focus){
    properties.range.textContent=fmt(ms(start))+' – '+fmt(ms(end))
    properties.range.title='时长 '+(end-start).toFixed(3)+' s'
    if(properties.start)properties.start.value=+start.toFixed(4)
    if(properties.duration)properties.duration.value=+(end-start).toFixed(4)
    if(mode==='main'||mode==='subtitle')properties.range.dataset.duration=(end-start).toFixed(3)+' s'
  }
  function beginObject(){
    const {name,icon:glyph,kind,layer,locked}=focus
    properties={};inspector.replaceChildren()
    const header=node(inspector,'h4','','objectHeader')
    header.append(icon(glyph))
    if(layer&&!locked){
      const label=node(header,'label','','objectNameEdit')
      node(label,'span','名称')
      const input=node(label,'input')
      input.type='text';input.value=name;input.title=name+' · 编辑名称'
      input.onchange=()=>{layer.name=input.value;commit()}
      input.onkeydown=e=>{
        if(e.key==='Escape'){input.value=name;e.stopPropagation()}
        if(e.key==='Enter'&&!e.isComposing)input.blur()
      }
    }else node(header,'strong',name).title=name
    if(locked)header.append(icon('lock',13))
    node(header,'small',kind)
    properties.range=node(inspector,'div','','objectTiming')
    updateTiming()
  }
  function projectInspector(){
    if(!inspector.firstElementChild?.classList.contains('propertySection'))inspector.scrollTop=0
    properties={};inspector.replaceChildren()
    const cfg=tl.settings
    const project=section(inspector,'工程')
    const title=node(project,'div','','projectTitle')
    title.append(icon('slate',16))
    node(title,'strong',YF.projects.find(p=>p.id===YF.id).name)
    function detail(list,label,value){
      node(list,'dt',label)
      return node(list,'dd',value)
    }
    const info=node(project,'dl','','projectInfo')
    detail(info,'画面尺寸',cfg.width+' × '+cfg.height)
    detail(info,'帧率',+YF.fps.toFixed(3)+' fps')
    detail(info,'时长',fmt(ms(video.duration||tl.duration||api.length()))).className='projectTime'
    button(project,'工程设置',()=>el('mixCfg').click(),'propertyAction').prepend(icon('settings',14))
    const sequence=section(inspector,'主序列')
    const stats=node(sequence,'dl','','projectInfo')
    detail(stats,'主视频片段',data.clips?.length??1)
    detail(stats,'Motion 对象',layers().length+clipBlocks(tl.tracks,'motion').length)
    detail(stats,'音频片段',clipBlocks(tl.tracks,'audio').length)
    detail(stats,'章节',tl.chapters.length)
    button(sequence,'主视频编排',api.main,'propertyAction').prepend(icon('film',14))
    const tools=section(inspector,'添加到画布')
    tools.classList.add('shapeTools')
    for(const type of ['text','rect','circle','line']){
      button(tools,names[type],()=>addShape(type)).prepend(icon(shapeIcons[type],16))
    }
  }
  video.addEventListener('loadedmetadata',()=>{
    const time=inspector.querySelector('.projectTime')
    if(time)time.textContent=fmt(ms(video.duration))
  })
  function syncFields(){
    if(!focus?.layer)return
    const pose=localPose(focus.layer,video.currentTime)
    for(const key of ['x','y','scale','rotate','opacity'])if(properties[key]&&document.activeElement!==properties[key])properties[key].value=+pose[key].toFixed(3)
  }
  function layerInspector(){
    const l=focus.layer, p=localPose(l,video.currentTime),list=layers(),i=list.indexOf(l)
    beginObject()
    const group=node(inspector,'fieldset');group.disabled=!!l.locked
    if(l.locked)button(inspector,'解除锁定',()=>{l.locked=false;commit()})
    function prop(box,label,key,options={},fallback=0){
      properties[key]=field(box,label,p[key]??fallback,value=>{
        if(['x','y','scale','rotate','opacity'].includes(key)&&l.frames?.some(f=>f.pose)){
          if(video.currentTime<l.start||video.currentTime>=l.end)return notify('请将播放头移入对象范围')
          recordPose(l,video.currentTime,{[key]:value})
        }else (l.style??={})[key]=value
        commit()
      },options)
    }
    if(l.type==='scene3d'){
      const scene=section(group,'三维 · 胶囊与瓶身')
      prop(scene,'瓶身文字','label',{type:'text'},'AX–01')
      prop(scene,'胶囊数量','count',{min:1,max:256},80)
      prop(scene,'视场角','fov',{min:20,max:85},37)
      prop(scene,'相机距离','distance',{min:6.5,max:20},8)
      prop(scene,'运动速度','speed',{min:0,max:5},1)
    }
    if(l.type==='text')prop(group,'内容','text',{type:'text'},'')
    const r=row(group)
    properties.start=field(r,'开始 / s',l.start,v=>{l.end=Math.min(86400,l.end+v-l.start);l.start=v;commit()},{min:0,max:Math.min(86399.99,api.length()-.01)})
    properties.duration=field(r,'时长 / s',l.end-l.start,v=>{l.end=l.start+v;commit()},{min:.01,max:86400-l.start})
    const transform=section(group,'变换')
    const pos=row(transform);prop(pos,'X','x');prop(pos,'Y','y')
    const rotate=row(transform);prop(rotate,'缩放','scale',{min:.01,max:100});prop(rotate,'旋转 °','rotate')
    const extent=row(transform)
    if(l.type==='circle')prop(extent,'半径','radius',{min:1},50)
    else if(l.type==='text')prop(extent,'字号','size',{min:1,max:2000})
    else {
      prop(extent,'宽度','width',{min:1})
      if(l.type==='line')prop(extent,'线宽','thickness',{min:1},4)
      else prop(extent,'高度','height',{min:1})
    }
    prop(extent,'不透明度','opacity',{min:0,max:1})
    if(l.type!=='card'){
      if(/^#[\da-f]{3}$/i.test(p.color))p.color='#'+[...p.color.slice(1)].map(c=>c+c).join('')
      prop(transform,'颜色','color',{type:'color'})
      const swatch=properties.color
      const hex=node(swatch.parentElement,'output',swatch.value.toUpperCase())
      swatch.oninput=()=>{hex.value=swatch.value.toUpperCase()}
    }else{
      prop(group,'标题','title',{type:'text'},'')
      if(p.asset?.startsWith('Assets/Videos/'))prop(group,'素材入点 / s','offset',{min:0})
    }
    const order=section(group,'层级与顺序')
    const parent=node(order,'select');parent.title='父对象'
    parent.add(new Option('无父对象',''))
    list.forEach((other,index)=>{if(!ancestor(other,l))parent.add(new Option(title(other),String(index),false,other===parentOf(l)))})
    parent.onchange=()=>{reparent(l,parent.value===''?null:list[+parent.value]);commit()}
    const z=row(order)
    for(const [name,step] of [['上移',1],['下移',-1]])button(z,name,()=>{list.splice(i,1);list.splice(i+step,0,l);commit()}).disabled=!list[i+step]
    button(z,'复制',()=>{
      if(list.length>=300)return notify('图层数已达上限')
      const copy=structuredClone(l);copy.uid=uid();copy.manual=true;copy.name=title(l)+' 副本';(copy.style??={}).x=p.x+30
      list.splice(i+1,0,copy);api.save();select(copy)
    })
    button(z,'删除',()=>{
      const children=list.filter(c=>parentOf(c)===l)
      if(children.some(c=>c.locked))return notify('请先解锁子对象')
      children.forEach(c=>reparent(c,null));list.splice(i,1);api.save();select(null)
    })
    if(!l.manual)node(group,'p','由脚本生成。再次运行脚本将重新生成此对象。','wsHint')
    const animation=section(group,'动画')
    button(animation,'在播放头记录变换',()=>{
      const at=video.currentTime-l.start
      if(at<0||video.currentTime>=l.end)return notify('请将播放头移入对象范围')
      recordPose(l,video.currentTime)
      commit()
    }).prepend(icon('animation'))
    for(const [index,f] of (l.frames||[]).entries()){
      const fr=row(animation)
      button(fr,`${(f.at+f.sec).toFixed(2)} s`,()=>seek(l.start+f.at+f.sec)).prepend(icon('animation'))
      button(fr,'移除',()=>{
        const next=l.frames[index+1]
        if(f.pose&&next?.pose){next.sec+=next.at-f.at;next.at=f.at}
        l.frames.splice(index,1);commit()
      })
    }
  }
  function pick(item,jump=true){
    if(!item)return select(null)
    if(item.layer)select(item.layer,jump)
    else if(item.clip)selectClip(item,jump)
  }
  function selectClip(item,jump=false){
    sceneView.closeMedia();video.pause();inspect()
    const visual=item.visual??(item.lane!=='audio'&&objects().find(block=>sameBlock(item,block))?.visual)
    setFocus({...item,visual},'clip')
    if(jump&&(video.currentTime<item.start||video.currentTime>=item.end))seek(item.start)
    if(visual)sceneView.editing()
    const track=tl.tracks[item.index],clip=structuredClone(item.clip)
    beginObject()
    const g=node(inspector,'fieldset');g.disabled=!!track.locked
    const input=(p,key,label,obj=clip,fallback=0,options={min:0})=>field(p,label,obj[key]??fallback,v=>obj[key]=v,options)
    const time=row(g)
    properties.start=input(time,'start','开始 / s')
    properties.duration=input(time,'duration','时长 / s',clip,1,{min:.01})
    if(['audio','video'].includes(track.type)){
      const a=row(g);input(a,'offset','素材入点');input(a,'volume','音量',clip,1,{min:0,max:4})
      const mute=node(node(g,'label','静音'),'input');mute.type='checkbox';mute.checked=!!clip.muted;mute.oninput=()=>clip.muted=mute.checked
    }
    if(track.type==='video'){
      const pos=row(g);input(pos,'x','X',clip,960,{});input(pos,'y','Y',clip,540,{})
      const size=row(g);input(size,'width','宽度',clip,1920,{min:1});input(size,'height','高度',clip,1080,{min:1})
    }else if(track.type!=='audio'){
      input(g,'text','内容',clip,'',{type:'text'})
      const style=clip.style??={},pos=row(g);input(pos,'x','X',style,960,{});input(pos,'y','Y',style,540,{})
    }
    const actions=row(g)
    function apply(remove){
      const tracks=structuredClone(tl.tracks)
      tracks[item.index].clips.splice(item.position,1,...remove?[]:[clip])
      api.batch(tracks)
    }
    button(actions,'应用修改',()=>apply(false),'blue');button(actions,'删除片段',()=>apply(true))
    button(inspector,track.locked?'已锁定 · 管理分组':'更多设置',()=>api.openMixer('tracks',item.index,false,{position:item.position}))
  }
  function primary(time,splitNow=false){
    const clips=structuredClone(data.clips??[{asset:'@source',start:0,end:api.sourceLength()}])
    let cursor=0
    const index=clips.findIndex(c=>{
      cursor+=c.end-c.start
      return time<cursor
    })
    if(index<0)return splitNow?notify('请将播放头移入主视频片段'):select(null)
    const clip=clips[index]
    const offset=clip.end-(cursor-time)
    function split(){
      if(offset-clip.start<.08||clip.end-offset<.08)return notify('分割后每段需至少 0.08 秒')
      clips.splice(index,1,{...clip,end:offset},{...clip,start:offset})
      api.sequence(clips)
    }
    if(splitNow)return split()
    sceneView.closeMedia();inspect()
    setFocus({lane:'video',index,icon:'film',kind:'主视频 · '+(index+1),
      name:clip.asset==='@source'?'原片':clip.asset.split('/').pop(),
      start:cursor-(clip.end-clip.start),end:cursor},'main')
    beginObject()
    const trim=row(inspector)
    field(trim,'素材入点 / s',clip.start,v=>clip.start=v,{min:0})
    field(trim,'素材出点 / s',clip.end,v=>clip.end=v,{min:.08})
    const actions=row(inspector)
    button(actions,'应用裁剪',()=>api.sequence(clips),'blue')
    button(actions,'在此分割',split).prepend(icon('cut',14))
    button(actions,'移除片段',()=>{clips.splice(index,1);api.sequence(clips)}).disabled=clips.length===1
    button(inspector,'完整编排…',api.main)
    node(inspector,'p','调整主视频不会移动 Motion、字幕和声音对象。','wsHint')
  }
  function subtitle(i,reveal=true){
    if(!rows[i])return
    if(reveal){sceneView.closeMedia();inspect()}
    setFocus({lane:'subtitle',index:i,icon:'cc',kind:'字幕',name:'第 '+(i+1)+' 句',start:rows[i].a,end:rows[i].b},'subtitle')
    beginObject()
    for(const [label,key,value] of [['译文','zh',zh(i)],['原文','edits',txt(i)]]){
      const input=node(node(inspector,'label',label),'textarea');input.value=value||'';input.rows=3
      input.onchange=()=>{(data[key]??={})[i]=input.value;render();sync(true);api.save()}
    }
    const actions=row(inspector);button(actions,'对轴与编辑',()=>edit(i));button(actions,'单句样式',()=>{go(i);el('scope').selectedIndex=1;showRight('looks');panel()})
  }
  captionList.addEventListener('click',e=>{const cue=e.target.closest('.cue');if(cue)subtitle(+cue.dataset.index)})
  function preview(item,url,type,count,insert,transfer,folder,setFolder){
    setFocus(null,'asset');showRight('properties');sceneView.media(item,url,type)
    begin('素材　/　'+type);node(inspector,'strong',item.name)
    node(inspector,'p',(item.scope==='user'?'用户素材':'项目素材 · 使用 '+count+' 次')+(item.duration?` · ${item.duration.toFixed(2)} s`:''))
    field(inspector,'本机素材文件夹',folder,setFolder,{type:'text',placeholder:'输入名称归类，留空取消'})
    if(item.duration&&item.asset!=='@source'){
      const trim=row(inspector)
      const mark=field(trim,'入点 / s',item.inPoint??0,v=>item.inPoint=v,{min:0,max:item.duration})
      const end=field(trim,'出点 / s',item.outPoint??item.duration,v=>item.outPoint=v,{min:0,max:item.duration})
      const controls=row(inspector)
      for(const [name,input] of [['取当前入点',mark],['取当前出点',end]])button(controls,name,()=>{
        const player=sceneView.viewport.querySelector('.mediaPreview :is(video,audio)')
        if(player){input.value=player.currentTime.toFixed(3);input.onchange()}
      })
    }
    const actions=row(inspector)
    button(actions,item.asset==='@source'?'主视频编排':type==='音频'?'插入音频':'插入 Motion',insert,'blue')
    if(item.asset!=='@source')button(actions,item.scope==='user'?'复制到项目':'存入用户库',transfer)
    if(type==='视频'&&item.asset!=='@source')node(inspector,'p','Motion 素材默认静音。拖到视频轴可追加到主视频。','wsHint')
  }
  async function insert(item,time=video.currentTime,point,target){
    const offset=item.inPoint||0
    if(item.duration){
      item.duration=(item.outPoint??item.duration)-offset
      if(item.duration<.08)throw Error('素材出点需晚于入点至少 0.08 秒')
    }
    sceneView.closeMedia();video.pause()
    if(target==='video')return api.append(item,offset)
    if(item.type==='音频'){
      const tracks=structuredClone(tl.tracks)
      let group=tracks.find(t=>t.type==='audio'&&!t.locked&&!t.hidden&&!t.muted)
      if(!group){group={id:uid(),type:'audio',name:'音频',clips:[]};tracks.push(group)}
      group.clips.push({id:uid(),asset:item.asset,start:time,offset,duration:item.duration||3,volume:1})
      return api.batch(tracks)
    }
    if(item.asset==='@source')return api.main()
    create('card',{asset:item.asset,offset,width:800,height:450,fit:'contain',...point},time,item.duration||5)
    showLeft('hierarchy')
  }
  function count(asset){
    return layers().filter(l=>l.style?.asset===asset).length+tl.tracks.reduce((n,t)=>n+t.clips.filter(c=>c.asset===asset||c.style?.asset===asset).length,0)+(data.clips??[{asset:'@source'}]).filter(c=>c.asset===asset).length
  }
  binView=library(bin,{...api,...sceneView,preview,insert,count})
  showLeft('assets');showRight('properties');projectInspector()
  for(const [side,pane] of [['left',left],['right',el('rail')]]){
    const grip=node(main,'div','','panelGrip '+side)
    const property='--'+side+'Width', key='cf.panel.'+side
    const apply=width=>main.style.setProperty(property,'min('+width+'px,28vw)')
    if(Number(localStorage.getItem(key)))apply(Number(localStorage.getItem(key)))
    grip.onpointerdown=e=>{
      const from=pane.offsetWidth
      grip.setPointerCapture(e.pointerId)
      grip.onpointermove=ev=>apply(Math.min(520,Math.max(232,from+(ev.clientX-e.clientX)*(side==='left'?1:-1))))
      grip.onlostpointercapture=()=>{grip.onpointermove=null;localStorage.setItem(key,pane.offsetWidth)}
    }
    grip.ondblclick=()=>{localStorage.removeItem(key);main.style.removeProperty(property)}
  }
  function update(){
    sceneView.update()
    if(focus?.layer?.frames?.length)syncFields()
    if(mode==='subtitle'){
      const r=rows[focus.index]
      if(r&&(r.a!==focus.start||r.b!==focus.end)){
        focus.start=r.a;focus.end=r.b
        api.highlight(focus);updateTiming()
      }
    }
  }
  return {refresh,subtitle,primary,dragging:()=>sceneView.dragging()||api.retiming(),update,selection:()=>focus,
    pick,previewTime(item){if(focus&&properties.range)updateTiming(item)},
    rebind(){
      if(focus?.clip){
        const item=clipBlocks(tl.tracks,focus.lane).find(block=>sameBlock(block,focus))
        if(item)return selectClip(item)
      }
      select(null)
    },
    project(){select(null)},closeMedia:sceneView.closeMedia,assets:binView.refresh}
}
