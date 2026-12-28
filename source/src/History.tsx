import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Icon} from './icons'

type Entry={id:number,time:number,label:string,kind:string,actor:string}
type Log={head:number,rev:number,entries:Entry[]}
type Change={label:string,before:unknown,after:unknown}
const actors:Record<string,string>={agent:'Agent',user:'我',external:'外部文件',system:'系统'}
const when=(v:Entry)=>new Date(v.time).toLocaleString('zh-CN',{hour12:false})
const print=(v:unknown)=>v==null?'—':typeof v==='string'?v:JSON.stringify(v,null,2)

export function History({project,prepare}:{project:string,prepare:()=>Promise<number>}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [log,setLog]=useState<Log>()
 const [selected,select]=useState<Entry>()
 const [to,setTo]=useState(0)
 const [changes,setChanges]=useState<Change[]>([])
 const [name,setName]=useState('')
 const [busy,lock]=useState(false)
 const [message,report]=useState('')
 const [filter,setFilter]=useState(false)
 async function request(path:string,data?:object){
  const r=await fetch('/api/v1/projects/'+project+'/history'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  const result=await r.json()
  if(!r.ok)throw Error(result.error||'历史记录读取失败')
  return result
 }
 async function run(task:()=>Promise<void>){
  if(busy)return
  lock(true);report('')
  try{await task()}catch(e){report(e instanceof Error?e.message:String(e))}finally{lock(false)}
 }
 async function compare(entry:Entry,end:number,current:Log){
  const diff=await request('/diff',{id:entry.id,to:end})
  if(diff.head!==current.head)throw Error('历史已有更新，请刷新')
  select(entry);setTo(end);setChanges(diff.changes)
 }
 async function load(id?:number){
  select(undefined);setChanges([]);setLog(undefined)
  const rev=await prepare()
  const current:Log=await request('')
  if(rev!==current.rev)throw Error('请关闭历史窗口，等待工作台同步后再打开')
  setLog(current);setFilter(false)
  await compare(current.entries.find(e=>e.id===id)||current.entries[1]||current.entries[0],current.head,current)
 }
 useEffect(()=>{
  const id=Number(new URLSearchParams(location.search).get('history'))
  if(id>0){
   window.history.replaceState(null,'',location.pathname)
   dialog.current?.showModal()
   void run(()=>load(id))
  }
 },[])
 async function snapshot(){
  await request('/snapshot',{name:name.trim(),rev:log!.rev,head:log!.head})
  setName('');await load();report('快照已保存')
 }
 async function restore(){
  if(!confirm('恢复到「'+selected!.label+'」？字幕、特效、资料卡和发布文案将一起恢复。当前记录将保留。'))return
  await request('/restore',{id:selected!.id,head:log!.head,rev:log!.rev})
  dialog.current!.close()
 }
 return <>
 <button id="openHistory" aria-label="工程历史" title="工程历史" onClick={()=>{dialog.current!.showModal();void run(load)}}><Icon name="history"/></button>
 {createPortal(<dialog ref={dialog} id="historyPanel" onKeyDown={e=>e.stopPropagation()} onCancel={e=>{if(busy)e.preventDefault()}}>
  <div className="histBar"><strong>工程历史</strong><span role="status">{busy?'正在处理…':message}</span>
   <button disabled={busy} onClick={()=>run(load)}>刷新</button>
   <button disabled={busy} onClick={()=>dialog.current!.close()}>关闭</button>
  </div>
  <form className="histBar" onSubmit={e=>{e.preventDefault();void run(snapshot)}}>
   <input value={name} maxLength={80} placeholder="快照名称，例如「人工校对完成」" aria-label="快照名称" onChange={e=>setName(e.target.value)}/>
   <button className="blue" disabled={busy||!log||!name.trim()}>创建快照</button>
  </form>
  <div className="histBody">
   <div className="histList">
    <label><input type="checkbox" checked={filter} onChange={e=>setFilter(e.target.checked)}/> 仅看命名快照</label>
    {log?.entries.filter(e=>!filter||e.kind==='snapshot').map(e=>
     <button key={e.id} disabled={busy} aria-pressed={e.id===selected?.id} onClick={()=>run(()=>compare(e,to||log.head,log))}>
      <small>#{e.id} · {e.id===log.head?'当前 · ':''}{actors[e.actor]} · {when(e)}</small>
      {e.kind==='snapshot'&&<Icon name="star" size={14}/>} {e.label}
     </button>)}
    {filter&&!log?.entries.some(e=>e.kind==='snapshot')&&<p>还没有命名快照</p>}
   </div>
   {selected&&log&&<div className="histDetails">
    <div className="histCompare"><strong title={selected.label}>{selected.label}</strong>
     <label>对比到 <select disabled={busy} value={to} onChange={e=>run(()=>compare(selected,Number(e.target.value),log))}>
      {log.entries.map(e=><option key={e.id} value={e.id}>#{e.id} · {e.id===log.head?'当前工程':when(e)+' · '+e.label}</option>)}
     </select></label>
    </div>
    <div className="histCols"><span>所选记录 · #{selected.id}</span><span>对比记录 · #{to}</span></div>
    <div className="histDiff" role="region" aria-label="工程差异" tabIndex={0} key={selected.id+'-'+to}>
     {!changes.length&&<p>两条记录的工程内容一致</p>}
     {changes.map(c=><section key={c.label}><b>{c.label}</b>
      <div className="histCols"><pre>{print(c.before)}</pre><pre>{print(c.after)}</pre></div>
     </section>)}
    </div>
    <div className="histBar"><span>{changes.length} 处差异</span>
     <button disabled={busy||selected.id===log.head} onClick={()=>run(restore)}>恢复所选记录</button>
    </div>
   </div>}
  </div>
 </dialog>,document.body)}
 </>
}
