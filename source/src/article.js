// Layout in stage pixels. Retain UTF-16 offsets so a literal phrase survives reflow.
const cache = new WeakMap()
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const closing = /^[，。；：、！？）》】」』”’…,.!?;:%）]/u
const opening = /[（《【「『“‘(]$/u
const latin = /[a-zA-Z0-9]+(?:[.’'\-][a-zA-Z0-9]+)*|[ \t]+|[^\n]/gu
const graphemes = new Intl.Segmenter(undefined, {granularity:'grapheme'})

export function wrapLines(value, width, measure) {
  const lines=[]
  let line='', start=0
  function flush(end) {
    const text=line.trimEnd()
    if (text) lines.push({text,start,end:start+text.length})
    line=''; start=end
  }
  function append(token, index) {
    if (!line && !token.trim()) {start=index+token.length;return}
    if (line && measure(line+token)>width) {
      if (token.trim() && (closing.test(token) || opening.test(line))) {
        // Move the previous character (or Latin word) together with its punctuation.
        const tail=line.match(/[a-zA-Z0-9]+$|.$/u)?.[0] || ''
        if(tail.length<line.length && measure(tail+token)<=width){
          line=line.slice(0,-tail.length); flush(index-tail.length); line=tail
        } else flush(index)
      } else flush(index)
    }
    if (!line && !token.trim()) start=index+token.length
    else line+=token
  }
  for (const m of value.matchAll(latin)) {
    const token=m[0]
    if (token.length>1 && (token.length>160 || measure(token)>width)) {
      for(const g of graphemes.segment(token)) append(g.segment,m.index+g.index)
    } else append(token,m.index)
  }
  flush(value.length)
  return lines
}

export function layoutArticle(ctx,p) {
  const w=clamp(p.width,160,3840), size=clamp(p.size,12,180)
  const leading=clamp(p.leading ?? 1.72,1.1,3)
  const lines=[]
  let y=0, offset=0
  const body=String(p.text??'').replace(/\r\n?/g,'\n').slice(0,50000)
  function block(content,font,step,color,after,base=-1) {
    if(!content) return
    ctx.font=font
    for(const row of wrapLines(String(content),w,s=>ctx.measureText(s).width)) {
      lines.push({...row,base,y:y+step/2,font,color,step})
      y+=step
    }
    y+=after
  }
  const sans='Arial, "Microsoft YaHei UI", sans-serif'
  block(p.title,`bold ${size*1.85}px Georgia, "Microsoft YaHei UI", serif`,size*2.06,p.color,size*.18)
  block(p.subtitle,`bold ${size*1.42}px ${sans}`,size*1.8,p.color,size*.65)
  block([p.author,p.date].filter(Boolean).join('     /     '),`${size*.79}px ${sans}`,size*1.12,p.mutedColor||'#b8babe',size*.95)
  block(p.section,`bold ${size*.75}px Consolas, "Microsoft YaHei UI", monospace`,size*1.1,p.accent||'#abd887',size*1.15)
  for(const paragraph of body.split('\n')) {
    block(paragraph,`${p.weight||400} ${size}px ${sans}`,size*leading,p.color,p.paragraphGap??size*1.08,offset)
    offset+=paragraph.length+1
  }
  function find(phrase) {
    const from=phrase ? body.indexOf(phrase) : -1
    if(from<0) return []
    const marks=[]
    let total=0
    for (const line of lines) {
      if(line.base<0) continue
      const pos=line.base+line.start, a=Math.max(0,from-pos), b=Math.min(line.text.length,from+phrase.length-pos)
      if(a>=b) continue
      ctx.font=line.font
      const x=ctx.measureText(line.text.slice(0,a)).width
      const width=ctx.measureText(line.text.slice(0,b)).width-x
      if(width>0) {marks.push({line,x,width,at:total});total+=width}
    }
    return marks
  }
  const marks=find(p.highlight)
  const targets=p.focus?find(p.focus):marks
  const focus=targets.length?targets:marks
  const center=focus.length?(focus[0].line.y+focus.at(-1).line.y)/2:0
  for(const {line,x,width,at} of marks) line.mark={x,width,at}
  return {lines,w,size,center,total:marks.reduce((sum,m)=>sum+m.width,0)}
}

export function paintArticle(ctx, layer, p) {
  // Only typography and content invalidate layout, never the moving camera.
  const key=JSON.stringify([p.text,p.title,p.subtitle,p.author,p.date,p.section,p.width,p.size,p.leading,
    p.weight,p.paragraphGap,p.highlight,p.focus,p.color,p.accent,p.mutedColor])
  let entry=cache.get(layer)
  if(entry?.key!==key) {
    entry={key,layout:layoutArticle(ctx,p)}
    cache.set(layer,entry)
  }
  const {lines,w,size,center,total}=entry.layout
  const travel=p.travel??1, start=p.top??-405, target=center?(p.focusY??-120)-center:start
  const shift=start+(target-start)*travel
  const ink=total*clamp(p.reveal??1,0,1)
  if(p.background){ctx.fillStyle=p.background;ctx.fillRect(-2880,-2160,5760,4320)}
  ctx.textBaseline='middle';ctx.textAlign='left'
  ctx.translate(-w/2,shift)
  const matrix=ctx.getTransform()
  const radius=Math.hypot(ctx.canvas.width,ctx.canvas.height)/2
  const unit=Math.hypot(matrix.c,matrix.d)
  const middle=(matrix.c*(ctx.canvas.width/2-matrix.e)+matrix.d*(ctx.canvas.height/2-matrix.f))/(unit||1)
  for(const row of lines) {
    if(Math.abs(row.y*unit-middle)>radius+row.step*unit) continue
    ctx.font=row.font;ctx.fillStyle=row.color
    ctx.fillText(row.text,0,row.y)
    const mark=row.mark
    if(!mark || ink<=mark.at) continue
    const width=Math.min(ink-mark.at,mark.width)
    const height=Math.min(size*1.34,row.step*.91)
    ctx.save();ctx.beginPath()
    ctx.rect(mark.x-2,row.y-height/2,width+4,height);ctx.clip()
    ctx.fillStyle=p.ink||'#36ffc0';ctx.fillRect(0,row.y-height,w+4,2*height)
    ctx.fillStyle=p.inkText||'#061912';ctx.fillText(row.text,0,row.y)
    ctx.restore()
  }
}
