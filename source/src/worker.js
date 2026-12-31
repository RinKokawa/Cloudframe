'use strict';
self.onmessage=({data:{code,time,cues}})=>{
 const layers=[]
 const cue=i=>{const c=cues[i-1];if(!c)throw Error('字幕序号超出范围');return c}
 const build=type=>(props={},...steps)=>{
  let {start=time,duration=3,...style}=props
  if(type==='card'&&(!/^Assets\/(Videos|Images)\/[^/]+$/.test(style.asset)||!(style.width>0&&style.height>0)))throw Error('资料卡需要工程内素材 asset、宽度 width 和高度 height')
  let frames=[],cursor=0
  function play(step,offset){
   if(Array.isArray(step)){let p=offset;for(const s of step)p=play(s,p);return p}
   if(step.parallel)return Math.max(offset,...step.parallel.map(s=>play(s,offset)))
   if(!Number.isFinite(step.sec)||step.sec<0)throw Error('时长无效')
   if(step.to)frames.push({at:offset,sec:step.sec,to:step.to,ease:step.ease})
   return offset+step.sec
  }
  cursor=play(steps,0)
  if(!Number.isFinite(start)||start<0||duration<=0||!Number.isFinite(duration))throw Error('图层时间无效')
  layers.push({type,start,end:start+Math.max(cursor,duration),style,frames})
 }
 const article=({paragraphs,text,...props},...steps)=>build('text')({width:1440,size:36,color:'#e7e6e3',background:'#000',...props,text:text??paragraphs?.join('\n')??'',article:true},...steps)
 const api={article,scene3D:(props,...steps)=>build('scene3d')({width:1920,height:1080,color:'#00b8bc',...props},...steps),card:build('card'),text:build('text'),rect:build('rect'),circle:build('circle'),line:build('line'),cue,time,wait:sec=>({sec}),to:(sec,to,ease='smooth')=>({sec,to,ease}),parallel:(...parallel)=>({parallel})}
 try{new Function(...Object.keys(api),'"use strict";\n'+code)(...Object.values(api));postMessage({layers})}
 catch(e){postMessage({error:e.message})}
}
