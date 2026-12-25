import {icon} from './icons'
export function mixer({ req, video, prepare, seek, notify, subtitlesVisible, setSubtitles }) {
  const el = (id) => document.getElementById(id)
  const dialog = document.createElement('dialog')
  dialog.id = 'mixEditor'
  dialog.innerHTML =
    '<div class="mixBar"><strong>时间轴设置</strong><button id="mixClose">关闭</button></div><div id="mixTabs"></div><div id="mixBody"></div><div class="mixBar"><span id="mixNote"></span><button id="mixSave" class="blue">应用修改</button></div>'
  document.body.append(dialog)
  let doc,
    view,
    assets,
    before,
    busy = false,
    page,
    selected = 0
  const body = el('mixBody'),
    tabs = el('mixTabs'),
    note = el('mixNote')
  const uid = () => crypto.randomUUID()
  function node(tag, parent, text = '', cls = '') {
    const e = document.createElement(tag)
    e.textContent = text
    e.className = cls
    parent.append(e)
    return e
  }
  const row = (parent) => node('div', parent, '', 'mixRow')
  function addButton(parent,title,action){
    const b=btn(parent,title,action)
    b.prepend(icon('plus'))
    return b
  }
  function btn(parent, title, action, active = false) {
    const b = node('button', parent, title, active ? 'picked' : '')
    b.onclick = action
    return b
  }
  function field(parent, label, obj, key, type = 'number', fallback = 0) {
    const wrap = node('label', parent, label)
    const f = node('input', wrap)
    f.type = type
    f.dataset.field = key
    if (type === 'number') f.step = 'any'
    const flag = type === 'checkbox'
    if (flag) f.checked = !!obj[key]
    else f.value = obj[key] ?? fallback
    f.oninput = () => {
      obj[key] = flag ? f.checked : type === 'number' ? f.valueAsNumber : f.value
    }
    return f
  }
  function state(on, msg = '') {
    busy = on
    note.textContent = msg
    tabs.inert = body.inert = el('mixSave').disabled = el('mixClose').disabled = on
  }
  const types = { video: '补充视频', audio: '音频', subtitle: '字幕', motion: 'Motion' }
  function addMarker() {
    const mark = { id: uid(), time: +video.currentTime.toFixed(3), title: '新章节', color: '#64bcff' }
    doc.chapters.push(mark)
    draw('chapters')
    const input = body.querySelectorAll('[data-field=title]')[doc.chapters.length - 1]
    input.focus()
    input.select()
  }
  function draw(which) {
    page = which
    tabs.replaceChildren()
    body.replaceChildren()
    for (const [k, title] of Object.entries({
      tracks: '合成对象',
      chapters: '章节标记',
      settings: '工程规格',
    }))
      btn(tabs, title, () => draw(k), page === k)
    if (page === 'settings') {
      const cfg = doc.settings
      field(row(body), '显示独立字幕轴（仅影响编辑界面）', view, 'subtitles', 'checkbox')
      const presets = row(body)
      for (const [title, w, h, f] of [
        ['1080p30', 1920, 1080, 30],
        ['1080p60', 1920, 1080, 60],
        ['4K60', 3840, 2160, 60],
        ['竖屏', 1080, 1920, 30],
        ['方形', 1080, 1080, 30],
      ]) {
        btn(presets, title, () => {
          Object.assign(cfg, { width: w, height: h, fps: { numerator: f, denominator: 1 } })
          draw(page)
        })
      }
      const r = row(body)
      field(r, '宽度', cfg, 'width')
      field(r, '高度', cfg, 'height')
      const f = row(body)
      field(f, '帧率分子', cfg.fps, 'numerator')
      field(f, '分母', cfg.fps, 'denominator')
      field(f, '采样率 Hz', cfg, 'sampleRate')
      const b = row(body)
      field(b, '背景色', doc, 'background', 'color')
      field(b, '隐藏主画面', doc, 'hideSource', 'checkbox')
      field(b, '主轨静音', doc, 'muteSource', 'checkbox')
      node(
        'p',
        body,
        '背景色用于片尾延长和留白。要用纯色替代黑色底片，请勾选隐藏主画面。导出默认跟随工程规格。',
      )
      return
    }
    if (page === 'chapters') {
      const top = row(body)
      addButton(top, '在播放头添加 · M', addMarker)
      btn(top, '复制章节目录', async () => {
        try {
          await navigator.clipboard.writeText(
            [...doc.chapters]
              .sort((a, b) => a.time - b.time)
              .map((m) => new Date(m.time * 1000).toISOString().slice(11, 19) + ' ' + m.title)
              .join('\n'),
          )
          note.textContent = '已复制'
        } catch {
          note.textContent = '复制失败'
        }
      })
      node('p', body, '按秒定位，应用时自动排序。章节会写入 MP4，旧工程的字幕索引章节仍保留。')
      doc.chapters.forEach((m, i) => {
        const r = row(body)
        field(r, '时间', m, 'time')
        field(r, '标题', m, 'title', 'text', '')
        field(r, '颜色', m, 'color', 'color', '#64bcff')
        btn(r, '定位', () => seek(m.time))
        btn(r, '删除', () => {
          doc.chapters.splice(i, 1)
          draw(page)
        })
      })
      return
    }
    const top = row(body)
    for (const [type, name] of Object.entries(types))
      addButton(top, name, () => {
        selected = doc.tracks.length
        doc.tracks.push({ type, name: name + ' ' + (selected + 1), id: uid(), clips: [] })
        draw(page)
      })
    btn(top, '导入素材', async () => {
      state(true, '正在导入…')
      try {
        await req('pick-media', {})
        assets = (await req('sequence')).assets
        draw(page)
        state(false)
      } catch (e) {
        state(false, e.message)
      }
    })
    const list = row(body)
    doc.tracks.forEach((t, i) =>
      btn(
        list,
        t.name || t.id,
        () => {
          selected = i
          draw(page)
        },
        i === selected,
      ),
    )
    const t = doc.tracks[selected]
    if (!t) {
      node('p', body, '选择对象类型，在播放头插入素材。补充视频归入 Motion，后添加的组显示在上层。')
      return
    }
    const r = row(body)
    field(r, '分组名', t, 'name', 'text', t.id)
    field(r, '隐藏', t, 'hidden', 'checkbox')
    const av = ['video', 'audio'].includes(t.type)
    if (av) field(r, '静音', t, 'muted', 'checkbox')
    field(r, '锁定', t, 'locked', 'checkbox').onchange = () => draw(page)
    if (t.locked) return
    for (const [title, step] of [
      ['前移', -1],
      ['后移', 1],
    ])
      btn(r, title, () => {
        if (doc.tracks[selected + step]) {
          doc.tracks.splice(selected, 1)
          selected += step
          doc.tracks.splice(selected, 0, t)
          draw(page)
        }
      })
    btn(r, '删除组', () => {
      if (t.clips.length && !confirm('删除此组及片段？应用后可从历史恢复。')) return
      doc.tracks.splice(selected, 1)
      selected = 0
      draw(page)
    })
    const insert = row(body)
    const options = assets.filter(
      (a) =>
        a.asset === '@source' ||
        a.asset.startsWith('Assets/Videos/') ||
        a.asset.startsWith(t.type === 'audio' ? 'Assets/Audio/' : 'Assets/Images/'),
    )
    const picker = av ? node('select', insert) : null
    if (av) for (const a of options) picker.add(new Option(a.name, a.asset))
    addButton(insert, av ? '插入片段' : '插入文字', () => {
      const c = { id: uid(), start: +video.currentTime.toFixed(3), duration: 3 }
      if (av) {
        const asset = options[picker.selectedIndex]
        if (!asset) return
        c.asset = asset.asset
        c.duration = asset.duration || 3
      } else c.text = '新文字'
      t.clips.push(c)
      draw(page)
      body.scrollTop = body.scrollHeight
    })
    node('p', body, '时间单位为秒。视频中心坐标和尺寸按 1920 × 1080 换算，音量 1 为原声。')
    t.clips.forEach((c, i) => {
      const group = node('section', body)
      const bar = row(group)
      node('strong', bar, i + 1 + ' · ' + (c.asset?.split('/').pop() || c.kind || types[t.type]))
      btn(bar, '定位', () => seek(c.start))
      btn(bar, '移除', () => {
        t.clips.splice(i, 1)
        draw(page)
      })
      const line = row(group)
      field(line, '开始', c, 'start')
      field(line, '时长', c, 'duration')
      if (av) {
        field(line, '素材入点', c, 'offset')
        field(line, '音量', c, 'volume', 'number', 1)
        field(line, '静音', c, 'muted', 'checkbox')
      }
      if (t.type === 'video') {
        const g = row(group)
        for (const [k, l, v] of [
          ['x', 'X', 960],
          ['y', 'Y', 540],
          ['width', '宽', 1920],
          ['height', '高', 1080],
        ])
          field(g, l, c, k, 'number', v)
      }
      if (!av && (!c.kind || c.kind === 'text')) {
        const s = (c.style ??= {})
        field(line, '内容', c, 'text', 'text', '')
        const g = row(group)
        field(g, 'X', s, 'x', 'number', 960)
        field(g, 'Y', s, 'y', 'number', t.type === 'subtitle' ? 930 : 540)
        field(g, '字号', s, 'size', 'number', 60)
        field(g, '字色', s, 'color', 'color', '#ffffff')
      }
    })
  }
  async function open(which = 'tracks', index = 0, add = false, focus = {}) {
    if (dialog.open) return
    dialog.showModal()
    tabs.replaceChildren()
    body.replaceChildren()
    state(true, '读取时间轴…')
    try {
      const rev = await prepare()
      doc = await req('timeline')
      if (doc.rev !== rev) throw Error('工程已更新，请重新打开')
      before = structuredClone(doc)
      assets = (await req('sequence')).assets
      view = {subtitles:subtitlesVisible()}
      selected = index
      if (focus.type) {
        selected = doc.tracks.findIndex(t => t.type === focus.type && !t.locked)
        if (selected < 0) {
          selected = doc.tracks.length
          doc.tracks.push({type:focus.type, name:types[focus.type], id:uid(), clips:[]})
        }
      }
      state(false)
      if (add) addMarker()
      else draw(which)
      if (focus.position != null) {
        const group = body.querySelectorAll('section')[focus.position]
        group?.scrollIntoView({block:'nearest'})
        group?.querySelector('input')?.focus({preventScroll:true})
      }
    } catch (e) {
      state(false, e.message)
      el('mixSave').disabled = true
    }
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  el('mixClose').onclick = () => dialog.close()
  el('mixSave').onclick = async () => {
    state(true, '正在保存并准备预览…')
    try {
      const payload = { rev: doc.rev }
      for (const key of ['tracks', 'chapters', 'settings', 'muteSource', 'hideSource', 'background'])
        if (JSON.stringify(doc[key]) !== JSON.stringify(before[key])) payload[key] = doc[key]
      if (view.subtitles !== subtitlesVisible()) {
        payload.rev = await setSubtitles(view.subtitles)
        doc.rev = payload.rev
      }
      if (Object.keys(payload).length === 1) {
        dialog.close()
        state(false)
        return
      }
      await req('batch', payload)
      sessionStorage.setItem('cf.mix.' + YF.id, String(video.currentTime))
      location.reload()
    } catch (e) {
      state(false, e.message)
    }
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        e.code === 'KeyM' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.repeat &&
        !e.target.closest('input,select,textarea,[contenteditable]') &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        open('chapters', 0, true)
      }
    },
    true,
  )
  return open
}
