import { useEffect, useState } from 'react'

type Call = { time: number; operation: string; method: string; status: number; ms: number }
type Settings = { mode: string; recent: Call[] }
type Props = { api: string; tokenPath: string; notify: (msg: string) => void; folder: () => void }
export function Agent({ api, tokenPath, notify, folder }: Props) {
  const [settings, set] = useState<Settings>()
  const [busy, lock] = useState(false)
  const [error, report] = useState('')
  const [count, show] = useState(0)
  useEffect(() => {
    let active = true
    const abort = new AbortController()
    async function refresh() {
      if (document.hidden || busy) return
      try {
        const res = await fetch('/agent-settings', { signal: abort.signal })
        if (!res.ok) throw Error('无法读取本机授权')
        const x = await res.json()
        if (active) {
          set(x)
          report('')
        }
      } catch (e) {
        if (active) report((e as Error).message)
      }
    }
    fetch('/openapi.json', { signal: abort.signal })
      .then((r) => r.json())
      .then((d) =>
        show(Object.values(d.paths).reduce<number>((n, p) => n + Object.keys(p as object).length, 0)),
      )
      .catch(() => {})
    void refresh()
    const t = setInterval(refresh, 3000)
    return () => {
      active = false
      abort.abort()
      clearInterval(t)
    }
  }, [busy])
  async function save(mode: string) {
    if (busy || mode === settings?.mode) return
    lock(true)
    try {
      const r = await fetch('/agent-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      })
      if (!r.ok) throw Error('保存权限失败')
      set(await r.json())
      notify('已更新本机 Agent 权限')
    } catch (e) {
      notify((e as Error).message)
    } finally {
      lock(false)
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制到剪贴板')
    } catch {
      notify('无法访问剪贴板')
    }
  }
  return (
    <section className="agentControl details panel">
      <div>
        <h2>本机 API</h2>
        <small>OpenAPI 3.1　·　{count} 个操作</small>
      </div>
      <code>{api}</code>
      <footer>
        <a className="primary" href="/docs?studio">
          打开 Swagger UI
        </a>
        <button onClick={() => copy(location.origin + '/openapi.json')}>复制 OpenAPI 地址</button>
      </footer>
      <div>
        <h2>Agent 权限</h2>
        <div className="permissions">
          {[
            ['off', '关闭'],
            ['read', '只读'],
            ['edit', '读写'],
          ].map(([mode, text]) => (
            <button
              disabled={!settings || busy}
              aria-pressed={mode === settings?.mode}
              key={mode}
              onClick={() => save(mode)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <small>适用于本机令牌和 Swagger 调试。桌面剪辑不受影响。</small>
      <details>
        <summary>令牌位置与接入指南</summary>
        <code>{tokenPath}</code>
        <footer>
          <button
            onClick={() => copy('curl -H "Authorization: Bearer <本机令牌>" ' + api + '/projects')}
          >
            复制 cURL 示例
          </button>
          <button onClick={() => copy(location.origin + '/llms.txt')}>复制指南地址</button>
          <button onClick={folder}>打开文档目录</button>
        </footer>
      </details>
      <div>
        <h2>最近调用</h2>
        <small>本次启动 · 最多 100 条</small>
      </div>
      <div className="agentLog">
        {settings?.recent.length ? (
          settings.recent.map((r, i) => (
            <div key={i}>
              <time>{new Date(r.time).toLocaleTimeString('zh-CN', { hour12: false })}</time>
              <b>{r.method}</b>
              <span>{r.operation}</span>
              <em className={r.status >= 400 ? 'failed' : ''}>{r.status}</em>
              <small>{r.ms} ms</small>
            </div>
          ))
        ) : (
          <small>等待 Agent 调用</small>
        )}
      </div>
    </section>
  )
}
