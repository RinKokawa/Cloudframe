import test from 'node:test'
import assert from 'node:assert/strict'
import {localPose, poses, recordPose, toLocal, paint, paintExport} from '../src/render.js'

const layer=(uid,style,parent)=>({uid,type:'rect',start:0,end:8,style,parent})
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,`${actual} != ${expected}`)

test('child transforms inherit scale, rotation and visibility regardless of stacking order',()=>{
  const a=layer('a',{x:100,y:200,rotate:90,scale:2,opacity:.5})
  const b=layer('b',{x:30,y:10,scale:.5,rotate:-30,opacity:.5},'a')
  const c=layer('c',{x:50,y:40},'b')
  const world=poses([c,b,a],1)
  near(world.get(b).x,80);near(world.get(b).y,260)
  near(world.get(b).scale,1);near(world.get(b).rotate,60);near(world.get(b).opacity,.25)
  const p=toLocal(world.get(c),world.get(b))
  near(p.x,50);near(p.y,40)
  a.hidden=true
  assert.equal(poses([b,c,a],1).get(c).hidden,true)
})

test('relative transform keys support insertion and replacement without dropping script frames',()=>{
  const l=layer('a',{x:0})
  l.start=2
  const scripted={at:0,sec:2,to:{width:200}}
  l.frames=[scripted]
  recordPose(l,2,{x:10});recordPose(l,6,{x:50});recordPose(l,4,{x:40})
  near(localPose(l,2).x,10);near(localPose(l,3).x,25);near(localPose(l,5).x,45)
  recordPose(l,4,{x:30})
  near(localPose(l,5).x,40)
  assert.equal(l.frames.length,4);assert.equal(l.frames[0],scripted)
})

test('preview and export apply identical poses, skip hidden children and retain order',async()=>{
  const a=layer('a',{x:10,y:20}), b=layer('b',{x:1,y:2},'a')
  const draws=[]
  const ctx={translate:(x,y)=>draws.push([x,y]),save(){},rotate(){},scale(){},restore(){},clearRect(){},beginPath(){},roundRect(){},fill(){}}
  paint([b,a],1,ctx,{})
  assert.deepEqual(draws,[[11,22],[10,20]])
  draws.length=0
  await paintExport([b,a],1,ctx,{})
  assert.deepEqual(draws,[[11,22],[10,20]])
  a.hidden=true;draws.length=0
  await paintExport([b,a],1,ctx,{})
  assert.deepEqual(draws,[])
})
