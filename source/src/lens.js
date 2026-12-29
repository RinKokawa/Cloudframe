// Coordinates and optical offsets use the 1920 x 1080 Motion stage, not device pixels.
const bounded = (value, fallback, lo, hi) => Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : fallback
export function optics(p) {
  return [bounded(p.distortion,.13,-.24,.45), bounded(p.chroma,1.3,0,8),
    bounded(p.edgeBlur,1.35,0,8), bounded(p.vignette,.13,0,1),
    bounded(p.motionY,0,-48,48), bounded(p.lensX,960,0,1920), bounded(p.lensY,540,0,1080)]
}

// A full-screen triangle. Sample premultiplied pixels so ink, text and transparency bend together.
const vertex = `#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  uv=vec2(p.x,1.-p.y);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
uniform sampler2D page;
uniform vec4 lens;
uniform vec3 camera;
in vec2 uv;
out vec4 color;
const vec2 px=vec2(1./1920.,1./1080.);
vec4 readPage(vec2 p){
  if(any(lessThan(p,vec2(0))) || any(greaterThanEqual(p,vec2(1)))) return vec4(0);
  return texture(page,p);
}
vec4 tap(vec2 p,vec2 shift){
  vec4 c=readPage(p);
  if(lens.y>0.){
    vec4 r=readPage(p-shift), b=readPage(p+shift);
    c=vec4(r.r,c.g,b.b,max(c.a,max(r.a,b.a)));
  }
  return c;
}
void main(){
  vec2 v=2.*(uv-camera.yz*px);
  float r=dot(v*v,vec2(1.,.42));
  float edge=min(1.,.86*r);
  vec2 q=uv+.5*v*lens.x*vec2(.5*r-.09*v.y,v.x*v.x+.19*v.y*v.y+.08);
  vec2 shift=v*px*lens.y*vec2(1.,.55);
  vec4 c=tap(q,shift);
  if(lens.z>0.){
    vec2 d=px*lens.z;
    vec4 soft=(tap(q+d,shift)+tap(q-d,shift)+tap(q+vec2(d.x,-d.y),shift)+tap(q+vec2(d.x,-d.y),shift))*.25;
    c=mix(c,soft,.8*edge);
  }
  if(abs(camera.x)>.01){
    vec2 d=vec2(0.,px.y*camera.x/6.);
    for(int i=1;i<=3;i++) c+=tap(q+d*float(i),shift)+tap(q-d*float(i),shift);
    c/=7.;
  }
  color=vec4(c.rgb*(1.-lens.w*edge),c.a);
}`
function shaderPass(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true})
  if (!gl) return null
  const program=gl.createProgram()
  for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader=gl.createShader(type)
    gl.shaderSource(shader,source);gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader);gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const lens=gl.getUniformLocation(program,'lens'), camera=gl.getUniformLocation(program,'camera')
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  return (src,[k,c,b,v,m,x,y])=>{
    if(gl.isContextLost()) return null
    if(canvas.width!==src.width || canvas.height!==src.height){canvas.width=src.width;canvas.height=src.height}
    gl.viewport(0,0,src.width,src.height)
    gl.uniform4f(lens,k,c,b,v);gl.uniform3f(camera,m,x,y)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src)
    gl.drawArrays(gl.TRIANGLES,0,3)
    return canvas
  }
}

// Software fallback for WebViews without WebGL2. Use a filtered copy for peripheral softness.
export function softwarePass(src,out,[k,c,b,v,m,cx,cy]) {
  const {width:w,height:h}=src.canvas
  const dst=out.createImageData(w,h), raw=src.getImageData(0,0,w,h).data
  out.clearRect(0,0,w,h)
  out.filter=`blur(${(b+Math.abs(m)/4)*w/1920}px)`
  out.drawImage(src.canvas,0,0);out.filter='none'
  const soft=out.getImageData(0,0,w,h).data
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=2*((x+.5)/w-cx/1920), t=2*((y+.5)/h-cy/1080)
    const r=u*u+.42*t*t,edge=Math.min(1,.86*r)
    const sx=x+.5+w*.5*u*k*(.5*r-.09*t), sy=y+.5+h*.5*t*k*(u*u+.19*t*t+.08)
    const i=4*(y*w+x), blur=Math.max(.8*edge,Math.min(1,Math.abs(m)/12))
    for(let j=0;j<3;j++){
      const dx=Math.floor(sx+(j-1)*c*u*w/1920),dy=Math.floor(sy+(j-1)*c*t*.55*h/1080)
      if(dx<0||dx>=w||dy<0||dy>=h) continue
      const o=4*(dy*w+dx), a=raw[o+3]*(1-blur), f=soft[o+3]*blur
      dst.data[i+3]=Math.max(dst.data[i+3],a+f)
      dst.data[i+j]=(raw[o+j]*a+soft[o+j]*f)*(1-v*edge)/255
    }
    const alpha=dst.data[i+3]
    if(alpha && alpha!==255) for(let j=0;j<3;j++) dst.data[i+j]*=255/alpha
  }
  out.putImageData(dst,0,0)
  return out.canvas
}
let pass, source, fallback
export function compositeLens(ctx,pose,draw){
  const {width,height}=ctx.canvas
  if(!source){
    source=document.createElement('canvas').getContext('2d')
    const gpu=document.createElement('canvas')
    gpu.addEventListener('webglcontextlost',e=>e.preventDefault())
    gpu.addEventListener('webglcontextrestored',()=>{pass=shaderPass(gpu)})
    try{pass=shaderPass(gpu)}catch(error){console.warn('Lens shader',error)}
  }
  if(source.canvas.width!==width||source.canvas.height!==height){source.canvas.width=width;source.canvas.height=height}
  source.resetTransform();source.clearRect(0,0,width,height);source.setTransform(ctx.getTransform())
  draw(source)
  const params=optics(pose)
  let result=pass?.(source.canvas,params)
  if(!result){
    fallback??=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    if(fallback.canvas.width!==width||fallback.canvas.height!==height){fallback.canvas.width=width;fallback.canvas.height=height}
    result=softwarePass(source,fallback,params)
  }
  ctx.save();ctx.resetTransform();ctx.drawImage(result,0,0);ctx.restore()
}
