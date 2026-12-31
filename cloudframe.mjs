import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const base='http://127.0.0.1:'+(process.env.CLOUDFRAME_PORT||18762)+'/api/v1'
const token=(await readFile(join(process.env.LOCALAPPDATA,'Cloudframe','agent.token'),'utf8')).trim()
async function api(path,payload){
 const r=await fetch(base+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},method:payload===undefined?'GET':'POST',body:payload===undefined?undefined:JSON.stringify(payload)})
 if(!r.ok)throw Error(r.status+' '+await r.text())
 return r.json()
}
export const capabilities=()=>api('/capabilities')
export const createProject=options=>api('/projects',options)
export const openProject=path=>api('/projects/open',{path})
export const getJob=id=>api('/jobs/'+encodeURIComponent(id))
export const cancelJob=id=>api('/jobs/'+encodeURIComponent(id)+'/cancel',{})
export async function waitForJob(id,{timeout=7200000,interval=1000}={}){
 const deadline=Date.now()+timeout
 while(Date.now()<deadline){
  const task=await getJob(id)
  if(['completed','failed','cancelled'].includes(task.status))return task
  await new Promise(done=>setTimeout(done,interval))
 }
 throw Error('等待超时，任务可能仍在运行 '+id)
}
export const projects=()=>api('/projects')
export async function project(id){
 const call=(path,data)=>api('/projects/'+encodeURIComponent(id)+'/'+path,data)
 const {rev,cues}=await call('cues')
 const cue=n=>{const [start,end,original,zh]=cues[n-1];return {start,end,original,zh}}
 const scene=async (fn,time=0)=>{
  const layers=[]
  const build=type=>(props={},...steps)=>{
   const {start=time,duration=3,...style}=props,frames=[]
   function play(step,offset){
    if(Array.isArray(step))return step.reduce((o,s)=>play(s,o),offset)
    if(step.parallel)return Math.max(offset,...step.parallel.map(s=>play(s,offset)))
    if(step.to)frames.push({at:offset,sec:step.sec,to:step.to,ease:step.ease})
    return offset+step.sec
   }
   layers.push({type,start,end:start+Math.max(duration,play(steps,0)),style,frames})
  }
  const article=({paragraphs,text,...props},...steps)=>build('text')({width:1440,size:36,color:'#e7e6e3',background:'#000',...props,text:text??paragraphs?.join('\n')??'',article:true},...steps)
  fn({article,scene3D:(props,...steps)=>build('scene3d')({width:1920,height:1080,color:'#00b8bc',...props},...steps),card:build('card'),text:build('text'),rect:build('rect'),circle:build('circle'),line:build('line'),cue,time,wait:sec=>({sec}),to:(sec,to,ease='smooth')=>({sec,to,ease}),parallel:(...parallel)=>({parallel})})
  const source=fn.toString(),code=source.slice(source.indexOf('{',source.indexOf('=>'))+1,source.lastIndexOf('}'))
  const kept=(await call('motion')).layers.filter(l=>l.manual)
  return call('motion',{rev,code,layers:[...layers,...kept]})
 }
 return {rev,cues,cue,scene,
  getTimeline:()=>call('timeline'),batch:changes=>call('batch',{...changes,rev}),
  getTracks:()=>call('tracks'),setTracks:tracks=>call('tracks',{rev,tracks}),
  getSettings:()=>call('settings'),setSettings:settings=>call('settings',{rev,settings}),
  getChapters:()=>call('chapters'),setChapters:chapters=>call('chapters',{rev,chapters}),getSequence:()=>call('sequence'),setSequence:clips=>call('sequence',{rev,clips}),
  activate:()=>call('activate',{}),importAsset:path=>call('assets',{path}),
  exportVideo:(options={})=>call('export',{rev,...options}),
  history:()=>call('history'),
  snapshot:(name,head)=>call('history/snapshot',{rev,head,name}),
  diff:(id,to)=>call('history/diff',{id,to}),
  restoreHistory:(id,head)=>call('history/restore',{id,head,rev}),
  publication:()=>call('publication'),savePublication:draft=>call('publication',draft),change:changes=>call('cues',{rev,changes}),motion:()=>call('motion'),seek:time=>call('transport',{time,action:'seek'}),play:()=>call('transport',{action:'play'}),pause:()=>call('transport',{action:'pause'}),status:()=>call('status')}
}
