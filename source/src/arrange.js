import {icon,iconButton} from './icons'
// UI for the source sequence and reusable Motion cards.
export function arrange({ req, video, getLayers, change, prepare, seek, notify, openMotion }) {
  const el = (id) => document.getElementById(id)
  const dialog = document.createElement('dialog')
  dialog.id = 'arrange'
  dialog.innerHTML =
    '<header><strong>素材与时间轴</strong><button id="arrClose">关闭</button></header><div class="arrTabs"><button id="mainMode">主视频</button><button id="cardMode">Motion 资料卡</button></div><section id="arrBody"></section><footer><span id="arrStatus"></span><button id="arrApply" class="blue">应用</button></footer>'
  document.body.append(dialog)
  const body = el('arrBody'),
    msg = el('arrStatus'),
    apply = el('arrApply')
  const make = (tag, text, parent = body) => {
    const node = document.createElement(tag)
    if (text != null) node.textContent = text
    parent.append(node)
    return node
  }
  const button = (parent, text, action) => {
    const b = make('button', text, parent)
    if(text==='上移'||text==='下移')iconButton(b,text==='上移'?'arrowUp':'arrowDown',text)
    if(text==='导入素材'||text==='新卡')b.prepend(icon('plus'))
    b.onclick = action
    return b
  }
  let mode,
    catalog,
    clips,
    selected,
    src,
    busy = false,
    currentRev
  function state(on, text = '') {
    busy = on
    msg.textContent = text
    dialog.querySelectorAll('button,input,select').forEach((b) => (b.disabled = on))
  }
  function field(parent, label, key, value, min, max, step = 0.01) {
    const row = make('label', label, parent)
    const n = make('input', null, row)
    n.id = 'arr-' + key
    n.type = 'number'
    n.min = min
    n.max = max
    n.step = step
    n.value = +Number(value).toFixed(3)
    return n
  }
  function init() {
    clips = structuredClone(
      catalog.clips ?? [{ asset: '@source', start: 0, end: catalog.assets[0].duration }],
    )
  }
  async function load(type, index = -1) {
    if (busy) return
    video.pause()
    if (!dialog.open) dialog.showModal()
    state(true, '读取素材…')
    try {
      await prepare()
      const next = await req('sequence')
      catalog = next
      currentRev = next.rev
      mode = type
      selected = index
      src = getLayers()[index]?.style?.asset
      init()
      draw()
      state(false)
    } catch (e) {
      state(false, e.message)
    }
  }
  function draw() {
    body.replaceChildren()
    const main = mode === 'main'
    el('mainMode').classList.toggle('picked', main)
    el('cardMode').classList.toggle('picked', !main)
    const bar = make('div')
    bar.className = 'arrRow'
    const picker = make('select', null, bar)
    picker.id = 'arrAsset'
    const items = catalog.assets.filter((a) => (!a.asset.startsWith('Assets/Audio/') && (main ? a.duration : a.asset !== '@source')))
    for (const a of items)
      picker.add(
        new Option(
          (a.asset === '@source' ? '原片 · ' : '') +
            a.name +
            (a.duration ? '  ' + a.duration.toFixed(2) + ' s' : ''),
          a.asset,
        ),
      )
    if (items.some((it) => it.asset === src)) picker.value = src
    button(bar, '导入素材', async () => {
      state(true, '选择本地视频或图片…')
      try {
        const out = await req('pick-media', {})
        if (out.relative) {
          if(out.relative.startsWith('Assets/Audio/')){state(false,'音频已导入，请从「对象」添加音频。');return}
          src = out.relative
          catalog = await req('sequence')
          if (!src.startsWith('Assets/Videos/') && main) {
            mode = 'card'
            selected = -1
          }
          draw()
        }
        state(false)
      } catch (e) {
        state(false, e.message)
      }
    }).id = 'arrPick'
    if (main) {
      apply.textContent = '生成并应用主轨'
      button(bar, '追加片段', () => {
        const item = items.find((x) => x.asset === picker.value)
        if (item) {
          src = item.asset
          clips.push({ asset: src, start: 0, end: item.duration })
          draw()
        }
      }).id = 'appendClip'
      make('p', '按列表顺序播放，入点和出点为素材秒数。原声跟随片段，字幕和叠加层保持原时间码。')
      const list = make('div')
      list.className = 'clipList'
      clips.forEach((c, i) => {
        const row = make('div', null, list)
        row.className = 'arrRow'
        const item = items.find((x) => x.asset === c.asset)
        make('b', i + 1 + '  ' + (item?.name ?? c.asset), row)
        for (const [key, label] of [
          ['start', '入点'],
          ['end', '出点'],
        ]) {
          const n = field(row, label, key + i, c[key], 0, item?.duration ?? 86400, 0.001)
          n.oninput = () => {
            c[key] = n.valueAsNumber
            total()
          }
        }
        for (const [label, d] of [
          ['上移', -1],
          ['下移', 1],
        ])
          button(row, label, () => {
            if (clips[i + d]) {
              clips.splice(i, 1)
              clips.splice(i + d, 0, c)
              draw()
            }
          })
        button(row, '移除', () => {
          clips.splice(i, 1)
          draw()
        })
      })
      const foot = make('div')
      foot.className = 'arrRow'
      const length = make('strong', '', foot)
      function total() {
        length.textContent =
          clips.length + ' 个片段 · ' + clips.reduce((s, x) => s + x.end - x.start, 0).toFixed(3) + ' 秒'
      }
      total()
      button(foot, '恢复原片', () => {
        clips = [{ asset: '@source', start: 0, end: catalog.assets[0].duration }]
        draw()
      })
      make('p', '应用时生成 1080p / 30 fps 播放缓存并清除导出选区。可通过工程历史恢复。')
      return
    }
    apply.textContent = selected < 0 ? '添加资料卡' : '保存资料卡'
    make('p', '视频资料卡静音播放，保留主轨原声。坐标以 1920 × 1080 画布中心点定位。')
    const cards = make('div')
    cards.className = 'arrRow cardList'
    button(cards, '新卡', () => {
      selected = -1
      draw()
    })
    getLayers().forEach((l, i) => {
      if (l.type === 'card' && l.manual) {
        const btn = button(
          cards,
          (l.style.title || l.style.asset.split('/').pop()) + ' · ' + l.start.toFixed(1) + 's',
          () => {
            src = l.style.asset
            selected = i
            seek(l.start)
            draw()
          },
        )
        if (i === selected) btn.classList.add('picked')
      }
    })
    if (!items.length) {
      make('p', '先导入图片或视频，或通过 Agent 添加到工程 Assets。')
      return
    }
    const layer = getLayers()[selected],
      p = layer?.style ?? {}
    const grid = make('div')
    grid.className = 'cardFields'
    const time = layer?.start ?? Math.min(video.currentTime, Math.max(0, video.duration - 0.1))
    const start = field(grid, '时间轴起点', 'start', time, 0, video.duration)
    const duration = field(
      grid,
      '持续秒数',
      'duration',
      layer ? layer.end - layer.start : Math.min(5, video.duration - time),
      0.08,
      video.duration,
    )
    const offset = field(grid, '素材起点', 'offset', p.offset ?? 0, 0, 86400)
    const x = field(grid, '中心 X', 'x', p.x ?? 320, 0, 1920),
      y = field(grid, '中心 Y', 'y', p.y ?? 520, 0, 1080)
    const w = field(grid, '宽度', 'width', p.width ?? 480, 1, 3840),
      h = field(grid, '高度', 'height', p.height ?? 480, 1, 2160)
    const title = make('input', null, make('label', '标题（可选）', grid))
    title.id = 'arr-title'
    title.value = p.title ?? ''
    const fit = make('select', null, make('label', '画面适配', grid))
    fit.id = 'arr-fit'
    fit.add(new Option('完整显示', 'contain'))
    fit.add(new Option('裁切填满', 'cover'))
    fit.value = p.fit ?? 'contain'
    const actions = make('div')
    actions.className = 'arrRow'
    button(actions, '全屏插入', () => {
      x.value = 960
      y.value = 540
      w.value = 1920
      h.value = 1080
      fit.value = 'cover'
    })
    button(actions, '左侧小窗', () => {
      x.value = 320
      y.value = 520
      w.value = 480
      h.value = 480
      fit.value = 'contain'
    })
    const fade = make('input', null, make('label', '淡入淡出 ', actions))
    fade.type = 'checkbox'
    fade.id = 'arrFade'
    fade.checked = !layer || !!p.fade
    const adjust = () => {
      const item = items.find((a) => a.asset === picker.value)
      offset.value = 0
      duration.value = Math.min(video.duration - Number(start.value), item?.duration ?? 5).toFixed(3)
    }
    picker.onchange = adjust
    if (!layer) adjust()
    if (layer)
      button(actions, '删除此卡', () => {
        change(getLayers().filter((_, i) => i !== selected))
        dialog.close()
      })
  }
  apply.onclick = async () => {
    try {
      if (!catalog || busy) return
      if (mode === 'main') {
        if (
          !clips.length ||
          clips.some((c) => !Number.isFinite(c.start + c.end) || c.start < 0 || c.end - c.start < 0.08)
        )
          throw Error('请检查片段的入点和出点')
        state(true, '生成主轨及波形中，请稍候…')
        const rev = await prepare()
        if (rev !== currentRev) throw Error('工程已更新，请重新打开面板')
        const reset =
          clips.length === 1 &&
          clips[0].asset === '@source' &&
          !clips[0].start &&
          clips[0].end === catalog.assets[0].duration
        await req('sequence', { rev, clips: reset ? null : clips })
        location.reload()
        return
      }
      const asset = el('arrAsset').value,
        item = catalog.assets.find((a) => a.asset === asset)
      if (!item || !el('arr-start')) throw Error('请先选择素材')
      if (selected < 0 && getLayers().length >= 300) throw Error('最多 300 个图层')
      const number = (k) => {
        const e = el('arr-' + k),
          n = e.valueAsNumber
        if (!Number.isFinite(n) || n < +e.min || n > +e.max + 0.001)
          throw Error('请检查' + e.parentElement.textContent)
        return n
      }
      const start = number('start'),
        d = number('duration'),
        offset = number('offset')
      if (start + d > video.duration + 0.01 || (item.duration && offset + d > item.duration + 0.01))
        throw Error('时间范围超出素材或主轨')
      const title = el('arr-title').value,
        fade = el('arrFade').checked,
        span = Math.min(0.25, d / 3)
      const style = {
        asset,
        title,
        offset,
        fit: el('arr-fit').value,
        x: number('x'),
        y: number('y'),
        width: number('width'),
        height: number('height'),
        fade,
        opacity: fade ? 0 : 1,
      }
      const frames = fade
        ? [
            { at: 0, sec: span, to: { opacity: 1 } },
            { at: d - span, sec: span, to: { opacity: 0 } },
          ]
        : []
      const list = [...getLayers()]
      const previous = list[selected]
      list[selected < 0 ? list.length : selected] = {
        ...previous,
        type: 'card',
        start,
        end: start + d,
        style: {...previous?.style, ...style},
        frames,
        manual: true,
      }
      change(list)
      dialog.close()
      seek(start + span)
    } catch (e) {
      state(false, e.message)
    }
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  el('arrClose').onclick = () => dialog.close()
  el('mainMode').onclick = () => load('main')
  el('cardMode').onclick = () => load('card')
  return load
}
