import test from 'node:test'
import assert from 'node:assert/strict'
import {particles, locateCapsule, shellProfile} from '../src/space.js'
import {frameTimes} from '../src/render.js'

test('3D poses are seekable, seeded, and independent per instance',()=>{
  const a=particles(47,96)
  assert.deepEqual(a,particles(47,96))
  const poses=t=>a.map(o=>locateCapsule(o,t,8,16/9,37))
  const before=poses(1.42)
  assert.notDeepEqual(poses(4.25),before)
  assert.equal(new Set(before.map(JSON.stringify.bind(JSON))).size,96)
  assert.deepEqual(poses(1.42),before)
  assert.ok(before.flat().every(Number.isFinite))
})

test('shell profiles have staggered lips and opposite rounded ends',()=>{
  const top=shellProfile(.169,true),bottom=shellProfile(.157,false)
  assert.ok(top.at(-1).y>.4 && bottom[0].y<-.4)
  assert.ok(top[2].x>bottom.at(-3).x)
  assert.ok(top.every(p=>p.y>0) && bottom.every(p=>p.y<0))
})

test('procedural layers export every tick even without animation keyframes',()=>{
  const layer={type:'scene3d',style:{width:1920,height:1080},start:1,end:3,frames:[]}
  assert.equal(frameTimes([layer],1,3).length,120)
  assert.equal(frameTimes([layer],1.5,2).length,30)
  assert.deepEqual(frameTimes([{...layer,hidden:true}],1,3),[0])
})
