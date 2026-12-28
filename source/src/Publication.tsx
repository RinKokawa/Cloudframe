import {useRef,useState,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {Icon} from './icons'

type Draft={rev:number,description:string,pinned:string}
export function Publication({project,name}:{project:string,name:string}){
 const dialog=useRef<HTMLDialogElement>(null)
 const current=useRef<Draft>({rev:0,description:'',pinned:''})
 const [draft,setDraft]=useState(current.current)
 const [message,setMessage]=useState('')
 const [ready,setReady]=useState(false)
 const [copied,setCopied]=useState('')
 const dirty=useRef(false),saving=useRef<Promise<boolean>|null>(null),timer=useRef(0)
 const endpoint='/api/v1/projects/'+encodeURIComponent(project)+'/publication'
 async function request(data?:Draft){
  const res=await fetch(endpoint,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  const result=await res.json()
  if(!res.ok)throw Error(result.error||'保存失败')
  return result as Draft
 }
 function save():Promise<boolean>{
  clearTimeout(timer.current)
  if(saving.current)return saving.current
  if(!dirty.current)return Promise.resolve(true)
  saving.current=(async()=>{
   try{
    while(dirty.current){
     const sent=current.current
     const result=await request(sent)
     dirty.current=sent!==current.current
     current.current={...current.current,rev:result.rev}
    }
    setMessage('已保存到本机')
    return true
   }catch(err){setMessage(String(err));return false}
   finally{saving.current=null}
  })()
  return saving.current
 }
 useEffect(()=>{
  const protect=(e:BeforeUnloadEvent)=>{if(dirty.current){void save();e.preventDefault();e.returnValue=''}}
  window.addEventListener('beforeunload',protect)
  return ()=>window.removeEventListener('beforeunload',protect)
 },[])
 async function open(){
  if(dirty.current&&!confirm('重新载入会丢弃未保存的文案，继续吗？'))return
  if(saving.current)return
  if(!dialog.current!.open)dialog.current!.showModal()
  setReady(false);setMessage('正在读取…');setCopied('')
  try{current.current=await request();dirty.current=false;setDraft(current.current);setReady(true);setMessage('本机草稿')}
  catch(err){setMessage(String(err))}
 }
 async function close(){if(await save())dialog.current?.close()}
 function change(key:'description'|'pinned',value:string){
  current.current={...current.current,[key]:value}
  setDraft(current.current);dirty.current=true;setCopied('');setMessage('保存中…')
  clearTimeout(timer.current);timer.current=window.setTimeout(save,350)
 }
 async function copy(key:'description'|'pinned'){
  try{await navigator.clipboard.writeText(current.current[key]);setCopied(key);setTimeout(()=>setCopied(''),1400)}
  catch{(document.getElementById('pub-'+key) as HTMLTextAreaElement).select();setMessage('已选中文本，请按 Ctrl+C')}
 }
 return <>
 <button id="pubOpen" aria-label="发布文案" title="发布文案" onClick={open}><Icon name="notes"/></button>
 {createPortal(<dialog id="publication" ref={dialog} onCancel={e=>{e.preventDefault();void close()}} onKeyDown={e=>{e.stopPropagation();if(e.ctrlKey&&e.key==='s'){e.preventDefault();void save()}}}>
 <div className="pubRow"><strong>发布文案</strong><span>{name}</span></div>
 {(['description','pinned'] as const).map(key=><section key={key}>
 <div className="pubRow"><label htmlFor={'pub-'+key}>{key==='description'?'视频简介':'置顶评论'}</label>
 <small>{Array.from(draft[key]).length} 字</small>
 <button disabled={!ready||!draft[key]} onClick={()=>copy(key)}>{copied===key?'已复制':'复制'+(key==='description'?'简介':'评论')}</button></div>
 <textarea id={'pub-'+key} disabled={!ready} placeholder={key==='description'?'填写视频介绍、原片链接、参考资料…':'写下想置顶的补充说明或互动问题…'} value={draft[key]} onChange={e=>change(key,e.target.value)}/>
 </section>)}
 <div className="pubRow"><span role="status">{message}</span><button onClick={open}>重新载入</button>
 <button id="pubDone" onClick={close}>完成</button></div>
 </dialog>,document.body)}
 </>
}
