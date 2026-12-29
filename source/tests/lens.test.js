import test from 'node:test'
import assert from 'node:assert/strict'
import { optics, softwarePass } from '../src/lens.js'
import { paint, paintExport } from '../src/render.js'

test('lens values stay bounded and allow a neutral setting',()=>{
  assert.deepEqual(optics({distortion:0,chroma:0,edgeBlur:0,vignette:0}),[0,0,0,0,0,960,540])
  assert.deepEqual(optics({distortion:9,chroma:-1,edgeBlur:NaN,vignette:3,motionY:99,lensX:-2,lensY:2000}),[.45,0,1.35,1,48,0,1080])
})

test('software lens preserves neutral rows, bends margins and leaves the optical axis fixed',()=>{
  const width=41,height=21,data=new Uint8ClampedArray(width*height*4)
  for(let i=0;i<data.length;i+=4){data[i]=i/4%width;data[i+3]=255}
  const src={canvas:{width,height},getImageData:()=>({data})}
  let result
  const out={...src,drawImage(){},clearRect(){},createImageData:()=>({data:new Uint8ClampedArray(data.length)}),putImageData:image=>{result=image.data}}
  const neutral=optics({distortion:0,chroma:0,edgeBlur:0,vignette:0})
  softwarePass(src,out,neutral);assert.deepEqual(result,data)
  softwarePass(src,out,[.3,...neutral.slice(1)])
  assert.equal(result[(10*width+20)*4],20)
  assert.ok(result[(10*width+36)*4]>36)
  assert.equal(result[3],0)
})

test('invert ink uses the same two compositing operations in preview and export',async()=>{
  const events=[]
  const ctx={clearRect(){},save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},roundRect(){},fill(){events.push([this.globalCompositeOperation,this.fillStyle])}}
  const layers=[{type:'rect',style:{highlight:'invert',color:'#33ffa1'},start:0,end:3}]
  paint(layers,1,ctx,{})
  await paintExport(layers,1,ctx,{})
  const pair=[['difference','#fff'],['multiply','#33ffa1']]
  assert.deepEqual(events,[...pair,...pair])
})
