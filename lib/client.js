/**
 * dsh-free-time —— 浏览器半边（设置里的「自由时间」）
 *
 * 三个控件：窗口长度、自动间隔、总开关。保存走 /free-time/save。
 * 数据都在宿主那边，这里只负责好看的壳。
 */
window.__ModuleLoader__.load({
  id: 'dsh-free-time',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const API = '/free-time'

    const parse = async (r) => {
      const t = await r.text()
      try { return JSON.parse(t) } catch { throw new Error(`接口不是 JSON（HTTP ${r.status}）：${t.slice(0, 120)}`) }
    }
    const jget = async () => parse(await fetch(API + '/config', { credentials: 'same-origin' }))
    const jpost = async (path, body) => parse(await fetch(API + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    }))
    const jsave = async (body) => parse(await fetch(API + '/save', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    }))

    const CSS = `
      .ft { display:flex; flex-direction:column; gap:18px; padding:4px 2px 8px }
      .ft-row { display:flex; flex-direction:column; gap:8px }
      .ft-lab { display:flex; align-items:baseline; justify-content:space-between; font-size:13px; opacity:.75 }
      .ft-val { font-variant-numeric:tabular-nums; font-size:13px; opacity:.95 }
      .ft input[type=range] { width:100% }
      .ft-foot { display:flex; align-items:center; gap:12px }
      .ft-btn { border:0; border-radius:8px; padding:7px 16px; font-size:13px; cursor:pointer;
                background:rgba(127,214,200,.16); color:inherit }
      .ft-btn:hover { background:rgba(127,214,200,.26) }
      .ft-btn[disabled] { opacity:.5; cursor:default }
      .ft-msg { font-size:12px; opacity:.75 }
      .ft-hint { font-size:12px; opacity:.55; line-height:1.7 }
      .ft-chip { font-size:12px; opacity:.7; border:1px solid rgba(127,214,200,.35);
                 border-radius:999px; padding:1px 9px }
    `

    function Panel() {
      const [窗, set窗] = useState(60)
      const [隔, set隔] = useState(360)
      const [开, set开] = useState(true)
      const [在跑, set在跑] = useState(false)
      const [剩, set剩] = useState(0)
      const [msg, setMsg] = useState('')
      const [忙, set忙] = useState(false)
      const [载中, set载中] = useState(true)

      const 读 = useCallback(async () => {
        try {
          const j = await jget()
          if (j && j.配置) {
            set窗(j.配置.窗口分钟 ?? 60)
            set隔(j.配置.自动间隔秒 ?? 360)
            set开(j.配置.总开关 !== false)
          }
          set在跑(Boolean(j && j.在跑))
          set剩(Number((j && j.剩余分钟) || 0))
        } catch (e) {
          setMsg('读不到配置：' + String(e.message || e))
        } finally {
          set载中(false)
        }
      }, [])

      useEffect(() => { void 读() }, [读])

      const 启停 = async (path) => {
        set忙(true)
        try {
          const j = await jpost(path, {})
          setMsg(j && j.ok ? (path === '/start' ? '开起来了' : '收了') : '没成')
          await 读()
        } catch (e) {
          setMsg('失败：' + String(e.message || e))
        } finally {
          set忙(false)
          setTimeout(() => setMsg(''), 2500)
        }
      }

      const 存 = async () => {
        set忙(true)
        try {
          const j = await jsave({ 窗口分钟: 窗, 自动间隔秒: 隔, 总开关: 开 })
          setMsg(j && j.ok ? '已保存' : '没存上')
        } catch (e) {
          setMsg('保存失败：' + String(e.message || e))
        } finally {
          set忙(false)
          setTimeout(() => setMsg(''), 2500)
        }
      }

      return h('div', { className: 'ft' }, [
        h('div', { key: 'head', className: 'ft-lab', style: { fontSize: 14 } }, [
          h('span', { key: 'a' }, '自由时间'),
          h('span', { key: 'b', className: 'ft-chip' },
            在跑 ? `在跑 · 还剩 ${剩} 分钟` : '没在跑'),
        ]),

        h('div', { key: 'w', className: 'ft-row' }, [
          h('div', { key: 'l', className: 'ft-lab' }, [
            h('span', { key: 'x' }, '窗口长度'),
            h('span', { key: 'y', className: 'ft-val' }, `${窗} 分钟`),
          ]),
          h('input', {
            key: 'r', type: 'range', min: 5, max: 180, step: 5, value: 窗,
            onChange: (e) => set窗(Number(e.target.value)),
          }),
        ]),

        h('div', { key: 'i', className: 'ft-row' }, [
          h('div', { key: 'l', className: 'ft-lab' }, [
            h('span', { key: 'x' }, '自动间隔'),
            h('span', { key: 'y', className: 'ft-val' }, 隔 === 0 ? '0（手动）' : `${隔} 秒`),
          ]),
          h('input', {
            key: 'r', type: 'range', min: 0, max: 1800, step: 30, value: 隔,
            onChange: (e) => set隔(Number(e.target.value)),
          }),
        ]),

        h('label', { key: 'on', style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 } }, [
          h('input', {
            key: 'c', type: 'checkbox', checked: 开,
            onChange: (e) => set开(e.target.checked),
          }),
          h('span', { key: 's' }, '总开关'),
        ]),

        h('div', { key: 'foot', className: 'ft-foot' }, [
          h('button', { key: 'b', className: 'ft-btn', onClick: 存, disabled: 忙 || 载中 },
            '保存'),
          h('button', {
            key: 's', className: 'ft-btn',
            onClick: () => 启停('/start'),
            disabled: 忙 || 载中 || 在跑,
          }, '开始'),
          h('button', {
            key: 't', className: 'ft-btn',
            onClick: () => 启停('/stop'),
            disabled: 忙 || 载中 || !在跑,
          }, '停止'),
          h('span', { key: 'm', className: 'ft-msg' }, msg),
        ]),

        h('div', { key: 'hint', className: 'ft-hint' },
          '窗口：开一次能连续做多久。间隔：多少秒自己排下一轮，0 就改成手动。改完保存即时生效，不用重启。'),
      ])
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style')
        style.setAttribute('data-plugin-css', 'dsh-free-time')
        style.textContent = CSS
        document.head.appendChild(style)
        ctx.effect(() => () => style.remove(), 'dsh-free-time: 设置页样式')

        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) return
        slots.inject('settings.section', () => slots.register(
          { name: 'settings.section', id: 'free-time', order: 44, label: '自由时间' },
          () => h(Panel),
        ))
      },
    }
  },
})
