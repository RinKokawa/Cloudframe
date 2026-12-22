import { Agent } from './Agent'
import { useEffect, useRef, useState } from 'react'

type Entry = { id: number; time: number; actor: string; label: string; kind: string }
type Project = {
  id: string
  name: string
  duration: number
  fps: number
  cues: number
  updated: number
  hidden: boolean
  builtin: boolean
  offline: boolean
  video: string
  manifest?: string
  rev: number
}
type Meta = {
  status?: string
  favorite?: boolean
  entries: Entry[]
  cards: number | null
  layers: number
  historyBytes: number
}
type Home = {
  version: string
  api: string
  tokenPath: string
  dataDir: string
  bytes: number
  exportsTotal: number
  exports: { name: string; size: number; at: number }[]
}
type Data = { projects: Project[]; meta: Record<string, Meta>; home: Home; last: string }
const paths = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  folder: 'M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2Z',
  star: 'm12 2 3.1 6.4 7 .9-5.1 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5.1-5 7-.9Z',
  clock: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0 M12 7v5l4 2',
  bot: 'M12 7V3m-2 0h4M6 7h12a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2ZM9 12v2m6-2v2M1 12v3m22-3v3',
  disk: 'M2 14 6 4h12l4 10v5a1 1 0 01-1 1H3a1 1 0 01-1-1zM2 14h20M6 17h2m3 0h1',
  plus: 'M12 4v16M4 12h16',
  arrow: 'm9 5 7 7-7 7',
  play: 'M6 3v18l15-9Z',
  panel: 'M3 4h18v16H3z M9 4v16',
  list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  search: 'M17 10a7 7 0 11-14 0 7 7 0 1114 0m-2 5 6 6',
  film: 'M3 4h18v16H3Zm4 0v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4',
  pen: 'm4 16 12-12 4 4L8 20l-5 1zm10-10 4 4',
  update: 'M20 10A8 8 0 104 15m0 0a8 8 0 0014 2M20 4v6h-6',
  more: 'M4 12h.1m7.9 0h.1m7.9 0h.1',
  close: 'M6 6l12 12M6 18 18 6',
}
type IconName = keyof typeof paths
function Icon({ name, size = 18, fill = false }: { name: IconName; size?: number; fill?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'more' ? 4 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  )
}
const nav = {
  home: '工作台',
  folder: '全部工程',
  star: '收藏工程',
  clock: '最近打开',
  bot: 'Agent',
  disk: '本机与输出',
}
type Page = keyof typeof nav
const api = '/api/v1/projects/'
const actors: Record<string, string> = {
  agent: 'Agent',
  user: '我',
  system: '系统',
  external: '外部文件',
}
const url = (p: Project) => '/edit/' + encodeURIComponent(p.id)
const stored = (key: string) => localStorage.getItem('yf.projects.' + key)
const opened = (p: Project) => Number(localStorage.getItem('yf.open.' + p.id)) || 0
const pos = (p: Project) =>
  Math.min(p.duration, Math.max(0, Number(localStorage.getItem('cloudframe.' + p.id + '.1.pos') ?? localStorage.getItem('yunframe.' + p.id + '.1.pos')) || 0))
const time = (n: number) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
const date = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const size = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB'
const stages = ['未设置', '剪辑中', '校对中', '待导出', '已发布']
async function request<T = unknown>(path: string, body?: object): Promise<T> {
  const r = await fetch(
    path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const result = await r.json()
  if (!r.ok) throw Error(result.error || r.statusText)
  return result
}
function Frame({ p, hero = false }: { p: Project; hero?: boolean }) {
  const [failed, fail] = useState(false)
  return (
    <div className="frame">
      <Icon name="film" size={42} />
      {!failed && (!p.offline || !hero) && (
        <img
          alt=""
          loading={hero ? 'eager' : 'lazy'}
          src={api + p.id + '/thumbnail' + (hero ? '?t=' + pos(p).toFixed(3) : '')}
          onError={() => fail(true)}
        />
      )}
      {p.offline && <span className="offline">视频离线</span>}
    </div>
  )
}
function Activity({ data, agent = false }: { data: Data; agent?: boolean }) {
  const events = data.projects
    .flatMap((p) => (data.meta[p.id]?.entries || []).map((e) => ({ ...e, p })))
    .filter((e) => !agent || e.actor === 'agent')
    .sort((a, b) => b.time - a.time)
  return (
    <section className="activity panel">
      <h2>{agent ? 'Agent 最近修改' : '最近动态'}</h2>
      <div className="events">
        {events.map((e) => (
          <a
            key={e.p.id + ':' + e.id}
            href={url(e.p) + '?history=' + e.id}
            title={'查看历史 #' + e.id + ' · ' + e.label}
          >
            <i className={e.actor}>
              <Icon
                name={e.actor === 'agent' ? 'bot' : e.actor === 'user' ? 'pen' : 'clock'}
                size={16}
              />
            </i>
            <div>
              <strong>{e.label}</strong>
              <small>
                {actors[e.actor] || e.actor} · {e.p.name}
              </small>
            </div>
            <time>{date(e.time)}</time>
          </a>
        ))}
        {!events.length && <p>暂无修改记录</p>}
      </div>
    </section>
  )
}
function Resume({ p, m }: { p: Project; m: Meta }) {
  const t = pos(p)
  return (
    <a href={url(p)} className="resume panel" id="resume">
      <Frame p={p} hero />
      <div className="shade" />
      <span className="flag">
        <Icon name="clock" size={15} />
        上次编辑
      </span>
      <div className="caption">
        <h1>{p.name}</h1>
        <div className="facts">
          {p.cues.toLocaleString()} 条字幕{m?.cards != null && '　·　' + m.cards + ' 张资料卡'}　·　
          {m?.layers || 0} 个动效图层
        </div>
        <div className="playline">
          <span className="primary">
            <Icon name="play" size={14} fill />
            继续剪辑
          </span>
          <div className="position">
            <div>
              {time(t)} <span>/ {time(p.duration)}</span>
            </div>
            <progress value={t} max={p.duration} />
          </div>
        </div>
      </div>
    </a>
  )
}
type Action = 'info' | 'rename' | 'delete' | 'status'
type Selection = { p: Project; action: Action }
function Manager({
  selection: { p, action },
  meta,
  close,
  submit,
}: {
  selection: Selection
  meta?: Meta
  close: () => void
  submit: (op: string, body: object) => Promise<void>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [value, set] = useState(
    action === 'rename' ? p.name : action === 'status' ? meta?.status || '' : '',
  )
  const [error, report] = useState('')
  const [busy, lock] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const label = {
    info: '工程信息',
    rename: '重命名',
    delete: p.builtin ? '从列表移除' : '永久删除工程',
    status: '工程状态',
  }[action]
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          if (action === 'info') return close()
          lock(true)
          try {
            await submit(
              action === 'status' ? 'organize' : action,
              { rename: { name: value }, status: { status: value.trim() }, delete: {} }[action],
            )
            close()
          } catch (e) {
            report((e as Error).message)
            lock(false)
          }
        }}
      >
        <h2>{label}</h2>
        {action !== 'rename' && <p>{p.name}</p>}
        {action === 'info' ? (
          <dl>
            {Object.entries({
              工程文件: p.manifest || '旧版工程',
              '工程 ID': p.id,
              原片: p.video,
              时长: time(p.duration),
              帧率: +p.fps.toFixed(3) + ' fps',
              字幕: p.cues,
              剪辑版本: 'v' + p.rev,
              历史占用: size(meta?.historyBytes || 0),
              最后修改: date(p.updated * 1000),
            }).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : action === 'delete' && p.builtin ? (
          <p>保留原片、工程和历史，可在全部工程中恢复。</p>
        ) : (
          <>
            {action === 'delete' && (
              <p>编辑、历史、发布文案和缓存将永久删除，保留原片。请输入工程全名确认。</p>
            )}
            {action === 'status' && (
              <div className="options">
                {stages.map((s, i) => (
                  <button key={s} type="button" onClick={() => set(i ? s : '')}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            <input
              aria-label={label}
              autoFocus
              maxLength={action === 'status' ? 16 : action === 'rename' ? 80 : undefined}
              value={value}
              onChange={(e) => set(e.target.value)}
              placeholder={action === 'status' ? '也可输入自定义状态' : ''}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {action !== 'info' && (
            <button type="button" disabled={busy} onClick={close}>
              取消
            </button>
          )}
          <button
            className={action === 'delete' ? 'danger' : 'primary'}
            disabled={
              busy ||
              (action === 'delete' && !p.builtin && value !== p.name) ||
              (action === 'rename' && !value.trim())
            }
          >
            {action === 'info' ? '关闭' : action === 'delete' ? label : '保存'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

function usePreference(key: string, initial: string) {
  const [v, set] = useState(stored(key) || initial)
  return [
    v,
    (x: string) => {
      set(x)
      localStorage.setItem('yf.projects.' + key, x)
    },
  ] as const
}
function current(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(nav, hash) ? (hash as Page) : 'home'
}
export function Dashboard() {
  const [data, put] = useState<Data>()
  const [page, show] = useState<Page>(current)
  const [query, search] = useState('')
  const [filter, stage] = useState('')
  const [view, layout] = usePreference('view', 'grid')
  const [sort, orderBy] = usePreference('sort', 'updated')
  const [order, direction] = usePreference('order', 'desc')
  const [rail, collapse] = usePreference('rail', 'full')
  const [selection, select] = useState<Selection>()
  const [menu, popup] = useState<{ p: Project; x: number; y: number }>()
  const [error, report] = useState('')
  const [busy, wait] = useState('')
  const [toast, say] = useState('')
  const sequence = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const timer = useRef(0)
  function notify(msg: string) {
    say(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => say(''), 3500)
  }
  async function load() {
    const seq = ++sequence.current
    try {
      const [projects, home, last, meta] = await Promise.all([
        request<Project[]>(api.slice(0, -1) + '?all=1'),
        request<Home>('/api/v1/home'),
        request<{ id: string }>('/api/v1/last'),
        request<Data['meta']>('/api/v1/dashboard'),
      ])
      if (seq === sequence.current) {
        put({ projects, home, last: last.id, meta })
        report('')
      }
    } catch (e) {
      if (seq === sequence.current) report((e as Error).message)
    }
  }
  useEffect(() => {
    const route = () => {
      show(current())
      search('')
      stage('')
      popup(undefined)
      window.scrollTo(0, 0)
    }
    const close = () => popup(undefined)
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        close()
        search('')
      }
      if (e.key === '/' && document.activeElement !== input.current) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    const tick = () => {
      if (!document.hidden) void load()
    }
    void load()
    const refresh = setInterval(tick, 30000)
    window.addEventListener('hashchange', route)
    window.addEventListener('focus', tick)
    window.addEventListener('keydown', key)
    window.addEventListener('click', close)
    window.addEventListener('scroll', close)
    window.addEventListener('resize', close)
    return () => {
      clearInterval(refresh)
      window.removeEventListener('hashchange', route)
      window.removeEventListener('focus', tick)
      window.removeEventListener('keydown', key)
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close)
      window.removeEventListener('resize', close)
    }
  }, [])
  async function act(path: string) {
    if (busy) return
    wait(path === '/import' ? '正在导入并分析波形…' : '正在打开…')
    try {
      const result = await request<{ id?: string }>(path, {})
      if (result.id) location.href = '/edit/' + encodeURIComponent(result.id)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      wait('')
    }
  }
  async function change(p: Project, op: string, body: object) {
    await request(api + p.id + '/' + op, body)
    await load()
  }
  function openMenu(e: React.MouseEvent, p: Project) {
    e.stopPropagation()
    e.preventDefault()
    popup({ p, x: Math.min(e.clientX, innerWidth - 180), y: Math.min(e.clientY, innerHeight - 210) })
  }
  if (!data)
    return (
      <div className="empty">
        {error || '正在打开工作台…'}
        {error && <button onClick={load}>重新加载</button>}
      </div>
    )
  const { home: h, projects, meta, last } = data
  const visible = projects.filter((p) => !p.hidden)
  const removed = projects.filter((p) => p.hidden)
  const recent = visible.find((p) => p.id === last)
  const expanded = rail !== 'mini'
  const dashboard = page === 'home'
  const library = page !== 'bot' && page !== 'disk'
  const list = visible.filter(
    (p) =>
      (page !== 'star' || meta[p.id]?.favorite) &&
      (page !== 'clock' || opened(p) || p === recent) &&
      (!filter || (meta[p.id]?.status || stages[0]) === filter) &&
      p.name.toLowerCase().includes(query.toLowerCase().trim()),
  )
  const byAccess = (p: Project) => (p === recent ? Number.MAX_SAFE_INTEGER : opened(p) || p.updated)
  list.sort((a, b) =>
    dashboard || page === 'clock'
      ? byAccess(b) - byAccess(a)
      : (order === 'asc' ? 1 : -1) *
        (sort === 'name'
          ? a.name.localeCompare(b.name, 'zh')
          : sort === 'duration'
            ? a.duration - b.duration
            : a.updated - b.updated),
  )
  const pages = Object.keys(nav) as Page[]
  return (
    <div className={'shell ' + rail}>
      <aside>
        <div className="brand">
          <svg width="39" height="35" viewBox="0 0 52 42">
            <defs>
              <linearGradient id="sky" x2=".7" y2="1">
                <stop stopColor="#53dcec" />
                <stop offset="1" stopColor="#2973ee" />
              </linearGradient>
            </defs>
            <path fill="url(#sky)" d="M13 38C-1 38-4 18 10 15C14-1 36 0 40 16C55 18 54 38 40 38Z" />
            <path stroke="white" strokeWidth="3" d="M12 24v3m6-8v12m6-17v19m6-13v10m6-6v3" />
            <path fill="#ffbc46" stroke="white" d="M43 0q0 8 8 9-8 0-8 9-1-8-9-9 8-1 9-9" />
          </svg>
          {expanded && (
            <>
              Cloudframe
            </>
          )}
        </div>
        <nav>
          {pages.map((k) => (
            <a key={k} href={'#' + k} title={nav[k]} aria-current={page === k ? 'page' : undefined}>
              <Icon name={k} />
              {expanded && (
                <>
                  {nav[k]}
                  {k === 'folder' && <small>{visible.length}</small>}
                </>
              )}
            </a>
          ))}
        </nav>
        <button
          className="collapse"
          title={expanded ? '收起导航' : '展开导航'}
          onClick={() => collapse(expanded ? 'mini' : 'full')}
        >
          <Icon name="panel" />
          {expanded && (
            <>
              收起导航<small>v{h.version}</small>
            </>
          )}
        </button>
      </aside>
      <main>
        <header>
          <h1>{nav[page]}</h1>
          <button className="icon" title="刷新工作台" onClick={load}>
            <Icon name="update" size={16} />
          </button>
          <a className="online" href="#bot">
            <i />
            {error ? '连接异常' : 'API ' + new URL(h.api).port}
          </a>
          <button id="openProject" disabled={!!busy} onClick={() => act('/open-project')}>
            <Icon name="folder" size={16} />
            打开工程
          </button>
          <button
            id="import"
            className="primary"
            disabled={!!busy}
            title="导入视频和可选 SRT 创建工程"
            onClick={() => act('/import')}
          >
            <Icon name="plus" size={17} />
            新建工程
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        {dashboard && (
          <div className="overview" id="home">
            {recent ? (
              <Resume p={recent} m={meta[recent.id]} />
            ) : (
              <div className="empty panel">
                <Icon name="film" size={36} />
                <h2>从一个视频开始</h2>
                <button onClick={() => act('/import')}>导入视频</button>
              </div>
            )}
            <Activity data={data} />
          </div>
        )}
        {library && (
          <>
            <div className="heading">
              <h2>{dashboard ? '最近工程' : list.length + ' 个工程'}</h2>
              <label className="search">
                <Icon name="search" size={16} />
                <input
                  ref={input}
                  id="search"
                  type="search"
                  aria-label="搜索工程"
                  placeholder="搜索工程　/"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {!dashboard && (
                <select aria-label="按状态筛选" value={filter} onChange={(e) => stage(e.target.value)}>
                  <option value="">全部状态</option>
                  {Array.from(
                    new Set([...stages, ...visible.map((p) => meta[p.id]?.status || stages[0])]),
                  ).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              )}
              {!dashboard && page !== 'clock' && (
                <>
                  <select
                    aria-label="排序"
                    id="sort"
                    value={sort}
                    onChange={(e) => orderBy(e.target.value)}
                  >
                    <option value="updated">最近修改</option>
                    <option value="name">工程名称</option>
                    <option value="duration">视频时长</option>
                  </select>
                  <button
                    title="切换排序方向"
                    onClick={() => direction(order === 'asc' ? 'desc' : 'asc')}
                  >
                    {order === 'asc' ? '↑' : '↓'}
                  </button>
                </>
              )}
              <div className="views">
                {['grid', 'rows'].map((v) => (
                  <button
                    key={v}
                    className="icon"
                    aria-pressed={view === v}
                    title={v === 'grid' ? '网格' : '列表'}
                    onClick={() => layout(v)}
                  >
                    <Icon name={v === 'grid' ? 'home' : 'list'} size={17} />
                  </button>
                ))}
              </div>
              {dashboard && (
                <a className="all" href="#folder">
                  查看全部
                  <Icon name="arrow" size={14} />
                </a>
              )}
            </div>
            <div id="list" className={view}>
              {list.slice(0, dashboard && !query ? 6 : undefined).map((p) => {
                const m = meta[p.id],
                  status = m?.status || stages[0]
                return (
                  <article className="card panel" key={p.id} onContextMenu={(e) => openMenu(e, p)}>
                    <a href={url(p)} className="thumb" aria-label={'打开 ' + p.name}>
                      <Frame p={p} />
                      <time>{time(p.duration)}</time>
                    </a>
                    <div className="meta">
                      <a href={url(p)} title={p.name}>
                        {p.name}
                      </a>
                      <small>
                        {date(p.updated * 1000)} 修改　·　{p.cues.toLocaleString()} 条字幕
                      </small>
                    </div>
                    <button
                      className={'state s' + stages.indexOf(status)}
                      title={'设置工程状态 · ' + status}
                      onClick={() => select({ p, action: 'status' })}
                    >
                      {status}
                    </button>
                    <button
                      className="favorite icon"
                      title={m?.favorite ? '取消收藏' : '收藏工程'}
                      aria-pressed={!!m?.favorite}
                      onClick={() =>
                        change(p, 'organize', { favorite: !m?.favorite }).catch((e) => notify(e.message))
                      }
                    >
                      <Icon name="star" fill={m?.favorite} />
                    </button>
                    <button className="more icon" title="工程菜单" onClick={(e) => openMenu(e, p)}>
                      <Icon name="more" size={17} />
                    </button>
                  </article>
                )
              })}
            </div>
            {!list.length && (
              <div className="empty">
                {query || filter
                  ? '没有匹配的工程'
                  : page === 'star'
                    ? '点击工程上的星标即可收藏'
                    : '暂无工程'}
                {(query || filter) && (
                  <button
                    onClick={() => {
                      search('')
                      stage('')
                    }}
                  >
                    清除筛选
                  </button>
                )}
              </div>
            )}
            {page === 'folder' && removed.length > 0 && (
              <section className="panel details">
                <h2>已从列表移除</h2>
                {removed.map((p) => (
                  <div key={p.id}>
                    {p.name}
                    <button onClick={() => change(p, 'restore', {}).catch((e) => notify(e.message))}>
                      恢复
                    </button>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
        {page === 'bot' && (
          <div className="tools">
            <Agent api={h.api} tokenPath={h.tokenPath} notify={notify} folder={() => act('/docs')} />
            <Activity data={data} agent />
          </div>
        )}
        {page === 'disk' && (
          <div className="tools">
            <section className="details panel">
              <h2>本机数据</h2>
              <p>数据目录</p>
              <code>{h.dataDir}</code>
              <p>工程编辑数据　{size(h.bytes)}</p>
              <p>
                可见工程历史　{size(visible.reduce((n, p) => n + (meta[p.id]?.historyBytes || 0), 0))}
              </p>
              <button onClick={() => act('/folder')}>打开数据目录</button>
            </section>
            <section className="details panel">
              <h2>最近输出 · 共 {h.exportsTotal} 个文件</h2>
              {h.exports.map((v, i) => (
                <div key={i}>
                  {v.name}
                  <small>
                    {size(v.size)} · {date(v.at * 1000)}
                  </small>
                </div>
              ))}
              <button onClick={() => act('/exports')}>打开上次工程的输出目录</button>
            </section>
          </div>
        )}
      </main>
      {menu && (
        <div role="menu" style={{ left: menu.x, top: menu.y }}>
          {(['info', 'status', 'rename', 'delete'] as Action[]).map((action) => (
            <button role="menuitem" key={action} onClick={() => select({ p: menu.p, action })}>
              {
                {
                  info: '工程信息',
                  status: '设置状态',
                  rename: '重命名',
                  delete: menu.p.builtin ? '从列表移除' : '删除工程',
                }[action]
              }
            </button>
          ))}
        </div>
      )}
      {selection && (
        <Manager
          selection={selection}
          meta={meta[selection.p.id]}
          close={() => select(undefined)}
          submit={(op, body) => change(selection.p, op, body)}
        />
      )}
      {(busy || toast) && <div role="status">{busy || toast}</div>}
    </div>
  )
}
