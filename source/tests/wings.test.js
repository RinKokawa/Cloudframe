import test from 'node:test'
import assert from 'node:assert/strict'
import {wingUV,clipForeground,drawWing} from '../src/wings.js'

test('projected text preserves endpoints and magnifies the outside of each wing',()=>{
  for(const depth of [0,.69,3]){
    assert.equal(wingUV(0,depth,false),0)
    assert.equal(wingUV(1,depth,false),1)
    assert.equal(wingUV(0,depth,true),1)
    assert.equal(wingUV(1,depth,true),0)
    for(let i=0;i<100;i++){
      const u=wingUV(i/100,depth,false)
      assert.ok(u<wingUV((i+1)/100,depth,false))
      assert.equal(wingUV(i/100,depth,true),1-u)
    }
  }
  assert.ok(wingUV(.5,.69,false)>.5)
  assert.equal(wingUV(.5,0,false),.5)
})

test('foreground is excluded in stage coordinates, not relative to the text',()=>{
  const points=[]
  const ctx={beginPath(){},rect(){},moveTo(...args){points.push(args)},lineTo(...args){points.push(args)},closePath(){},clip(rule){points.push(rule)}}
  clipForeground(ctx,{x:960,y:540,holdout:[10,15,20,30,40,50],holdoutX:-2,holdoutY:3})
  assert.deepEqual(points,[[8,18],[18,33],[38,53],'evenodd'])
  clipForeground(null,{holdout:[1,2,3]})
  drawWing(null,{}, {text:'test',spread:0})
})
