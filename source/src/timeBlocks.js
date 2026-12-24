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

export function clipBlocks(tracks, type) {
  return tracks.flatMap((track,index) => {
    if ((track.type === 'video' ? 'motion' : track.type) !== type) return []
    return track.clips.map((clip,position) => ({
      clip, index, position, locked:track.locked, dim:track.hidden || track.muted,
      start:clip.start, end:clip.start+clip.duration,
      offset:['video','audio'].includes(track.type) ? clip.offset ?? 0 : undefined,
      name:clip.text || clip.asset?.split('/').pop() || clip.kind || track.name || track.id
    }))
  })
}
