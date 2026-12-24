import test from 'node:test'
import assert from 'node:assert/strict'
import {clipBlocks, packBlocks, retime} from '../src/timeBlocks.js'

test('height depends on simultaneous objects, not total object count', () => {
  const objects = [[0,5],[5,10],[10,15],[3,8],[12,15]].map(([start,end])=>Object.freeze({start,end}))
  const order = [...objects]
  assert.equal(packBlocks(objects).depth,2)
  assert.equal(packBlocks([...objects,{start:2,end:13}]).depth,3)
  assert.deepEqual(objects,order)
  assert.equal(packBlocks(Array.from({length:1000},(_,i)=>({start:i,end:i+1}))).depth,1)
  assert.equal(packBlocks([]).depth,0)
})

test('no two overlapping objects share space, including equal start times', () => {
  const items = Array.from({length:250},(_,i)=>({start:i%47,end:i%47+1+i%4}))
  const {blocks,depth} = packBlocks(items)
  const ends = []
  for (const {item,level} of blocks) {
    assert.ok((ends[level]??0)<=item.start)
    ends[level] = item.end
  }
  assert.equal(depth,Math.max(...items.map(({start})=>items.filter(i=>i.start<=start&&i.end>start).length)))
})

test('supplementary video is a Motion object; original indices and locks survive', () => {
  const tracks = ['motion','audio','video','subtitle'].map(type=>({type,locked:true,clips:[{start:1,duration:3}]}))
  const visual = clipBlocks(tracks,'motion')
  assert.deepEqual(visual.map(x=>x.index),[0,2])
  assert.equal(visual[1].locked,true)
  assert.equal(clipBlocks(tracks,'video').length,0)
  assert.equal(clipBlocks(tracks,'audio')[0].clip,tracks[1].clips[0])
})

test('moving preserves duration; trimming media respects source in-point', () => {
  const clip = {start:3,end:7,offset:1}
  assert.deepEqual(retime(clip,'move',-8,10),{start:0,end:4})
  assert.deepEqual(retime(clip,'move',8,10),{start:6,end:10})
  assert.deepEqual(retime(clip,'left',-5,10),{start:2,end:7,offset:0})
  assert.deepEqual(retime(clip,'left',2,10),{start:5,end:7,offset:3})
  assert.ok(retime(clip,'right',-20,10).end>3)
})
