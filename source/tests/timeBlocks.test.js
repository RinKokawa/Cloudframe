import test from 'node:test'
import assert from 'node:assert/strict'
import {blockAt,clipBlocks,layerBlock,packBlocks,retime,sameBlock,sceneBlocks,visibleRange} from '../src/timeBlocks.js'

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

test('selection follows an ID across undo, rename and reordering, never a repeated name', () => {
  const layer = Object.freeze({uid:'a',type:'text',name:'Logo',start:1,end:4})
  const a = layerBlock(layer,0)
  const b = layerBlock({...layer,uid:'b'},1)
  const restored = layerBlock({...layer,name:'New'},1)
  assert.ok(sameBlock(a,restored))
  assert.ok(!sameBlock(a,b))
  const clip = {id:'a',text:'Logo',start:1,duration:3}
  const tracks = [{id:'t',type:'motion',clips:[clip]}]
  const [c] = clipBlocks(tracks,'motion')
  assert.ok(!sameBlock(c,a))
  assert.ok(sameBlock(c,clipBlocks(structuredClone(tracks),'motion')[0]))
  assert.ok(!sameBlock(c,clipBlocks([{...tracks[0],id:'other',clips:[{...clip}]}],'motion')[0]))
  assert.ok(!sameBlock({lane:'subtitle',index:0},{lane:'video',index:0}))
  assert.ok(!sameBlock(null,null))
})

test('overlap picking preserves the current item, cycles without reordering and excludes the out point', () => {
  const layers = ['a','b','c'].map(uid=>({uid,start:1,end:4,type:'rect'}))
  const items = Object.freeze(layers.map(layerBlock))
  const [a,b,c] = items
  assert.equal(blockAt(items,1),c)
  assert.equal(blockAt(items,2,b),b)
  assert.equal(blockAt(items,2,b,true),a)
  assert.equal(blockAt(items,2,a,true),c)
  assert.equal(blockAt(items,4,c,true),undefined)
  assert.equal(blockAt([...items,{start:1,end:3,locked:true}],2),c)
  assert.deepEqual(items.map(item=>item.layer.uid),['a','b','c'])
})

test('canvas picks source clips in render order without consuming hidden or audio poses', () => {
  const layers = [{uid:'l',start:1,end:2,type:'circle'}]
  const tracks = ['subtitle','audio','motion','video','motion'].map((type,i)=>({
    id:'t'+i,type,hidden:i===2,clips:[{id:'c'+i,start:1,duration:1}]
  }))
  const extras = [{type:'text',subtitle:true},{type:'rect'}]
  const before = structuredClone({layers,tracks,extras})
  const items = sceneBlocks(layers,tracks,extras,{width:1080,height:1080})
  assert.deepEqual(items.map(i=>i.clip?.id??i.layer.uid),['c3','l','c0','c4'])
  assert.equal(items[0].visual.style.height,1920)
  assert.equal(items[2].visual,extras[0])
  assert.equal(items[3].visual,extras[1])
  assert.ok(sameBlock(items[3],clipBlocks(tracks,'motion').at(-1)))
  assert.deepEqual({layers,tracks,extras},before)
})

test('a zoomed selection is clipped at the label column and viewport, never pinned offscreen', () => {
  assert.deepEqual(visibleRange(-10,95,88,960),{x:88,width:7,clippedStart:true,clippedEnd:false})
  assert.deepEqual(visibleRange(920,1100,88,960),{x:920,width:40,clippedStart:false,clippedEnd:true})
  assert.deepEqual(visibleRange(0,1200,88,960),{x:88,width:872,clippedStart:true,clippedEnd:true})
  assert.equal(visibleRange(-1,88,88,960),null)
  assert.equal(visibleRange(960,1150,88,960),null)
  assert.equal(visibleRange(200,200,88,960),null)
})
