import {icon,iconButton} from './icons'
import {packBlocks, retime, sameBlock, visibleRange} from './timeBlocks.js'

const groups = [
  ['motion','Motion','#b995ff'], ['video','视频','#64b7ff'],
  ['subtitle','字幕','#80baff'], ['audio','音频','#53d6bf']
]

export function trackGroups(container, api) {
  const dock = container.parentElement
  const labels = document.createElement('div')
  labels.id = 'trackLabels'
  container.append(labels)
  const bubble = document.createElement('section')
  bubble.id = 'compositionBubble'
  bubble.hidden = true
  bubble.innerHTML = `<div class="compositionTitle"><strong></strong><small></small><span class="grow"></span><button title="添加对象">添加</button><button aria-label="收起合成面板"></button></div>
    <div class="blockScroll"><div class="blockSpace"></div></div><i class="bubbleHead"></i>`
  dock.append(bubble)
  const space = bubble.querySelector('.blockSpace'), head = bubble.querySelector('i')
  const [add,close] = bubble.querySelectorAll('button')
  add.prepend(icon('plus'))
  iconButton(close,'close','收起合成面板')
  if(api.rulerHeight>27){
    const label=document.createElement('span')
    label.className='chapterHeading'
    label.append(icon('flag',13),'章节')
    labels.append(label)
  }
  let active, gesture, saving = false, showSubs, lastHead = -1
  const sections = groups.map(([type,title,color]) => {
    const button = document.createElement('button')
    button.dataset.group = type
    button.style.setProperty('--accent',color)
    button.append(icon(({motion:'layers',video:'film',audio:'wave',subtitle:'cc'})[type],14),title)
    const section = {type,title,color,button,items:[]}
    if (type === 'motion' || type === 'audio') {
      button.append(icon('up',13))
      button.setAttribute('aria-controls',bubble.id)
      button.setAttribute('aria-expanded','false')
      button.onclick = () => show(active === section ? null : section)
    } else button.disabled = true
    labels.append(button)
    return section
  })
  const layout = {sections,rows:[],show,update,playhead,select,dragging:()=>!!gesture,hit:y=>layout.rows.find(s=>y>=s.top && y<s.top+s.pitch)}
  const selection=dock.querySelector('#objectSelection'),range=container.querySelector('#focusRange')
  const caption=document.createElement('span'),duration=document.createElement('small')
  let focused=null
  function select(item) {
    focused=item
    selection.hidden=!item
    selection.replaceChildren()
    if(item){
      const name=document.createElement('span')
      name.textContent=caption.textContent=item.name
      selection.append(icon(item.icon),name)
      selection.title=item.name+' · '+item.start.toFixed(3)+' – '+item.end.toFixed(3)+' s'
      range.replaceChildren(icon(item.icon),caption,duration)
    }
    for(const lane of sections)lane.button.classList.toggle('focused',lane.type===item?.lane)
    for(const button of space.children)button.setAttribute('aria-pressed',String(sameBlock(button.block,item)))
    if(active&&!gesture)revealSelected()
    paintRange()
  }
  // This is a non-interactive outline, not a new track. Preserve the original
  // overlap counts, waveform and filmstrip below it, including during a trim.
  function paintRange(item=focused) {
    const lane=layout.rows.find(s=>s.type===item?.lane)
    const bounds=lane&&visibleRange(api.x(item.start),api.x(item.end),88,container.clientWidth)
    range.hidden=!bounds
    if(!bounds)return
    const {x,width,clippedStart,clippedEnd}=bounds
    Object.assign(range.style,{left:x+'px',width:Math.max(1,width-1)+'px',top:lane.y+'px',height:lane.height+'px'})
    range.classList.toggle('clippedStart',clippedStart)
    range.classList.toggle('clippedEnd',clippedEnd)
    const single=lane.type==='motion' && !lane.items.some(other=>!sameBlock(item,other)&&other.start<item.end&&item.start<other.end)
    range.classList.toggle('named',single && width>=80)
    range.classList.toggle('dim',!!item.dim)
    duration.hidden=width<154
    duration.textContent=(item.end-item.start).toFixed(3).replace(/0$/,'')+' s'
  }
  let preferred=Number(localStorage.getItem('cf.laneHeight'))||0
  const grip=document.getElementById('dockGrip')
  function measure(){
    if(!layout.rows.length)return
    const count=layout.rows.length
    const pitch=Math.round(Math.max(31,Math.min(
      preferred||Math.max(34,Math.min(52,innerHeight*.047)),80,
      (innerHeight-365-api.rulerHeight)/(count+.6))))
    let top=api.rulerHeight
    for(const s of layout.rows){
      s.pitch=s.type==='video'?Math.round(pitch*1.6):pitch
      s.top=top
      s.y=top+3
      s.height=s.pitch-6
      s.button.style.top=top+'px'
      s.button.style.height=(s.pitch-1)+'px'
      top+=s.pitch
    }
    document.body.style.setProperty('--timeline-height',top+39+'px')
  }
  grip.onpointerdown=e=>{
    if(e.button!==0)return
    const initial=layout.rows[0].pitch
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove=ev=>{
      preferred=Math.max(31,Math.min(80,initial+(e.clientY-ev.clientY)/(layout.rows.length+.6)))
      measure()
    }
    grip.onlostpointercapture=()=>{
      grip.onpointermove=null
      localStorage.setItem('cf.laneHeight',String(preferred))
    }
  }
  grip.ondblclick=()=>{preferred=0;localStorage.removeItem('cf.laneHeight');measure()}
  window.addEventListener('resize',measure)
  function update(subs) {
    if (subs !== showSubs) {
      showSubs = subs
      layout.rows = sections.filter(s => s.type !== 'subtitle' || subs)
      for(const s of sections)s.button.hidden=!layout.rows.includes(s)
      measure()
    }
    if(gesture?.next)return
    paintRange()
    if (active && !gesture) render()
  }
  function show(section) {
    if (gesture || saving) return
    active = section
    bubble.hidden = !active
    for (const s of sections) if (!s.button.disabled) s.button.setAttribute('aria-expanded',String(s === active))
    if (!active) return
    bubble.dataset.kind = active.type
    bubble.querySelector('strong').textContent = active.title+' 合成'
    space.parentElement.scrollTop = 0
    render();revealSelected()
  }
  close.onclick = () => show(null)
  add.onclick = () => api.add(active.type)
  document.addEventListener('keydown', e => {
    if (!active || e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    if (gesture) cancel()
    else show(null)
  })
  function cancel(){
    gesture=null
    api.preview()
    paintRange();render()
  }
  function revealSelected(){
    space.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function playhead(x) {
    lastHead = x
    if (!active) return
    head.hidden = x < 88 || x > container.clientWidth
    head.style.transform = `translateX(${x}px)`
  }
  function position(node, item) {
    const left = api.x(item.start), right = api.x(item.end)
    node.style.left = left-88+'px'
    node.style.width = Math.max(2,right-left-1)+'px'
    node.title = `${item.name} · ${item.start.toFixed(3)} – ${item.end.toFixed(3)} s` + (item.locked ? ' · 只读' : ' · 拖动移动，双击编辑')
  }
  function render() {
    const visible = active.items.filter(item=>api.x(item.end)>88 && api.x(item.start)<container.clientWidth)
    const {blocks,depth} = packBlocks(visible)
    space.replaceChildren()
    space.style.height = Math.max(1,depth)*33+8+'px'
    bubble.querySelector('small').textContent = `${active.items.length} 个对象  ·  拖动调整时间，双击编辑`
    playhead(lastHead)
    if (!blocks.length) space.textContent = active.items.length ? '当前时间范围内没有对象' : '暂无对象，点击「添加」开始编排'
    for (const {item,level} of blocks) {
      const node = document.createElement('button')
      node.className = 'timeBlock'
      node.block=item
      node.setAttribute('aria-pressed',String(sameBlock(item,focused)))
      node.setAttribute('aria-readonly',String(!!item.locked))
      node.textContent = item.name
      if(item.locked)node.prepend(icon('lock',12))
      node.classList.toggle('dim',!!item.dim)
      node.style.top = 4+level*33+'px'
      position(node,item)
      node.ondblclick = () => api.edit(item)
      node.onkeydown = e => {
        if(e.key==='Enter'){e.preventDefault();api.edit(item)}
        if(e.key===' '){e.preventDefault();e.stopPropagation();api.pick(item)}
      }
      node.onpointerdown = e => {
        if (e.button || gesture || saving) return
        api.pause()
        if (item.locked) {api.pick(item);return}
        const rect = node.getBoundingClientRect(), pad = Math.min(7,rect.width/4)
        const edge = e.clientX < rect.left+pad ? 'left' : e.clientX > rect.right-pad ? 'right' : 'move'
        gesture = {node,x:e.clientX,edge,id:e.pointerId}
        node.setPointerCapture(e.pointerId)
        api.pick(item,false)
      }
      node.onpointermove = e => {
        const g = gesture
        if (!g || g.node !== node || g.id !== e.pointerId) {
          if (!item.locked) node.style.cursor = Math.min(e.offsetX,node.offsetWidth-e.offsetX)<Math.min(7,node.offsetWidth/4)?'ew-resize':'grab'
          return
        }
        const dx = e.clientX-g.x
        if (!g.next && Math.abs(dx)<3) return
        g.next = retime(item,g.edge,dx/(api.x(1)-api.x(0)),api.length())
        node.classList.add('dragging')
        const preview={...item,...g.next}
        position(node,preview)
        paintRange(preview)
        api.preview(preview)
        bubble.querySelector('small').textContent = `${g.next.start.toFixed(3)} – ${g.next.end.toFixed(3)} s`
      }
      node.onlostpointercapture = async e => {
        if (gesture?.node !== node || gesture.id !== e.pointerId) return
        const {next} = gesture
        gesture = null
        if (!next) {api.pick(item);return}
        saving = true
        bubble.inert = true
        try {await api.commit(item,next)}
        catch (error) {api.error(error.message)}
        finally {saving = false; bubble.inert = false; api.preview(); paintRange(); render(); revealSelected()}
      }
      node.onpointercancel = cancel
      space.append(node)
    }
  }
  space.onpointerdown = e => {
    if (e.target === space && !e.button) api.seek(e.clientX-container.getBoundingClientRect().left)
  }
  bubble.addEventListener('wheel',e => {
    if (gesture || saving) {e.preventDefault();return}
    if (!e.ctrlKey && !e.shiftKey && !e.deltaX && space.scrollHeight > space.parentElement.clientHeight) return
    e.preventDefault()
    api.wheel(e,e.clientX-container.getBoundingClientRect().left)
  },{passive:false})
  return layout
}
