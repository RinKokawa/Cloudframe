// Sample the edited playback proxy, not the individual source files. The
// timeline's transparent strip is independent of the transport and the GPU.
export function filmstrip(player, canvas) {
  const cache = new Map(), ctx = canvas.getContext('2d')
  let decoder, timer, pending, source, tiles = [], labels = [], height
  function stop() {
    clearTimeout(timer)
    if (decoder) {
      decoder.onseeked = decoder.onloadedmetadata = decoder.onerror = null
      decoder.removeAttribute('src')
      decoder.load()
      decoder = null
    }
    pending = null
  }
  function paint() {
    ctx.clearRect(0,0,canvas.width,height)
    ctx.save()
    ctx.globalAlpha = .82
    for (const {time,x,width,end} of tiles) {
      const frame = cache.get(time)
      if (!frame) continue
      const portion = Math.min(width,end-x)
      ctx.drawImage(frame,0,0,frame.width*portion/width,frame.height,x,0,portion,height)
    }
    ctx.restore()
    for (const {name,x,width} of labels) {
      ctx.fillStyle='#080f19db'
      ctx.fillRect(x,3,Math.min(width,ctx.measureText(name).width+12),18)
      ctx.fillStyle='#e8edf5'
      ctx.fillText(name,x+6,16,width-12)
    }
  }
  function next() {
    if (canvas.hidden || !player.paused || player.seeking || !source || pending != null) return
    const tile = tiles.find(t=>!cache.has(t.time))
    if (!tile) { stop(); return }
    if (!decoder) {
      decoder = document.createElement('video')
      decoder.muted = true
      decoder.preload = 'metadata'
      decoder.onloadedmetadata = next
      decoder.onerror = stop
      decoder.onseeked = capture
      decoder.src = source
      return
    }
    if (decoder.readyState < 1) return
    pending = tile.time
    decoder.currentTime = Math.min(pending, Math.max(0,decoder.duration-.001))
  }
  function capture() {
    if (pending == null || !decoder.videoWidth || !decoder.videoHeight) return stop()
    const frame = document.createElement('canvas')
    frame.width = 144; frame.height = 81
    const scale = Math.max(frame.width/decoder.videoWidth,frame.height/decoder.videoHeight)
    const w = decoder.videoWidth*scale, h = decoder.videoHeight*scale
    frame.getContext('2d').drawImage(decoder,(frame.width-w)/2,(frame.height-h)/2,w,h)
    cache.set(pending,frame)
    pending = null
    if (cache.size > 128) cache.delete(cache.keys().next().value)
    paint()
    next()
  }
  function schedule() {
    clearTimeout(timer)
    if (player.paused && !canvas.hidden) timer=setTimeout(next,180)
  }
  player.addEventListener('play',stop)
  player.addEventListener('pause',schedule)
  player.addEventListener('seeked',schedule)
  player.addEventListener('emptied',()=>{stop();cache.clear();canvas.hidden=true})
  return function draw(enabled, width, lane, start, span, clips) {
    canvas.hidden = !enabled || !player.currentSrc || !Number.isFinite(player.duration)
    if (canvas.hidden) { stop(); return }
    if (source !== player.currentSrc) {
      stop();cache.clear();source=player.currentSrc
    }
    height=lane.height-3
    const d=devicePixelRatio
    canvas.width=Math.round(width*d);canvas.height=Math.round(height*d)
    Object.assign(canvas.style,{top:lane.y+2+'px',width:width+'px',height:height+'px'})
    ctx.scale(d,d);ctx.font='12px "Microsoft YaHei UI",sans-serif'
    const px=width/span, tile=Math.max(Math.round(height*16/9),Math.ceil(width/60)), step=tile/px
    tiles=[];labels=[]
    let offset=0
    for(const clip of clips){
      const end=offset+clip.end-clip.start
      if(offset>=start+span)break
      const left=Math.round((offset-start)*px)+2, right=Math.round((end-start)*px)-2
      if(end>start && right-left>5){
        const x=Math.max(0,left)+3
        if(right-x>42)labels.push({x,width:right-x-3,name:clip.asset==='@source'?'原片':clip.asset.split('/').pop()})
        for(let i=Math.max(0,Math.floor(-left/tile));left+i*tile<Math.min(width,right);i++){
          const time=+(offset+i*step+Math.min(end-offset-i*step,step)/2).toFixed(3)
          if(time<player.duration)tiles.push({time,x:left+i*tile,width:tile,end:right})
        }
      }
      offset=end
    }
    // Never chase an unbounded queue when overviewing a heavily cut sequence.
    if(tiles.length>64)tiles=Array.from({length:64},(_,i)=>tiles[Math.floor(i*tiles.length/64)])
    paint();schedule()
  }
}
