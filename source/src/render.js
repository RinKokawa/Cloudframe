import {compositeLens} from './lens.js'
import {clipForeground, drawWing} from './wings.js'
import {paintArticle} from './article.js'
import {drawSpace} from './space.js'
const limit = (x, a, b) => Math.max(a, Math.min(b, x))
const ease = (x, m) =>
  m === 'linear'
    ? x
    : m === 'in'
      ? x ** 3
      : m === 'out'
        ? 1 - (1 - x) ** 3
        : m === 'back'
          ? 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2
          : x * x * (3 - 2 * x)
const resources = new WeakMap()
function resource(layer, project) {
  let entry = resources.get(layer)
  if (entry) return entry
  const file = layer.style.asset,
    video = file.startsWith('Assets/Videos/')
  const node = video ? document.createElement('video') : new Image()
  if (video) {
    node.muted = true
    node.preload = 'auto'
    node.playsInline = true
  }
  const ready = new Promise((resolve) => {
    node[video ? 'onloadeddata' : 'onload'] = () => resolve(true)
    node.onerror = () => resolve(false)
  })
  node.src = '/media/' + encodeURIComponent(project) + '/asset?file=' + encodeURIComponent(file)
  entry = { node, ready, video }
  resources.set(layer, entry)
  return entry
}
function videoTime(layer, t, node) {
  return Math.max(0, Math.min(node.duration - 0.001, t - layer.start + (layer.style.offset || 0)))
}
export async function paintExport(layers, t, ctx, canvas, project) {
  const world = poses(layers, t)
  await Promise.all(
    layers
      .filter((l) => l.type === 'card' && !world.get(l).hidden && t >= l.start && t < l.end)
      .map(async (layer) => {
        const { node, ready, video } = resource(layer, project)
        if (!(await ready)) throw Error('无法读取资料卡素材 ' + layer.style.asset)
        if (!video) return
        node.pause()
        const target = videoTime(layer, t, node)
        if (Math.abs(target - node.currentTime) < 0.001 && !node.seeking) return
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            node.onseeked = null
            reject(Error('视频资料卡定位超时'))
          }, 8000)
          node.onseeked = () => {
            clearTimeout(timer)
            node.onseeked = null
            resolve()
          }
          node.currentTime = target
        })
      }),
  )
  ctx.clearRect(0, 0, 1920, 1080)
  paint(layers, t, ctx, canvas, project, null, null, world)
}
export function localPose(l,t) {
  const p = {
    x: 960,
    y: 540,
    scale: 1,
    rotate: 0,
    opacity: 1,
    width: 400,
    height: 100,
    size: 68,
    color: '#fff',
    ...l.style,
  }
  for (const f of l.frames || []) {
    const a = t - l.start - f.at
    if (a < 0) continue
    const k = f.sec === 0 ? 1 : ease(limit(a / (f.sec || 0.00001), 0, 1), f.ease)
    for (const [name, to] of Object.entries(f.to))
      if (typeof to === 'number') p[name] = (p[name] ?? 0) * (1 - k) + to * k
  }
  return p
}

// Inspector keyframes use the same relative timing as the script renderer.
// Rebuild only editable transform segments, leaving script and fade frames intact.
export function recordPose(layer, time, changes = {}) {
  const at = Math.max(0,time-layer.start)
  const pose = localPose(layer,time)
  const to = Object.fromEntries(['x','y','rotate','scale','opacity'].map(k=>[k,pose[k]]))
  Object.assign(to,changes)
  const frames = layer.frames || []
  const keys = frames.filter(f=>f.pose).map(f=>({time:f.at+f.sec,to:f.to}))
  const found = keys.find(k=>Math.abs(k.time-at)<.001)
  if (found) Object.assign(found,{time:at,to})
  else keys.push({time:at,to})
  keys.sort((a,b)=>a.time-b.time)
  layer.frames = frames.filter(f=>!f.pose)
  let from = 0
  for (const key of keys) {
    layer.frames.push({pose:true,at:from,sec:key.time-from,to:key.to,ease:'linear'})
    from = key.time
  }
}

export function toLocal(point,parent) {
  if (!parent) return point
  const rad = -parent.rotate*Math.PI/180
  const x = point.x-parent.x, y = point.y-parent.y
  const scale = parent.scale || 1
  return {x:(x*Math.cos(rad)-y*Math.sin(rad))/scale, y:(x*Math.sin(rad)+y*Math.cos(rad))/scale}
}

// Parents affect transforms, never the stack order or the child's lifetime.
export function poses(layers,t) {
  const byId = new Map(layers.filter(l=>l.uid).map(l=>[l.uid,l]))
  const result = new Map()
  function resolve(l) {
    if (result.has(l)) return result.get(l)
    const p = localPose(l,t)
    result.set(l,p)
    p.hidden = !!l.hidden
    const parent = byId.get(l.parent)
    if (parent && parent !== l) {
      const base = resolve(parent)
      const rad = base.rotate*Math.PI/180
      const x = p.x*base.scale, y = p.y*base.scale
      p.x = base.x+x*Math.cos(rad)-y*Math.sin(rad)
      p.y = base.y+x*Math.sin(rad)+y*Math.cos(rad)
      p.rotate += base.rotate
      p.scale *= base.scale
      p.opacity *= base.opacity
      p.hidden ||= base.hidden
    }
    return p
  }
  layers.forEach(resolve)
  return result
}

export function paint(layers, t, ctx, mc, project, player, repaint, world = poses(layers,t)) {
  // Only adjacent layers share a lens; never reorder unrelated overlays or subtitles.
  for (let i=0; i<layers.length;) {
    const name=layers[i].style?.lens
    let end=i+1
    if(typeof name==='string' && name){
      while(end<layers.length && layers[end].style?.lens===name) end++
      const group=layers.slice(i,end)
      const active=group.find(l=>!world.get(l).hidden && l.start<=t && t<l.end)
      if(active) compositeLens(ctx,world.get(active),buffer=>draw(group,buffer))
      else draw(group,ctx)
    } else {
      while(end<layers.length && !layers[end].style?.lens) end++
      draw(i===0 && end===layers.length?layers:layers.slice(i,end),ctx)
    }
    i=end
  }
  function draw(items,buffer){
    paintLayers(items,t,buffer,mc,project,player,repaint,world)
  }
}

function paintLayers(items,t,ctx,mc,project,player,repaint,world) {
  for (const l of items) {
    if (world.get(l).hidden || !(t >= l.start && t < l.end)) {
      if (l.type === 'card' && resources.get(l)?.video) resources.get(l).node.pause()
      continue
    }
    mc.hidden = false
    const p = world.get(l)
    ctx.save()
    if (p.holdout) clipForeground(ctx, p)
    ctx.translate(p.x, p.y)
    ctx.rotate((p.rotate * Math.PI) / 180)
    ctx.scale(p.scale, p.scale)
    ctx.globalAlpha = limit(p.opacity, 0, 1)
    ctx.fillStyle = p.color
    ctx.shadowColor = p.glow || 'transparent'
    ctx.shadowBlur = limit(p.blur || 0, 0, 100)
    ctx.beginPath()
    if (l.type === 'scene3d') {
      drawSpace(ctx,p,t-l.start,!player)
    } else if (l.type === 'card') {
      const item = resource(l, project),
        n = item.node
      if (player && !item.bound) {
        item.bound = true
        item.ready.then((ok) => {
          if (ok) repaint()
        })
        if (item.video) n.onseeked = repaint
      }
      if (item.video && player && n.readyState >= 2) {
        const at = videoTime(l, t, n)
        if (!n.seeking && Math.abs(at - n.currentTime) > (player.paused ? 0.02 : 0.13))
          n.currentTime = at
        if (player.paused || at >= n.duration - 0.002) n.pause()
        else {
          n.playbackRate = player.playbackRate
          if (n.paused) n.play().catch(() => {})
        }
      }
      const w = n.videoWidth || n.naturalWidth,
        h = n.videoHeight || n.naturalHeight
      if (w && h && (!item.video || n.readyState >= 2)) {
        const r =
          p.fit === 'cover' ? Math.max(p.width / w, p.height / h) : Math.min(p.width / w, p.height / h)
        ctx.roundRect(-p.width / 2, -p.height / 2, p.width, p.height, p.radius || 0)
        ctx.save()
        ctx.clip()
        ctx.drawImage(n, (-w * r) / 2, (-h * r) / 2, w * r, h * r)
        ctx.restore()
        if (p.title) {
          ctx.fillStyle = '#10243de8'
          ctx.fillRect(-p.width / 2, p.height / 2 - 60, p.width, 60)
          ctx.textAlign = 'center'
          ctx.fillStyle = p.color
          ctx.font = 'bold 30px "Microsoft YaHei"'
          ctx.fillText(p.title, 0, p.height / 2 - 20, p.width - 24)
        }
      }
    } else if (l.type === 'text' && p.article) {
      paintArticle(ctx,l,p)
    } else if (l.type === 'text' && (p.wing === 'left' || p.wing === 'right')) {
      drawWing(ctx, l, p)
    } else if (l.type === 'text') {
      ctx.font = (p.weight || 700) + ' ' + p.size + 'px "Microsoft YaHei UI",sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      if (p.stroke) {
        ctx.strokeStyle = p.stroke
        ctx.lineWidth = p.outline || 6
        ctx.lineJoin = 'round'
        ctx.strokeText(String(p.text || ''), 0, 0)
      }
      ctx.fillText(String(p.text || ''), 0, 0)
    } else if (l.type === 'circle') {
      ctx.arc(0, 0, Math.abs(p.radius || 50), 0, Math.PI * 2)
      ctx.fill()
    } else {
      const h = l.type === 'line' ? p.thickness || 4 : p.height
      ctx.roundRect(-p.width / 2, -h / 2, p.width, h, Math.max(0, p.radius || 0))
      // Invert the original glyphs in place, then tint the paper. No duplicate text raster.
      if (l.type === 'rect' && p.highlight === 'invert') {
        ctx.globalCompositeOperation = 'difference'
        ctx.fillStyle = '#fff'
        ctx.fill()
        ctx.globalCompositeOperation = 'multiply'
        ctx.fillStyle = p.color
      }
      ctx.fill()
    }
    ctx.restore()
  }
}

export function frameTimes(items, a, b) {
  const frames = new Set([0])
  const world = poses(items,a)
  for (const l of items) {
    if (world.get(l).hidden) continue
    const add = (x) => {
      if (x >= a && x < b) frames.add(Math.round((x - a) * 60))
    }
    add(l.start)
    add(l.end)
    if (l.type === 'scene3d' || (l.type === 'card' && l.style.asset.startsWith('Assets/Videos/'))) {
      for (let i = Math.max(0, Math.ceil((l.start - a) * 60)); i < Math.min(l.end - a, b - a) * 60; i++)
        frames.add(i)
    }
    for (const f of l.frames || []) {
      const begin = l.start + f.at,
        finish = begin + f.sec
      for (let k = Math.max(0, Math.ceil((begin - a) * 60)); k < Math.min(b - a, finish - a) * 60; k++)
        frames.add(k)
      add(finish)
    }
  }
  return [...frames].sort((u, v) => u - v)
}
export function listen(ready, activate) {
  async function send(body) {
    const r = await fetch('/agent-work', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) throw Error('work')
    return r.json()
  }
  async function poll() {
    let id, index
    try {
      const work = await send({ op: 'poll', ready: ready() })
      if (work?.activate && ready()) activate(work.activate)
      if (!work?.id) return
      id = work.id
      index = work.offset
      const { layers, a, b } = work
      const times = frameTimes(
        layers.filter((l) => l.end > a && l.start < b),
        a,
        b,
      )
      const canvas = document.createElement('canvas')
      canvas.width = work.settings.width
      canvas.height = work.settings.height
      const ctx = canvas.getContext('2d')
      ctx.scale(canvas.width/1920,canvas.height/1080)
      for (; index < times.length; index++) {
        ctx.clearRect(0, 0, 1920, 1080)
        const t = times[index] / 60
        await paintExport(layers, a + t, ctx, canvas, work.project)
        if (!(await send({ op: 'frame', id, index, t, png: canvas.toDataURL().split(',')[1] }))?.ok)
          return
      }
      await send({ op: 'finish', id, index })
    } catch {
      if (id) await send({ op: 'fail', id, index }).catch(() => {})
    } finally {
      setTimeout(poll, 850)
    }
  }
  setTimeout(poll, 450)
}
