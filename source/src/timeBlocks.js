// Half-open intervals: touching blocks reuse space. The temporary level is
// never written to a clip, nor used as a compositing or audio mixing order.
export function packBlocks(items) {
  const ends = []
  const blocks = [...items].sort((a,b) => a.start-b.start || b.end-a.end).map(item => {
    let level = ends.findIndex(end => end <= item.start + 1e-9)
    if (level < 0) level = ends.length
    ends[level] = item.end
    return {item, level}
  })
  return {blocks, depth: ends.length}
}

export function retime(item, edge, delta, length) {
  const {start, end, offset} = item
  const clamp = (x,a,b) => Math.max(a, Math.min(b,x))
  const min = Math.min(.04, end-start)
  if (edge === 'left') {
    const next = clamp(start+delta, Math.max(0,start-(offset ?? Infinity)), end-min)
    return {start:next, end, ...(offset == null ? {} : {offset:Math.max(0,offset+next-start)})}
  }
  if (edge === 'right') return {start, end:clamp(end+delta,start+min,Math.max(length,end))}
  const shift = clamp(delta,-start,Math.max(0,length-end))
  return {start:start+shift,end:end+shift}
}

export const shapeNames={scene3d:'三维场景',card:'媒体',text:'文字',rect:'矩形',line:'线条',circle:'圆形'}
export const shapeIcons={scene3d:'layers',card:'image',text:'type',rect:'rect',line:'line',circle:'circle'}
const trackNames={video:'补充视频',subtitle:'字幕片段',audio:'音频片段',motion:'Motion 片段'}
const trackIcons={video:'film',subtitle:'cc',audio:'wave',motion:'layers'}
export const layerTitle=l=>l.name||l.style?.title||l.style?.text||l.style?.asset?.split('/').pop()||shapeNames[l.type]||l.type

export function layerBlock(layer,index) {
  return {
    layer,index,lane:'motion',start:layer.start,end:layer.end,
    name:layerTitle(layer),kind:shapeNames[layer.type]||layer.type,icon:shapeIcons[layer.type]||'layers',
    offset:layer.style?.asset?.startsWith('Assets/Videos/')?layer.style.offset??0:undefined,
    locked:layer.locked,dim:layer.hidden
  }
}

function clipBlock(track,index,clip,position) {
  const {type}=track
  return {
    clip,index,position,lane:type==='video'?'motion':type,trackId:track.id,
    kind:trackNames[type],icon:trackIcons[type],locked:track.locked,dim:track.hidden||track.muted,
    start:clip.start,end:clip.start+clip.duration,
    offset:['video','audio'].includes(type)?clip.offset??0:undefined,
    name:clip.text || clip.asset?.split('/').pop() || clip.kind || track.name || track.id
  }
}

export function clipBlocks(tracks, type) {
  return tracks.flatMap((track,index) => {
    if ((track.type === 'video' ? 'motion' : track.type) !== type) return []
    return track.clips.map((clip,position)=>clipBlock(track,index,clip,position))
  })
}

// Match the preview stack: video is baked into the proxy, then layers are
// painted, followed by visible Motion/subtitle clips in composition::layers order.
// A visual is only for hit testing and outlines; edit the source clip by ID.
export function sceneBlocks(layers,tracks,extras,settings) {
  const video=[],overlays=[]
  tracks.forEach((track,index)=>{
    if(track.hidden||track.type==='audio')return
    track.clips.forEach((clip,position)=>{
      const item=clipBlock(track,index,clip,position)
      if(track.type==='video'){
        const {x=960,y=540,width=1920,height=1080}=clip
        // Proxy coordinates fill the output; Motion uses a fitted 16:9 plane.
        const ratio=settings.width/settings.height*9/16
        const sx=Math.max(1,ratio),sy=Math.max(1,1/ratio)
        const style={x:960+(x-960)*sx,y:540+(y-540)*sy,width:width*sx,height:height*sy}
        item.visual={type:'card',start:item.start,end:item.end,style}
        video.push(item)
      }else{
        item.visual=extras[overlays.length]
        overlays.push(item)
      }
    })
  })
  return [...video,...layers.map(layerBlock),...overlays]
}

// Block records are rebuilt on every zoom and media refresh. Never identify
// the selection by title, track position or the temporary packed level.
export function sameBlock(a,b) {
  if (!a || !b || a.lane!==b.lane) return false
  if (a.layer) return a.layer===b.layer || !!a.layer.uid && a.layer.uid===b.layer?.uid
  if (a.clip) return a.clip===b.clip || !!a.clip.id && a.trackId===b.trackId && a.clip.id===b.clip?.id
  return a.index!=null && a.index===b.index && !b.layer && !b.clip
}

export function blockAt(items,time,selection,cycle=false) {
  const hits=items.filter(item=>(item.layer||item.clip) && item.start<=time && time<item.end)
  const index=hits.findIndex(item=>sameBlock(item,selection))
  if(index<0)return hits.at(-1)
  return hits[cycle?(index+hits.length-1)%hits.length:index]
}

export function visibleRange(start,end,left,right) {
  if(end<=left || start>=right || end<=start || right<=left)return null
  const x=Math.max(left,start)
  return {x,width:Math.min(right,end)-x,clippedStart:start<left,clippedEnd:end>right}
}
