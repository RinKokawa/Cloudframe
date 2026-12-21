import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const base='http://127.0.0.1:'+(process.env.YUNFRAME_PORT||18762)+'/api/v1'
const token=(await readFile(join(process.env.LOCALAPPDATA,'YunframeStudio2','agent.token'),'utf8')).trim()
async function api(path,payload){
 const r=await fetch(base+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},method:payload===undefined?'GET':'POST',body:payload===undefined?undefined:JSON.stringify(payload)})
 if(!r.ok)throw Error(r.status+' '+await r.text())
 return r.json()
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
  fn({text:build('text'),rect:build('rect'),circle:build('circle'),line:build('line'),cue,time,wait:sec=>({sec}),to:(sec,to,ease='smooth')=>({sec,to,ease}),parallel:(...parallel)=>({parallel})})
  const source=fn.toString(),code=source.slice(source.indexOf('{',source.indexOf('=>'))+1,source.lastIndexOf('}'))
  return call('motion',{rev,code,layers})
 }
 return {rev,cues,cue,scene,
  history:()=>call('history'),
  snapshot:(name,head)=>call('history/snapshot',{rev,head,name}),
  diff:(id,to)=>call('history/diff',{id,to}),
  restoreHistory:(id,head)=>call('history/restore',{id,head,rev}),
  publication:()=>call('publication'),savePublication:draft=>call('publication',draft),change:changes=>call('cues',{rev,changes}),motion:()=>call('motion'),seek:time=>call('transport',{time,action:'seek'}),play:()=>call('transport',{action:'play'}),pause:()=>call('transport',{action:'pause'}),status:()=>call('status')}
}
