import {icon} from './icons'

// Keep chapter badges separate from the clock text on both Canvas and WebGPU.
export function chapterRuler(container, chapters, xAt) {
  const height=chapters.length ? 25 : 0
  const strip=document.createElement('div')
  strip.className='chapterStrip'
  strip.hidden=!height
  container.insertBefore(strip,container.querySelector('#headLine'))
  const badges=new Map()
  let targets=[]
  function draw(width) {
    if(!height)return
    const marks=chapters.map(mark=>({mark,x:xAt(mark.time)}))
      .filter(({x})=>x>=88 && x<width).sort((a,b)=>a.x-b.x)
    targets=[]
    const visible=new Set()
    for(const {mark,x} of marks){
      const prev=targets.at(-1)
      if(prev && x-prev.x<20){prev.group.push(mark);continue}
      targets.push({x,mark,group:[mark]})
    }
    targets.forEach((entry,i)=>{
      const {x,mark,group}=entry
      visible.add(mark)
      let badge=badges.get(mark)
      if(!badge){
        badge=document.createElement('div')
        badge.append(icon('flag',12),document.createElement('span'))
        badges.set(mark,badge)
        strip.append(badge)
      }
      const available=Math.max(1,(targets[i+1]?.x??width)-x-3)
      const title=group.length>1?`${group.length} 个章节`:mark.title
      if(badge.lastChild.textContent!==title)badge.lastChild.textContent=title
      badge.style.left=x-88+'px'
      badge.style.maxWidth=Math.min(available,200)+'px'
      badge.style.color=/^#[a-f0-9]{6}$/i.test(mark.color)?mark.color:'#eeb968'
      badge.classList.toggle('compact',available<48)
      entry.end=x+Math.min(available,badge.offsetWidth)
    })
    for(const [mark,badge] of badges)if(!visible.has(mark)){badge.remove();badges.delete(mark)}
  }
  function hit(x,y){
    if(y<0||y>=height)return
    return targets.findLast(t=>x>=t.x-2&&x<Math.max(t.end,t.x+12))
  }
  return {height,draw,hit}
}
