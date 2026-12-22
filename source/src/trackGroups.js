const groups = [
  ['motion','M','Motion','#644392'],
  ['video','V','视频','#22635c'],
  ['subtitle','T','字幕','#244f8b'],
  ['audio','A','音频','#27606f']
]

// Each header owns the original lane. Extra tracks keep their source indexes,
// so grouping never changes compositing order or saves a project revision.
export function trackGroups(container, tracks, open, refresh) {
  const labels=document.createElement('div')
  labels.id='trackLabels'
  container.append(labels)
  const expanded=new Set()
  const sections=groups.map(([type,letter,title,color])=>({
    type,letter,title,color,
    children:tracks.flatMap((track,index)=>track.type===type?[{track,index,type,color}]:[])
  }))
  const layout={sections,rows:[],hit:y=>layout.rows[Math.floor((y-27)/34)]}
  function add(entry,label,action){
    entry.y=29+34*layout.rows.length
    layout.rows.push(entry)
    const button=document.createElement('button')
    button.style.top=(entry.y-2)+'px'
    button.textContent=label
    button.onclick=action
    button.title=label
    labels.append(button)
    return button
  }
  function render(){
    labels.replaceChildren()
    layout.rows=[]
    for(const group of sections){
      const {type,title,children}=group
      group.expanded=expanded.has(type)
      const button=add(group,group.letter+'  '+title,()=>{
        if(group.expanded)expanded.delete(type)
        else expanded.add(type)
        render()
        labels.querySelector('[data-group="'+type+'"]').focus({preventScroll:true})
        refresh()
      })
      button.dataset.group=type
      button.disabled=!children.length
      button.setAttribute('aria-expanded',String(group.expanded))
      button.title=children.length?(group.expanded?'折叠':'展开')+title+' · '+children.length+' 条子轨':title+' · 暂无子轨'
      if(!group.expanded)continue
      for(const child of children){
        const t=child.track
        const sub=add(child,(t.locked?'🔒 ':t.hidden?'○ ':t.muted?'× ':'')+(t.name||t.id),()=>open(child.index))
        sub.dataset.track=t.id
        sub.title+=' · '+t.clips.length+' 个片段'
      }
    }
    const height=29+layout.rows.length*34
    container.style.overflowY=expanded.size?'auto':'hidden'
    for(const id of ['tracks','gpu','headLine'])document.getElementById(id).style.height=height+'px'
    document.body.style.gridTemplateRows=expanded.size?'54px minmax(310px,1fr) min('+Math.min(height+46,400)+'px,40vh)':''
    if(!expanded.size)container.scrollTop=0
  }
  render()
  return layout
}
