import {icon,iconButton} from './icons'

const find = selector => document.querySelector(selector)
const byId = id => document.getElementById(id)
const trigger = id => () => byId(id).click()
const tabs = {剪辑:['assets','properties'], 动效:['hierarchy','properties'], 字幕:['subs','looks']}

// Menus, the keyboard and the command palette invoke the same editor controls.
export function desktop() {
  const main = find('body>main')
  const bar = document.createElement('nav')
  bar.className='menuBar';bar.setAttribute('aria-label','应用菜单')
  find('header .brand').after(bar)
  const tools = document.createElement('div')
  tools.className='desktopTools'
  tools.innerHTML=`<button id="openPalette"></button><div class="workspaceModes" role="group" aria-label="工作区"></div>
    <button id="leftPanel"></button><button id="rightPanel"></button>`
  byId('videoOut').before(tools)
  byId('backup').hidden=byId('export').hidden=true
  byId('cfStatus').append(byId('hub'),byId('saved'))
  byId('sequenceFormat').textContent=YF.timeline.settings.width+' × '+YF.timeline.settings.height+'  /  '+(+YF.fps.toFixed(3))+' fps'

  function selectTab(name){find(`[data-tab="${name}"]`).click()}
  function layout(name){
    for(const tab of tabs[name])selectTab(tab)
    find('.sceneTab').click()
  }
  const modes = Object.keys(tabs).map(name=>{
    const button=document.createElement('button')
    button.textContent=name;button.title='切换到'+name+'工作区'
    button.onclick=()=>layout(name)
    tools.querySelector('.workspaceModes').append(button)
    return button
  })
  function reflect(){
    for(const button of modes){
      const active=tabs[button.textContent].every(tab=>find(`[data-tab="${tab}"]`).classList.contains('picked'))
      button.setAttribute('aria-pressed',String(active))
    }
    for(const side of ['left','right'])byId(side+'Panel').setAttribute('aria-pressed',String(!main.classList.contains(side+'Closed')))
  }
  for(const [side,name,image] of [['left','左侧面板','panel'],['right','右侧面板','panelRight']]){
    const btn=iconButton(byId(side+'Panel'),image,'切换'+name)
    btn.onclick=()=>{main.classList.toggle(side+'Closed');reflect()}
  }
  const observer=new MutationObserver(reflect)
  for(const node of main.querySelectorAll('[data-tab]'))observer.observe(node,{attributes:true,attributeFilter:['class']})
  observer.observe(main,{attributes:true,attributeFilter:['class']})
  reflect()
  function resetLayout(){
    for(const grip of document.querySelectorAll('.panelGrip,#dockGrip'))grip.ondblclick()
    layout('剪辑');byId('fitCanvas').click()
  }

  const popup=document.createElement('div')
  popup.className='desktopMenu';popup.hidden=true;popup.setAttribute('role','menu')
  const palette=document.createElement('dialog')
  palette.id='palette'
  palette.innerHTML=`<label><input aria-label="查找命令" placeholder="输入命令名称或快捷键" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></label><div class="matches"></div>`
  const query=palette.querySelector('input'), matches=palette.querySelector('.matches')
  query.before(icon('search'))
  document.body.append(popup,palette)
  let current, index=0
  const menus = {
    文件:[['返回工作台',()=>find('header .brand').click(),'home'],['导入素材…',()=>{selectTab('assets');find('.importMedia').click()},'plus','Ctrl+I'],null,
      ['工程历史…',trigger('openHistory'),'history'],['字幕设置备份…',trigger('backup'),'disk'],['发布文案…',trigger('pubOpen'),'notes'],null,
      ['导出字幕 SRT',trigger('export'),'cc'],['导出视频 MP4…',trigger('videoOut'),'upload','Ctrl+M']],
    编辑:[['撤销',trigger('undoBtn'),'undo','Ctrl+Z'],['重做',trigger('redoBtn'),'redo','Ctrl+Y'],null,
      ['在播放头分割主视频',trigger('splitMain'),'cut','Ctrl+K'],['主视频编排…',trigger('addFilm'),'film'],['资料卡编排…',trigger('addCard'),'addImage'],null,
      ['合成对象…',trigger('mixOpen'),'layers'],['工程设置…',trigger('mixCfg'),'settings']],
    序列:[['播放 / 暂停',trigger('play'),'play','Space'],['上一帧',trigger('stepL'),'stepL',','],['下一帧',trigger('stepR'),'stepR','.'],null,
      ['设置入点',trigger('inPt'),'in','I'],['设置出点',trigger('outPt'),'out','O'],['清除入点和出点',trigger('clearPt'),'clear'],['循环选区',trigger('loopPt'),'repeat'],null,
      ['管理章节…',trigger('mixMarks'),'flag'],['全览时间轴',trigger('whole'),'fit'],['显示 / 隐藏缩略图',trigger('filmstrip'),'film']],
    视图:[['场景编辑',()=>find('.sceneTab').click(),'pointer'],['成片预览',()=>find('.sceneTab+.sceneTab').click(),'monitor'],['适应画布',trigger('fitCanvas'),'fit'],['全屏预览',trigger('full'),'full','F'],null,
      ['切换左侧面板',trigger('leftPanel'),'panel','Ctrl+B'],['切换右侧面板',trigger('rightPanel'),'panelRight','Ctrl+Alt+B'],['重置工作区',resetLayout,'reset']],
    窗口:[['命令面板…',openPalette,'search','Ctrl+Shift+P'],null,
      ...Object.entries({assets:'素材库',hierarchy:'层级',subs:'字幕列表',properties:'属性',looks:'字幕样式',motion:'Motion 脚本'}).map(([tab,name])=>[name,()=>selectTab(tab)]),null,
      ['本机 API…',trigger('hub'),'status']]
  }
  const commands=Object.entries(menus).flatMap(([category,rows])=>rows.filter(Boolean).map(row=>({category,row})))
  for(const tool of document.querySelectorAll('#toolRail [data-tool]')){
    commands.push({category:'画布',row:[tool.getAttribute('aria-label'),()=>tool.click(),tool.dataset.icon,tool.dataset.key]})
  }
  function closeMenu(restore=false){
    if(!current)return
    current.setAttribute('aria-expanded','false');popup.hidden=true
    if(restore)current.focus()
    current=null
  }
  function commandButton([label,run,glyph,key],category){
    const b=document.createElement('button')
    b.type='button';b.tabIndex=-1
    b.onpointermove=()=>{if(category&&b!==matches.children[index])highlight([...matches.children].indexOf(b))}
    if(!category)b.setAttribute('role','menuitem')
    b.append(glyph?icon(glyph):document.createElement('i'))
    if(category){const group=document.createElement('small');group.textContent=category;b.append(group)}
    b.append(label)
    if(key){const code=document.createElement('kbd');code.textContent=key;b.append(code)}
    b.onclick=()=>{closeMenu();if(palette.open)palette.close();run()}
    return b
  }
  function openMenu(button){
    closeMenu();current=button
    button.setAttribute('aria-expanded','true')
    popup.replaceChildren(...menus[button.textContent].map(row=>row?commandButton(row):document.createElement('hr')))
    popup.style.left=button.getBoundingClientRect().left+'px'
    popup.hidden=false
    button.focus()
  }
  for(const name of Object.keys(menus)){
    const button=document.createElement('button')
    button.textContent=name;button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false')
    button.onclick=()=>current===button?closeMenu():openMenu(button)
    button.onmouseenter=()=>{if(current&&current!==button)openMenu(button)}
    bar.append(button)
  }
  document.addEventListener('pointerdown',e=>{if(!popup.contains(e.target)&&!bar.contains(e.target))closeMenu()},true)
  window.addEventListener('blur',()=>closeMenu())
  window.addEventListener('resize',()=>closeMenu())
  function highlight(i){
    const buttons=matches.children
    if(!buttons.length)return
    buttons[index]?.classList.remove('active')
    index=(i+buttons.length)%buttons.length
    buttons[index].classList.add('active');buttons[index].scrollIntoView({block:'nearest'})
  }
  function search(){
    const value=query.value.toLowerCase().trim()
    const rows=commands.filter(({category,row:[name,,,key]})=>(category+name+(key||'')).toLowerCase().includes(value))
    matches.replaceChildren(...rows.map(({category,row})=>commandButton(row,category)))
    if(rows.length)highlight(0);else matches.textContent='没有匹配的命令'
  }
  function openPalette(){closeMenu();palette.showModal();query.value='';query.focus();search()}
  iconButton(byId('openPalette'),'search','命令面板  Ctrl+Shift+P').onclick=openPalette
  query.oninput=search
  palette.onclick=e=>{if(e.target===palette)palette.close()}
  palette.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Enter'){e.preventDefault();matches.children[index]?.click()}
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();highlight(index+(e.key==='ArrowUp'?-1:1))}
  }
  // The legacy player handles the existing unmodified transport keys itself.
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]')||e.isComposing||e.defaultPrevented)return
    if(current){
      if(e.key==='Tab'){closeMenu();return}
      const items=[...popup.querySelectorAll('button')],i=items.indexOf(document.activeElement)
      if(e.key==='Escape')closeMenu(true)
      if(e.key==='ArrowDown')items[(i+1)%items.length].focus()
      if(e.key==='ArrowUp')items[i<=0?items.length-1:i-1].focus()
      if(e.key==='ArrowRight')openMenu(current.nextElementSibling||bar.firstElementChild)
      if(e.key==='ArrowLeft')openMenu(current.previousElementSibling||bar.lastElementChild)
      if(e.key==='Enter'||e.key===' ') (items[i]||items[0]).click()
    }else{
      if(e.target.closest('input,textarea,select,[contenteditable]')||e.metaKey)return
      const key=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.key.toUpperCase()
      const command=commands.find(({category,row})=>row[3]===key&&(category==='画布'||key.startsWith('Ctrl+')&&!['Ctrl+Z','Ctrl+Y'].includes(key)))
      if(!command)return
      if(!e.repeat)command.row[1]()
    }
    e.stopImmediatePropagation();e.preventDefault()
  },true)
}
