import {icon} from './icons'
// Keep the original controls and their bindings, including imported project templates.
export function captionInspector() {
  const root = document.getElementById('looks')
  const get = id => root.querySelector('#' + id)
  const panel = get('presets').closest('.fx')
  const scope = get('scope'), color = get('color'), presets = get('presets')
  const controls = document.createElement('div')
  controls.className = 'captionControls'
  const make = (parent, tag, cls, text = '') => {
    const node = document.createElement(tag)
    node.className = cls
    node.textContent = text
    parent.append(node)
    return node
  }
  function action(parent,id,name,symbol) {
    const b=get(id)
    b.className='captionAction'
    b.replaceChildren(icon(symbol),name)
    parent.append(b)
    return b
  }
  function section(title,symbol) {
    const details=make(controls,'details','captionSection')
    details.open=true
    const summary=make(details,'summary','')
    summary.append(icon(symbol),title,icon('arrow'))
    return make(details,'div','captionFields')
  }
  function row(parent,label,id) {
    const r=make(parent,'div','captionField')
    make(r,'label','',label).htmlFor=id
    return r
  }
  const top=make(controls,'div','captionTools')
  const tabs=make(top,'div','captionScope')
  scope.hidden=true
  tabs.append(scope)
  for(const [i,label] of ['全片','当前句'].entries()) {
    const tab=make(tabs,'button','',label)
    tab.onclick=()=>{scope.selectedIndex=i;scope.dispatchEvent(new Event('change'))}
  }
  action(top,'reset','重置','reset').title='重置当前范围的字幕样式'
  const preview=make(controls,'div','captionPresets')
  const title=make(preview,'div','captionPresetTitle','样式预设')
  const active=make(title,'span','')
  preview.append(presets)
  for(const b of presets.children){
    const sample=b.querySelector('.sample')
    const name=b.textContent.replace(sample.textContent,'').trim()
    b.title=name
    b.setAttribute('aria-label',name)
    b.replaceChildren(sample)
  }
  const text=section('文字','type')
  const swatch=make(row(text,'字色','color'),'div','captionSwatch')
  swatch.append(color)
  const hex=make(swatch,'input','captionHex')
  hex.setAttribute('aria-label','十六进制字色')
  hex.spellcheck=false;hex.maxLength=7
  hex.onchange=()=>{
    const value=hex.value.trim().replace(/^#/,'')
    if(/^[0-9a-f]{6}$/i.test(value)){
      color.value='#'+value
      color.dispatchEvent(new Event('input'))
    }
    hex.value=color.value.toUpperCase()
  }
  const ranges=[]
  function slider(parent,label,id,outputId,unit) {
    const r=row(parent,label,id), range=get(id), output=get(outputId)
    const wrap=make(r,'div','captionSlider')
    wrap.append(range,output);output.hidden=true
    const value=make(wrap,'div','captionValue')
    const input=make(value,'input','')
    input.type='number';input.setAttribute('aria-label',label+'数值')
    for(const k of ['min','max','step'])input[k]=range[k]
    make(value,'span','',unit)
    input.onchange=()=>{
      if(Number.isFinite(input.valueAsNumber)){
        range.value=input.value
        range.dispatchEvent(new Event('input'))
      }
      input.value=range.value
    }
    ranges.push({range,input})
  }
  slider(text,'字号','size','sz','%')
  const placement=section('位置','move')
  slider(placement,'水平位置','posX','posOut','%')
  slider(placement,'底部距离','bottom','bt','%')
  const animation=section('动画','animation')
  for(const [id,label] of [['anim','入场'],['outFx','退场']]){
    const r=row(animation,label,id)
    r.append(get(id),icon('arrow'))
  }
  slider(animation,'退场时长','outMs','durationOut','ms')
  const actions=make(controls,'div','captionActions')
  action(actions,'tail','试看退场','exit')
  action(actions,'demo','试看整句','preview')
  for(const input of controls.querySelectorAll('.captionHex,.captionValue input'))input.onkeydown=e=>{
    if(e.key==='Enter')input.blur()
    if(e.key==='Escape'){input.value=input.defaultValue;input.blur()}
  }
  panel.replaceWith(controls)
  return function refresh(){
    for(const [i,b] of [...tabs.querySelectorAll('button')].entries()){
      b.setAttribute('aria-pressed',String(i===scope.selectedIndex))
      if(i)b.textContent=scope.selectedIndex===1?`第 ${idx+1} 句`:'当前句'
    }
    if(document.activeElement!==hex)hex.value=hex.defaultValue=color.value.toUpperCase()
    for(const [i,b] of [...presets.children].entries()){
      const on=i===(local()?fx(idx):data.base).preset
      b.setAttribute('aria-pressed',String(on))
      if(on)active.textContent=b.title
    }
    for(const {range,input} of ranges){
      const progress=(Number(range.value)-Number(range.min))/(Number(range.max)-Number(range.min))
      range.style.setProperty('--fill',progress*100+'%')
      input.disabled=range.disabled
      if(document.activeElement!==input)input.value=input.defaultValue=range.value
    }
    actions.firstElementChild.disabled=get('outMs').disabled
  }
}
