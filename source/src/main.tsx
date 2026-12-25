import {listen} from './render'
import {Dashboard} from './Dashboard'
import {History} from './History'
import {Publication} from './Publication'
import {useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Dock} from './Dock'
import {icon} from './icons'
import {startStudio} from './engine'
import {gpu} from './timeline'
type Editor={isCaption:(y:number,t:number)=>boolean,rows:{a:number,b:number}[],at:(x:number)=>number,style:(i:number)=>void,edit:(i:number)=>void,select:(i:number)=>void,jump:(i:number)=>void,stop:()=>void,refresh:()=>void,copy:(i:number)=>string}
function Menu({editor:e}:{editor:Editor}){
 const [m,set]=useState<{x:number,y:number,i:number}|null>(null)
 useEffect(()=>{
  const close=()=>set(null)
  const click=(ev:MouseEvent)=>{
   const node=ev.target as HTMLElement
   if(!node.closest('#commands'))close()
   if(ev.type==='pointerdown')return
   const cue=node.closest<HTMLElement>('.cue')
   let i=Number(cue?.dataset.index)
   if(node.id==='tracks'&&ev.offsetX>=88&&e.isCaption(ev.offsetY,e.at(ev.offsetX))){
    const t=e.at(ev.offsetX)
    i=e.rows.findIndex(r=>r.a<=t&&t<r.b)
   }
   if(!e.rows[i])return
   ev.preventDefault();ev.stopPropagation();e.stop()
   if(ev.type==='dblclick')e.edit(i)
   else set({x:Math.max(4,Math.min(ev.clientX,innerWidth-222)),y:Math.max(4,Math.min(ev.clientY,innerHeight-255)),i})
  }
  const key=(ev:KeyboardEvent)=>{if(ev.key==='Escape')close()}
  for(const event of ['pointerdown','contextmenu','dblclick'])document.addEventListener(event,click as EventListener,true)
  window.addEventListener('keydown',key); window.addEventListener('blur',close);window.addEventListener('resize',close)
  return ()=>{for(const event of ['pointerdown','contextmenu','dblclick'])document.removeEventListener(event,click as EventListener,true)
   window.removeEventListener('keydown',key);window.removeEventListener('blur',close);window.removeEventListener('resize',close)}
 },[e])
 if(!m)return null
 const {x,y,i}=m
 const actions:[string,()=>void][]=[['对轴与编辑',()=>e.edit(i)],['单句样式',()=>e.style(i)],['跳到句首',()=>e.jump(i)],['设为入点和出点',()=>e.select(i)],['复制双语字幕',()=>navigator.clipboard.writeText(e.copy(i))]]
 return <div id="commands" role="menu" style={{left:x,top:y}}><small>字幕 #{i+1}　·　{(e.rows[i].b-e.rows[i].a).toFixed(2)} 秒</small>{actions.map(([title,fn],n)=><button key={title} role="menuitem" autoFocus={!n} onClick={()=>{set(null);fn()}}>{title}{!n&&<small>双击</small>}</button>)}</div>
}
function root(){const el=document.createElement('div');el.style.display='contents';document.body.append(el);return createRoot(el)}
const dashboard=document.getElementById('dashboard')
if(dashboard){
 createRoot(dashboard).render(<Dashboard/>)
 listen(()=>!document.querySelector('dialog[open], input:focus, textarea:focus, #import:disabled'),(id:string)=>location.assign('/edit/'+id))
}
else Object.assign(window,{studioIcon:icon,startStudio:()=>startStudio({...gpu,mount(project:string,name:string,prepare:()=>Promise<number>){const link=document.createElement("span");link.style.display="contents";document.getElementById("hub")!.before(link);createRoot(link).render(<><History project={project} prepare={prepare}/><Publication project={project} name={name}/></>);flushSync(()=>root().render(<Dock/>))},connect(e:Editor){
 root().render(<Menu editor={e}/>);gpu.init(e.refresh).catch(()=>{})
 document.getElementById('tracks')!.title='右键字幕片段打开菜单 · 双击对轴 · Ctrl + 滚轮缩放'
}})})
