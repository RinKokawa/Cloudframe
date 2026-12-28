import {icon,iconButton} from './icons'
const mediaType = a => a.asset.includes('/Images/') ? '图片' : a.asset.includes('/Audio/') ? '音频' : '视频'
const clock = n => `${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`
const dragType = 'application/x-cloudframe-asset'

export function library(root, api) {
  root.innerHTML = `<div class="wsRow binHead"><div class="binScopes"><button data-scope="project" class="picked">项目素材</button><button data-scope="user">用户素材</button></div><button class="importMedia" title="导入素材  Ctrl+I">导入</button></div>
    <div class="wsRow binSearch"><input type="search" placeholder="搜索素材" aria-label="搜索素材"><select aria-label="素材类型"><option>全部</option><option>视频</option><option>图片</option><option>音频</option></select></div>
    <div class="wsRow binFilters"><select class="folder" aria-label="素材文件夹"><option>全部目录</option></select><button class="refreshMedia" title="刷新素材库"></button></div>
    <div class="binGrid"></div>
    <footer><button class="gridView"></button><button class="listView"></button>
      <input type="range" min="76" max="190" value="98" aria-label="素材缩略图大小" title="素材缩略图大小"><span></span>
    </footer>`
  const find = s => root.querySelector(s)
  find('.importMedia').prepend(icon('plus'))
  iconButton(find('.refreshMedia'),'refresh','刷新素材库')
  const grid = find('.binGrid'), query = find('input'), filter = find('select'), note = find('footer span')
  let scope = 'project', items = [], selected, version = 0, dragging, busy = false
  const url = item => `/media/${encodeURIComponent(YF.id)}/asset?scope=${item.scope}&file=${encodeURIComponent(item.asset)}`
  const used = item => item.scope === 'project' && api.count(item.asset)
  find('.binSearch').prepend(icon('search',14))
  find('.binFilters').prepend(icon('folder',14))
  const scale=find('footer input')
  scale.value=localStorage.getItem('cf.binScale')||scale.defaultValue
  scale.oninput=()=>grid.style.setProperty('--tile',scale.value+'px')
  scale.onchange=()=>localStorage.setItem('cf.binScale',scale.value)
  scale.oninput()
  const views=[iconButton(find('.gridView'),'home','缩略图视图'),iconButton(find('.listView'),'listView','列表视图')]
  function view(list){
    grid.classList.toggle('asList',list)
    scale.hidden=list
    views.forEach((button,i)=>button.setAttribute('aria-pressed',String(list===!!i)))
  }
  views.forEach((button,i)=>button.onclick=()=>{
    view(!!i)
    localStorage.setItem('cf.binView',i?'list':'grid')
  })
  view(localStorage.getItem('cf.binView')==='list')
  const folder=find('.folder')
  const folderKey=scope=>'cf.folders.'+(scope==='user'?'user':'project.'+YF.id)
  function folders(scope){
    try{return new Map(JSON.parse(localStorage.getItem(folderKey(scope))||'[]'))}
    catch{return new Map()}
  }
  function draw() {
    grid.replaceChildren()
    const groups=folders(scope), current=folder.value
    folder.replaceChildren(new Option('全部目录',''))
    for(const name of [...new Set(groups.values())].sort())folder.add(new Option(name,name,false,name===current))
    const visible = items.filter(i=>(!folder.value||groups.get(i.asset)===folder.value)&&(filter.value==='全部'||filter.value===mediaType(i)) && i.name.toLowerCase().includes(query.value.trim().toLowerCase()))
    for (const item of visible) {
      const card = document.createElement('button')
      card.className = 'binItem'
      card.mediaItem = item
      card.classList.toggle('selected',item===selected)
      card.title = item.name+' · 单击预览，双击插入'
      card.draggable = true
      const thumb = document.createElement('span')
      thumb.className='binThumb'
      const type = mediaType(item)
      if (type === '音频') {thumb.classList.add('audioThumb');thumb.append(icon('wave',25))}
      else {
        const node = document.createElement(type==='图片'?'img':'video')
        node.draggable = false
        if (type==='图片') node.loading='lazy'
        else {
          node.muted = true
          node.preload = 'metadata'
          card.onmouseenter = () => node.play().catch(()=>{})
          card.onmouseleave = () => node.pause()
        }
        node.onerror = () => node.replaceWith(type)
        node.src = url(item)
        thumb.append(node)
      }
      const badge = document.createElement('small')
      badge.textContent = item.duration?clock(item.duration):type
      if(item.asset==='@source'){
        const source=document.createElement('small')
        source.className='sourceBadge';source.textContent='原片';thumb.append(source)
      }
      const check=icon('check',16)
      check.classList.add('usageCheck')
      if(item.duration)thumb.append(badge)
      thumb.append(check)
      const name = document.createElement('span')
      name.className='binName'
      name.append(icon(({视频:'film',音频:'music',图片:'image'})[type],12),item.name)
      card.append(thumb,name)
      card.classList.toggle('used',!!used(item))
      card.onclick = () => {
        grid.querySelector('.selected')?.classList.remove('selected')
        card.classList.add('selected')
        selected = item
        api.preview(item,url(item),type,used(item)||0,()=>insert(item),()=>run(async()=>{
          const to = item.scope==='project'?'user':'project'
          await api.req('transfer-media',{asset:item.asset,to})
          api.notify(to==='project'?'已复制到项目素材库':'已保存到用户素材库')
        }),groups.get(item.asset)||'',value=>{
          const labels=folders(item.scope)
          const name=value.trim()
          if(name)labels.set(item.asset,name);else labels.delete(item.asset)
          localStorage.setItem(folderKey(item.scope),JSON.stringify([...labels]))
          draw()
        })
      }
      card.ondblclick = () => insert(item)
      card.ondragstart = e => {
        dragging=item
        e.dataTransfer.effectAllowed='copy'
        e.dataTransfer.setData(dragType,item.asset)
      }
      card.ondragend = () => {dragging=null}
      grid.append(card)
    }
    if (!visible.length) {
      const empty = document.createElement('p')
      empty.textContent = items.length?'未找到匹配素材':scope==='user'?'导入常用素材，在不同项目间复用':'导入视频、图片或音频'
      grid.append(empty)
    }
    note.textContent = visible.length+' 项'
    note.title = scope==='user'?'插入时复制到项目':'拖到画布或时间轴使用'
  }
  async function refresh() {
    const id=++version
    note.textContent='正在读取素材…'
    try {
      const result = await api.req(scope==='project'?'sequence':'/user-library')
      if (version!==id) return
      if(scope==='project')api.source(result.assets.find(a=>a.asset==='@source')?.duration)
      items=result.assets.map(item=>({...item,scope}))
      draw()
    } catch (e) {if (version===id) note.textContent=e.message}
  }
  async function run(action) {
    if (busy) return
    busy=true
    try {await action()}
    catch(e){api.notify(e.message)}
    finally{busy=false}
  }
  function insert(item,time,point,target) {
    return run(async()=>{
      const type = mediaType(item)
      if (target==='video' && type!=='视频') throw Error('主视频轴仅接受视频')
      if (target==='audio' && type!=='音频') throw Error('请把视频和图片拖到 Motion 轴')
      if (target==='motion' && type==='音频') throw Error('请将声音拖到音频轴')
      let asset=item.asset
      if(item.scope==='user')asset=(await api.req('transfer-media',{asset,to:'project'})).relative
      await api.insert({...item,asset,type},time,point,target)
    })
  }
  function drop(area,action) {
    area.addEventListener('dragover',e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='copy'}})
    area.addEventListener('drop',e=>{
      if(!dragging)return
      e.preventDefault()
      action(dragging,e)
    })
  }
  drop(api.viewport,(item,e)=>insert(item,undefined,api.point(e)))
  drop(document.getElementById('lanes'),(item,e)=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const target=api.lane(e.clientY-rect.top)
    if (!target || target==='subtitle') return api.notify('请放到 Motion、视频或音频轴')
    insert(item,api.at(e.clientX-rect.left),null,target)
  })
  drop(document.getElementById('compositionBubble'),(item,e)=>{
    insert(item,api.at(e.clientX-e.currentTarget.getBoundingClientRect().left),null,e.currentTarget.dataset.kind)
  })
  for (const b of root.querySelectorAll('[data-scope]')) b.onclick = ()=>{
    if(scope===b.dataset.scope)return
    scope=b.dataset.scope
    for(const x of root.querySelectorAll('[data-scope]'))x.classList.toggle('picked',x===b)
    items=[];query.value='';filter.selectedIndex=0;folder.selectedIndex=0;grid.replaceChildren();refresh()
  }
  find('.importMedia').onclick=()=>run(async()=>{
    const result=await api.req('pick-media',{scope})
    if(result.relative){query.value='';filter.selectedIndex=0;folder.selectedIndex=0;await refresh()}
  })
  query.oninput=filter.onchange=folder.onchange=draw
  find('.refreshMedia').onclick=refresh
  refresh()
  return {refresh,usage(){[...grid.querySelectorAll('.binItem')].forEach(c=>c.classList.toggle('used',!!used(c.mediaItem)))}}
}
