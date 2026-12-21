const shader=`
struct V { @builtin(position) pos:vec4f, @location(0) color:vec4f }
@vertex fn vs(@builtin(vertex_index) i:u32,@location(0) r:vec4f,@location(1) c:vec4f)->V{
 let p=array<vec2f,6>(vec2f(0,0),vec2f(1,0),vec2f(0,1),vec2f(0,1),vec2f(1,0),vec2f(1,1));
 return V(vec4f((r.xy+p[i]*r.zw)*vec2f(2,-2)+vec2f(-1,1),0,1),c);
}
@fragment fn fs(v:V)->@location(0) vec4f{return v.color;}`
let active=false,device:GPUDevice,pipe:GPURenderPipeline,buffer:GPUBuffer,canvas:HTMLCanvasElement,ctx:GPUCanvasContext
let count=0,values=new Float32Array(8*16384)
const colors=new Map<string,number[]>()
export const gpu={
 async init(refresh:()=>void){
 const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
 if(!adapter)return
 device=await adapter.requestDevice()
 canvas=document.querySelector('#gpu')!
 ctx=canvas.getContext('webgpu')!
 const format=navigator.gpu.getPreferredCanvasFormat()
 ctx.configure({device,format,alphaMode:'opaque'})
 const module=device.createShaderModule({code:shader})
 pipe=await device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vs',buffers:[{arrayStride:32,stepMode:'instance',attributes:[{format:'float32x4',offset:0,shaderLocation:0},{format:'float32x4',offset:16,shaderLocation:1}]}]},fragment:{module,entryPoint:'fs',targets:[{format,blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'zero'}}}]}})
 const badge=document.querySelector('#device')!
 device.lost.then(()=>{active=false;canvas.hidden=true;badge.textContent='Canvas 2D';refresh()})
 active=true;badge.textContent='WebGPU';refresh()
 },
 batch(gc:CanvasRenderingContext2D,w:number,h:number){
 count=0
 if(active&&(canvas.width!==gc.canvas.width||canvas.height!==gc.canvas.height)){canvas.width=gc.canvas.width;canvas.height=gc.canvas.height}
 return (x:number,y:number,b:number,height:number,c:string)=>{
 if(!active){gc.fillStyle=c;gc.fillRect(x,y,b,height);return}
 if(count+8>values.length){const old=values;values=new Float32Array(count*2);values.set(old)}
 if(!colors.has(c))colors.set(c,[1,3,5,7].map(i=>i<c.length?parseInt(c.substring(i,i+2),16)/255:1))
 values[count++]=x/w;values[count++]=y/h;values[count++]=b/w;values[count++]=height/h;values.set(colors.get(c)!,count);count+=4
 }},
 submit(){
 if(!active||!count)return
 if(!buffer||buffer.size<values.byteLength){buffer?.destroy();buffer=device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})}
 device.queue.writeBuffer(buffer,0,values.buffer,0,count*4)
 const cmd=device.createCommandEncoder()
 const pass=cmd.beginRenderPass({colorAttachments:[{view:ctx.getCurrentTexture().createView(),loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}]})
 pass.setPipeline(pipe);pass.setVertexBuffer(0,buffer);pass.draw(6,count/8);pass.end();device.queue.submit([cmd.finish()])
 }
}