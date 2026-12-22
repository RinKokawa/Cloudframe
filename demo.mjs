import {project,projects} from './cloudframe.mjs'
const list=await projects()
console.table(list)
if(!process.argv[2])process.exit(0)
const p=await project(process.argv[2])
console.log('第一条字幕',p.cue(1))
if(process.argv[3]!=='--apply')process.exit(0)
const previous=await p.motion()
if(previous.layers.length||previous.code)throw Error('已有 Motion 场景，为避免覆盖已停止。')
await p.scene(({text,rect,cue,parallel,to,wait})=>{
 const start=cue(1).start
 const common={start,duration:3,x:960,y:180,opacity:0,scale:.7}
 const intro=parallel(to(.45,{opacity:1},'out'),to(.65,{scale:1},'back'))
 const outro=to(.5,{y:112,opacity:0},'in')
 rect({...common,width:690,height:132,radius:18,color:'#12355b'},intro,wait(1.8),outro)
 text({...common,text:'云帧  /  Motion Studio',size:52,color:'#b0f4ff'},intro,wait(1.8),outro)
})
await p.seek(p.cue(1).start)
