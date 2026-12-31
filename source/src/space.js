import {
  AmbientLight, CanvasTexture, CylinderGeometry, DirectionalLight, Fog,
  Group, InstancedMesh, LatheGeometry, Mesh, MeshStandardMaterial, Object3D,
  PerspectiveCamera, Scene, SRGBColorSpace, Vector2, WebGLRenderer,
} from 'three'

const TAU = Math.PI*2
const cap = (x,lo,hi) => Math.min(hi,Math.max(lo,x))
const MAX = 256

// Keep the origin at the join. The cap sits slightly proud of the body.
export function shellProfile(radius, top) {
  const points = [[0,.002],[radius*.94,.002],[radius,.012],[radius,.25]]
  for(let j=1;j<=10;j++) {
    const a=j*Math.PI/20
    points.push([radius*Math.cos(a),.25+radius*Math.sin(a)])
  }
  if (!top) points.reverse()
  return points.map(([r,y])=>new Vector2(r,top?y:-y))
}

export function particles(seed,count) {
  let state=seed>>>0
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
  return Array.from({length:count},(_,i)=>({
    x:random()*2-1, y:random(), z:i%9===0?2.6+random()*2.1:random()*6-5.5,
    phase:random()*TAU, speed:.08+random()*.1, roll:random()*2.4-1.2, size:.58+random()*.63,
  }))
}

// No integration or wall clock: jumping directly to any frame gives the same transforms.
export function locateCapsule(o,t,camera,aspect,fov) {
  const a=o.phase+t*.64
  const half=(camera-o.z)*Math.tan(fov*Math.PI/360)
  const y=(((o.y+t*o.speed)%1+1)%1*2-1)*1.48
  let x=o.x*.99+.1*Math.sin(a)
  if (o.z>0 && Math.abs(x)<.33) x=(o.x<0?-1:1)*(.34+.18*Math.abs(Math.sin(a)))
  return [x*half*aspect,y*half,o.z+.32*Math.sin(a),a*1.73,t*o.roll+o.phase,a*.61+o.phase]
}

const material=(color,roughness=.28,metalness=.05)=>new MeshStandardMaterial({color,roughness,metalness})
function mesh(parent,geo,mat,y=0) {
  const obj=new Mesh(geo,mat);obj.position.y=y;parent.add(obj);return obj
}
function labelTexture(label) {
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=768
  const c=canvas.getContext('2d')
  c.fillStyle='#f3f4e9';c.fillRect(0,0,2048,768)
  c.fillStyle='#005e60';c.fillRect(0,620,2048,148);c.fillRect(0,42,2048,14)
  c.textAlign='center';c.textBaseline='middle'
  c.font='bold 42px Consolas';c.fillText('CF   /   OBJECT SERIES',1024,151)
  c.fillStyle='#102539';c.font='900 176px Arial, sans-serif';c.fillText(label,1024,340,580)
  c.font='bold 53px Microsoft YaHei UI';c.fillText('概 念 样 品',1024,518)
  c.fillStyle='#cfffea';c.font='bold 39px Consolas';c.fillText('MOTION LAB     +     07',1024,690)
  for(let x=1490;x<1790;x+=10){c.fillStyle='#202a33';c.fillRect(x,210,x%3+3,230)}
  const map=new CanvasTexture(canvas);map.colorSpace=SRGBColorSpace;map.anisotropy=4
  return map
}
function bottle(scene,label) {
  const group=new Group();scene.add(group)
  const body=material('#edf6f2',.22),lid=material('#064f55',.26,.32)
  const profile=[[0,-1.5],[.78,-1.5],[.85,-1.48],[.913,-1.41],[.93,-1.3],[.93,.88],[.91,.99],[.85,1.09],[.7,1.2],[.66,1.22],[.66,1.4],[0,1.4]]
  mesh(group,new LatheGeometry(profile.map(v=>new Vector2(...v)),96),body)
  const print=material('white',.52,0);print.map=labelTexture(label)
  mesh(group,new CylinderGeometry(.935,.935,1.96,112,1,true,Math.PI),print,-.21)
  mesh(group,new CylinderGeometry(.76,.76,.44,96),lid,1.5)
  mesh(group,new CylinderGeometry(.74,.74,.06,96),lid,1.74)
  mesh(group,new CylinderGeometry(.735,.735,.055,96),material('#18bfaa'),1.24)
  const ribs=new InstancedMesh(new CylinderGeometry(.012,.012,.37,6),lid,96)
  const pose=new Object3D()
  for(let i=0;i<96;i++){
    const a=i*TAU/96;pose.position.set(.76*Math.sin(a),1.51,.76*Math.cos(a));pose.updateMatrix();ribs.setMatrixAt(i,pose.matrix)
  }
  group.add(ribs)
  return group
}
function createScene(seed,count,label) {
  const scene=new Scene(),camera=new PerspectiveCamera(37,16/9,.1,60)
  const hero=bottle(scene,label)
  const halves=[true,false].map(top=>{
    const shape=new LatheGeometry(shellProfile(top ? .169 : .157,top),24)
    const inst=new InstancedMesh(shape,material('white',.2),count)
    inst.frustumCulled=false;scene.add(inst);return inst
  })
  const light=(color,power,x,y,z)=>{
    const obj=new DirectionalLight(color,power);obj.position.set(x,y,z);scene.add(obj);return obj
  }
  scene.add(new AmbientLight('#bdd7ed',.9))
  const key=light('#fff6df',2.15,-4,5,5)
  light('#91deff',1.15,5,1,3);light('#4fffe0',3.2,2,4,-5)
  const pose=new Object3D(),cloud=particles(seed,count)
  scene.fog=new Fog('#0c2133',11,18)
  return {
    scene,camera,
    update(p,t,aspect){
      camera.aspect=aspect;camera.fov=cap(p.fov??37,20,85);camera.position.z=cap(p.distance??8,6.5,20);camera.updateProjectionMatrix()
      key.position.x=-4+1.4*Math.sin(.86*t)
      hero.visible=p.bottle!==false
      hero.position.set(0,.125*Math.sin(1.45*t),0)
      hero.rotation.set(.16*Math.cos(t), (p.yaw??0)*Math.PI/180+.26*Math.sin(t),.18*Math.sin(.78*t)-.08)
      hero.scale.setScalar(cap(p.heroScale??1,.05,3))
      halves[0].material.color.set(p.color||'#00b8bc');halves[1].material.color.set(p.shell||'#fff9e7')
      for(let i=0;i<count;i++){
        const [x,y,z,rx,ry,rz]=locateCapsule(cloud[i],t,camera.position.z,aspect,camera.fov)
        pose.position.set(x,y,z);pose.rotation.set(rx,ry,rz);pose.scale.setScalar(cloud[i].size);pose.updateMatrix()
        for(const half of halves) half.setMatrixAt(i,pose.matrix)
      }
      for(const half of halves) half.instanceMatrix.needsUpdate=true
    },
    dispose(){
      const items=new Set()
      scene.traverse(o=>{if(o.isInstancedMesh)items.add(o);if(o.isMesh){items.add(o.geometry);items.add(o.material);if(o.material.map)items.add(o.material.map)}})
      for(const item of items)item.dispose()
    },
  }
}

let renderer
const pool=new Map()
export function drawSpace(ctx,p,time,exporting) {
  if(!renderer){
    const canvas=document.createElement('canvas')
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true})
    if(gl) renderer=new WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
    else {
      if(exporting)throw Error('三维动效需要 WebGL2')
      ctx.fillStyle='#fff';ctx.font='40px sans-serif';ctx.textAlign='center';ctx.fillText('三维动效需要 WebGL2',0,0);return
    }
  }
  if(renderer.getContext().isContextLost()){
    if(exporting)throw Error('WebGL2 上下文丢失')
    return
  }
  const count=cap(Math.round(p.count??80),1,MAX),seed=(p.seed??7)>>>0,label=String(p.label??'AX–01').slice(0,20)
  const key=JSON.stringify([seed,count,label])
  if(!pool.has(key)){
    if(pool.size>=3){const first=pool.keys().next().value;pool.get(first).dispose();pool.delete(first)}
    pool.set(key,createScene(seed,count,label))
  }
  const world=pool.get(key)
  const w=cap(Math.round(p.width*ctx.canvas.width/1920),1,4096),h=cap(Math.round(p.height*ctx.canvas.height/1080),1,4096)
  if(renderer.domElement.width!==w||renderer.domElement.height!==h)renderer.setSize(w,h,false)
  world.update(p,time*(p.speed??1),p.width/p.height)
  renderer.render(world.scene,world.camera)
  ctx.drawImage(renderer.domElement,-p.width/2,-p.height/2,p.width,p.height)
}
