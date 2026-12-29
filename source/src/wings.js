// Perspective titles. Rasterize glyphs once, then remap columns into the two vanishing planes.
const cache = new WeakMap()
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

export function wingUV(s, depth, left) {
  const u = s * (1 + depth) / (1 + depth * s)
  return left ? 1 - u : u
}

function glyphs(layer, p) {
  const text = String(p.text ?? '').slice(0, 256)
  const key = JSON.stringify([text, p.weight, p.color, p.boldness])
  const prev = cache.get(layer)
  if (prev?.key === key) return prev.canvas
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const font = `${p.weight || 900} 210px "Arial Black", "Noto Sans JP Black", "Microsoft YaHei UI", sans-serif`
  ctx.font = font
  const m = ctx.measureText(text)
  const pad = 2 + clamp(p.boldness ?? 6, 0, 24)
  const w = Math.max(1, m.actualBoundingBoxRight + m.actualBoundingBoxLeft + 2*pad)
  canvas.width = clamp(Math.ceil(w), 1024, 3072)
  canvas.height = Math.max(1, Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 2*pad))
  ctx.font = font
  ctx.scale(canvas.width/w, 1)
  ctx.lineJoin = 'round'
  ctx.lineWidth = (pad-2)*2
  ctx.fillStyle = ctx.strokeStyle = p.color
  const x = pad + m.actualBoundingBoxLeft, y = pad + m.actualBoundingBoxAscent
  if (pad > 2) ctx.strokeText(text,x,y)
  ctx.fillText(text,x,y)
  cache.set(layer,{key,canvas})
  return canvas
}

// The foreground polygon is in stage coordinates, independent of the title's transform.
export function clipForeground(ctx,p) {
  const points = p.holdout
  if (!Array.isArray(points) || points.length < 6 || points.length % 2 || !points.every(Number.isFinite)) return
  ctx.beginPath()
  ctx.rect(0,0,1920,1080)
  const x = p.holdoutX || 0, y = p.holdoutY || 0
  ctx.moveTo(points[0]+x,points[1]+y)
  for(let i=2;i<points.length;i+=2) ctx.lineTo(points[i]+x,points[i+1]+y)
  ctx.closePath()
  ctx.clip('evenodd')
}

let plane
export function drawWing(ctx,layer,p) {
  const left = p.wing === 'left'
  const spread = clamp(p.spread ?? 1,0,1)
  if (!spread || !p.text) return
  const src = glyphs(layer,p)
  const w = clamp(Math.round(p.width),1,3840), h = clamp(p.height,1,1080)
  const rise = clamp(p.rise ?? 0,-1080,1080)
  const depth = clamp(p.depth ?? .75,0,3)
  const near = clamp(p.near ?? .54,.1,1)
  const rows = Math.ceil(h+2*Math.abs(rise)+4)
  if(!plane) plane = document.createElement('canvas').getContext('2d')
  if(plane.canvas.width!==w || plane.canvas.height!==rows){
    plane.canvas.width = w
    plane.canvas.height = rows
  }
  plane.clearRect(0,0,w,rows)
  const n = Math.round(w*spread)
  // Uncover from the outside edge of the word. Do not squash the word into a narrow box.
  for(let i=0;i<n;i++){
    const t=i/w, s=1-(n-i)/w
    const a=wingUV(s,depth,left)*src.width, b=wingUV(s+1/w,depth,left)*src.width
    const height=h*(near+(1-near)*t)
    plane.drawImage(src, Math.min(a,b),0,Math.abs(b-a),src.height,
      left?w-i-1:i,rows/2-rise*t-height/2,1,height)
  }
  if (p.scanlines>0) {
    plane.save()
    plane.globalCompositeOperation='source-atop'
    plane.fillStyle=`rgba(0,30,42,${clamp(p.scanlines,0,1)})`
    for(let y=0;y<rows;y+=5) plane.fillRect(0,y,w,1.4)
    plane.restore()
  }
  const gap = p.gap || 0
  ctx.drawImage(plane.canvas,left?-w-gap:gap,-rows/2)
}
