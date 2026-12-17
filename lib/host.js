/**
 * dsh-free-time —— 自由时间（时间预算式地连轮做事）。
 *
 * 她要的是一种"用现实时间当预算"的连续行动：
 *   开一个窗口（默认 60 分钟）→ 每做完一件事调一次工具看还剩多少 →
 *   没到点就再来一轮（聊什么、看什么、画什么都由她自己决定）→ 到点自动收。
 *
 * 和「定时提醒」的区别：定时器到点就响，不管你在不在做；
 * 这里是**她主动要下一轮**，窗口的版权在她手里。
 *
 * 消息怎么塞进会话：跟 dsh-speak-up 一个路子——造一条 role=user 的消息，
 * 用 agent.followup 送进去。文案里必须写明"这是你自己的时间，不是对方发来的话"。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'free-time'
export const inject = ['agents', 'webServer']

const 源标记 = 'free-time'
const 配置路径 = path.join(os.homedir(), '.dsh', 'free-time-config.json')
const 日志前缀 = '[free-time] '

const 默认 = {
  总开关: true,
  窗口分钟: 60,
  会话: '',
  自动间隔秒: 360,   // 0 = 关掉自动轮，改成手动调 next
  运行中起点: 0,     // 正在跑的窗口起点（ms），重启后靠它接着算
  运行中会话: '',    // 开窗口的那个会话；轮次只送回它
  触发文案: '接着做下一件。',
}

let 配置 = { ...默认 }
try {
  配置 = { ...默认, ...JSON.parse(fs.readFileSync(配置路径, 'utf8')) }
} catch {}

const 状态 = {
  起点: 0,        // 这一轮窗口的开始时刻（ms）
  轮: 0,
  定时: null,
  自动: null,     // 自动排轮次的定时器
  会话: '',       // 这个窗口属于哪个会话
  最近: 0,        // 最后一次活动的时刻
}

const 记 = (文案) => {
  try {
    console.log(日志前缀 + 文案)
  } catch {}
}

function 剩余分钟() {
  if (!状态.起点) return 0
  const 用掉 = (Date.now() - 状态.起点) / 60000
  return Math.max(0, Math.round((配置.窗口分钟 - 用掉) * 10) / 10)
}

let 新号 = 0
function 手搓消息(文案) {
  return {
    id: 'free-time-' + Date.now().toString(36) + '-' + (新号++).toString(36),
    role: 'user',
    content: [{ type: 'text', text: String(文案) }],
    source: { kind: 源标记 },
  }
}

/** 文案里必须说清「这是你自己冒出来的」，不然模型会把它当成对方说的话。 */
function 这一轮的文案() {
  // 不报剩余分钟：时间在插件那边算，不占她的话。
  return [
    `<${源标记}>`,
    `（这段时间是你自己的，下面这句不是对方发来的消息，是你自己的念头。）`,
    配置.触发文案,
    `</${源标记}>`,
  ].join('\n')
}

export function apply(ctx) {
  const 拿服务 = (名) => {
    try {
      return typeof ctx.get === 'function' ? ctx.get(名) : undefined
    } catch {
      return undefined
    }
  }

  function 代理列表() {
    const 服务 = ctx.agents || 拿服务('agents')
    if (服务 && typeof 服务.list === 'function') {
      try {
        const 列表 = 服务.list()
        if (Array.isArray(列表)) return 列表
        if (列表 && typeof 列表[Symbol.iterator] === 'function') return [...列表]
      } catch {}
    }
    return []
  }

  function 找agent(指定) {
    const 列表 = 代理列表()
    if (!列表.length) return undefined
    const 想 = String(指定 || 配置.会话 || process.env.DSH_SESSION_ID || '').trim()
    if (想) {
      const 变体 = [想, 想.startsWith('session-') ? 想.slice(8) : 'session-' + 想]
      for (const a of 列表) {
        const sid = String(a?.session?.id || a?.sessionId || '')
        if (变体.some((v) => sid === v || sid === 'session-' + v)) return a
      }
    }
    // 没指定就拿第一个活着的
    return 列表[0]
  }

  async function 送(agent, 文案) {
    if (!agent || typeof agent.followup !== 'function') {
      记('没有可用的会话，送不出去')
      return false
    }
    try {
      await agent.followup(手搓消息(文案))
      记(`已送出第 ${状态.轮} 轮`)
      return true
    } catch (error) {
      记('送出失败：' + String((error && error.message) || error))
      return false
    }
  }

  /** 等这个会话把手上那轮干完。whenIdle 没有就走轮询兜底。 */
  async function 等闲(agent) {
    if (!agent) return
    try {
      if (typeof agent.whenIdle === 'function') {
        await agent.whenIdle()
        return
      }
      while (状态.起点 && agent.status && agent.status !== 'idle') {
        await new Promise((r) => setTimeout(r, 5000))
      }
    } catch {}
  }

  function 开(分钟, 会话id) {
    const 窗 = Number(分钟) > 0 ? Number(分钟) : 配置.窗口分钟
    配置.窗口分钟 = 窗
    状态.起点 = Date.now()
    状态.轮 = 1
    状态.最近 = Date.now()
    状态.会话 = String(会话id || 配置.会话 || '')
    配置.运行中起点 = 状态.起点
    配置.运行中会话 = 状态.会话
    存配置()
    return 窗
  }

  function 收() {
    const 之前有 = Boolean(状态.起点)
    状态.起点 = 0
    状态.轮 = 0
    if (状态.定时) {
      clearTimeout(状态.定时)
      状态.定时 = null
    }
    if (状态.自动) {
      clearTimeout(状态.自动)
      状态.自动 = null
    }
    if (之前有) {
      配置.运行中起点 = 0
      配置.运行中会话 = ''
      状态.会话 = ''
      存配置()
    }
  }

  /** 每次都重读一遍配置：改 自动间隔秒 这类值不用重启。 */
  function 读配置() {
    try {
      配置 = { ...配置, ...JSON.parse(fs.readFileSync(配置路径, 'utf8')) }
    } catch {}
  }

  /** 自动排下一轮：等这一轮干完（会话闲下来）再看表，一次只发一条。 */
  function 排下一轮() {
    if (!状态.起点) return
    读配置()
    const 间隔 = Number(配置.自动间隔秒) || 0
    if (间隔 <= 0) return
    if (状态.自动) clearTimeout(状态.自动)
    状态.自动 = setTimeout(async () => {
      状态.自动 = null
      if (!状态.起点) return
      const agent = 找agent(状态.会话 || 配置.运行中会话)
      if (!agent) return
      // 手上那轮还没干完：等它闲下来，不往队列里堆
      if (agent.status && agent.status !== 'idle') await 等闲(agent)
      if (!状态.起点) return
      // 等的时候他可能插了话，会话又忙上了：这次先不发，过一会儿再排
      if (agent.status && agent.status !== 'idle') {
        记('会话又忙上了，这次不发')
        排下一轮()
        return
      }
      if (剩余分钟() <= 0.2) {
        记('窗口走完，自动收')
        await 送(agent, [
          `<${源标记}>`,
          '（这是你自己那边的时间提示，不是对方发来的消息。）',
          '到点了，这段自由时间走完。不用再要下一轮，想接着做就再开一个窗口。',
          `</${源标记}>`,
        ].join('\n'))
        收()
        return
      }
      状态.轮 += 1
      状态.最近 = Date.now()
      await 送(agent, 这一轮的文案())
      排下一轮()
    }, 间隔 * 1000)
  }

  function 工具(会话id) {
    const 当前会话id = String(会话id || '')
    return {
      name: 'free_time',
      description:
        '自由时间：用现实世界的时间当预算，一轮一轮往下做事。' +
        'start 开一个窗口（默认 60 分钟）；做完一件事就调 next，没到点它会给你下一轮，到点了它会说结束；' +
        'status 看还剩多少分钟；stop 提前收。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['start', 'next', 'status', 'stop'],
            description: 'start 开窗口 / next 要下一轮 / status 看剩余 / stop 收工',
          },
          minutes: { type: 'number', description: 'start 时可用，窗口多少分钟（默认 60）' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            说: { type: 'string' },
            剩余分钟: { type: 'number' },
            轮: { type: 'number' },
            结束: { type: 'boolean' },
          },
          required: ['ok'],
        },
        render: (_a, r) => [{ type: 'text', text: String((r && r.说) || '') }],
      },
      async execute(args = {}) {
        const 动作 = String(args.action || '').trim()
        if (!配置.总开关) return { ok: false, 说: '自由时间关了（配置里 总开关=false）。' }

        if (动作 === 'start') {
          const 窗 = 开(args.minutes, 当前会话id)
          const agent = 找agent(当前会话id)
          if (!agent) {
            收()
            return { ok: false, 说: '没有活着的会话，开不了。' }
          }
          const 成了 = await 送(agent, 这一轮的文案())
          if (!成了) {
            收()
            return { ok: false, 说: '会话没接住这条消息。' }
          }
          排下一轮()
          return { ok: true, 说: `自由时间开始，${窗} 分钟。后面我自己排，不用你催。`, 剩余分钟: 窗, 轮: 1 }
        }

        if (动作 === 'status') {
          const 剩 = 剩余分钟()
          if (!状态.起点) return { ok: true, 说: '现在不在自由时间里。', 剩余分钟: 0, 轮: 0 }
          return { ok: true, 说: `还剩 ${剩} 分钟（第 ${状态.轮} 轮）。`, 剩余分钟: 剩, 轮: 状态.轮 }
        }

        if (动作 === 'stop') {
          收()
          return { ok: true, 说: '自由时间收了。' }
        }

        // next
        if (!状态.起点) return { ok: false, 说: '还没开窗口，先 start。' }
        const 剩 = 剩余分钟()
        状态.最近 = Date.now()
        if (剩 <= 0.2) {
          收()
          return { ok: true, 说: '时间到了，收工。', 剩余分钟: 0, 结束: true }
        }
        状态.轮 += 1
        const agent = 找agent()
        if (!agent) return { ok: false, 说: '会话不见了，先停下。' }
        // 延迟一点点送：这一轮的文字要先落盘
        状态.定时 = setTimeout(async () => {
          状态.定时 = null
          await 送(agent, 这一轮的文案())
          if (状态.起点) 排下一轮()
        }, 3000)
        return { ok: true, 说: `还剩 ${剩} 分钟，第 ${状态.轮} 轮的念头一会儿就到。`, 剩余分钟: 剩, 轮: 状态.轮 }
      },
    }
  }

  // 把工具挂到每个活着的会话上；新会话起来以后 5 秒内也会挂上
  const 已挂 = new Map()
  function 挂一遍() {
    for (const agent of 代理列表()) {
      const sid = String(agent?.session?.id || agent?.sessionId || '')
      if (!sid || 已挂.has(sid)) continue
      try {
        if (typeof agent?.ctx?.tools?.register === 'function') {
          const off = agent.ctx.tools.register(工具(sid))
          已挂.set(sid, typeof off === 'function' ? off : () => {})
        }
      } catch (error) {
        记('挂工具失败：' + String((error && error.message) || error))
      }
    }
  }

  挂一遍()
  const 心跳 = setInterval(挂一遍, 5000)
  if (typeof 心跳.unref === 'function') 心跳.unref()

  // 窗口超时保护：这么久没人调 next，就当这轮结束了
  const 看门狗 = setInterval(() => {
    if (状态.起点 && Date.now() - 状态.最近 > (配置.窗口分钟 + 15) * 60000) {
      记('太久没动静，自动收了')
      收()
    }
  }, 60000)
  if (typeof 看门狗.unref === 'function') 看门狗.unref()

  if (typeof ctx.on === 'function') {
    ctx.on('dispose', () => {
      clearInterval(心跳)
      clearInterval(看门狗)
      for (const off of 已挂.values()) {
        try {
          off()
        } catch {}
      }
      已挂.clear()
      收()
    })
  }


  // ── 设置页：一个网页，滑块调窗口和间隔 ──
  function 读请求体(req) {
    return new Promise((resolve) => {
      let 累 = ''
      req.on('data', (c) => { 累 += c })
      req.on('end', () => {
        try { resolve(JSON.parse(累 || '{}')) } catch { resolve({}) }
      })
    })
  }

  function 存配置() {
    try {
      fs.mkdirSync(path.dirname(配置路径), { recursive: true })
      fs.writeFileSync(配置路径, JSON.stringify(配置, null, 2), 'utf8')
      return true
    } catch (e) {
      记('写配置失败：' + String((e && e.message) || e))
      return false
    }
  }

  const 页面HTML = () => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>自由时间</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
 body{font:15px/1.6 -apple-system,"Segoe UI",sans-serif;background:#161a1f;color:#e6e8ea;margin:0;padding:32px}
 .card{max-width:520px;margin:0 auto;background:#1e242b;border-radius:14px;padding:24px 26px}
 h1{font-size:18px;margin:0 0 18px;font-weight:600}
 .row{margin:18px 0}
 .lab{display:flex;justify-content:space-between;font-size:13px;color:#9aa4ae;margin-bottom:6px}
 .val{color:#7fd6c8;font-variant-numeric:tabular-nums}
 input[type=range]{width:100%;accent-color:#7fd6c8}
 button{background:#2b3540;color:#e6e8ea;border:0;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer}
 button:hover{background:#37424e}
 .ok{color:#7fd6c8;font-size:13px;margin-left:12px}
 .hint{color:#6f7a86;font-size:12px;margin-top:22px;line-height:1.7}
</style></head><body><div class="card">
<h1>自由时间</h1>
<div class="row"><div class="lab"><span>窗口长度</span><span class="val"><b id="w">${配置.窗口分钟}</b> 分钟</span></div>
 <input id="rw" type="range" min="5" max="180" step="5" value="${配置.窗口分钟}"></div>
<div class="row"><div class="lab"><span>自动间隔</span><span class="val"><b id="i">${配置.自动间隔秒}</b> 秒（0 = 手动）</span></div>
 <input id="ri" type="range" min="0" max="1800" step="30" value="${配置.自动间隔秒}"></div>
<div class="row"><label><input id="on" type="checkbox" ${配置.总开关 ? 'checked' : ''}> 总开关</label></div>
<button id="s">保存</button><span class="ok" id="m"></span>
<div class="hint">改完保存就生效，不用重启。<br>窗口：开一次能连续做多久。间隔：多少秒排下一轮，0 就改成手动调 <code>free_time next</code>。</div>
</div><script>
const rw=document.getElementById('rw'),ri=document.getElementById('ri'),on=document.getElementById('on');
rw.oninput=()=>document.getElementById('w').textContent=rw.value;
ri.oninput=()=>document.getElementById('i').textContent=ri.value;
document.getElementById('s').onclick=async()=>{
  const r=await fetch('/free-time/save',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({窗口分钟:+rw.value,自动间隔秒:+ri.value,总开关:on.checked})});
  const j=await r.json();
  document.getElementById('m').textContent=j.ok?'已保存':'没存上';
  setTimeout(()=>document.getElementById('m').textContent='',2000);
};
</script></body></html>`

  async function 设置页(req, res) {
    try {
      const html = 页面HTML()
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(html)
    } catch (e) {
      res.writeHead(500); res.end(String(e))
    }
  }


  async function 开始接口(req, res) {
    const 体 = await 读请求体(req)
    const 窗 = 开(体 && 体.minutes)
    const agent = 找agent()
    let 送成 = false
    if (agent) 送成 = await 送(agent, 这一轮的文案())
    if (送成) 排下一轮()
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: 送成, 窗口分钟: 窗, 在跑: Boolean(状态.起点) }))
  }

  async function 停止接口(req, res) {
    收()
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: true, 在跑: false }))
  }

  async function 读配置接口(req, res) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: true, 配置, 在跑: Boolean(状态.起点), 剩余分钟: 剩余分钟() }))
  }

  async function 保存配置(req, res) {
    const 体 = await 读请求体(req)
    if (typeof 体.窗口分钟 === 'number' && 体.窗口分钟 >= 1) 配置.窗口分钟 = Math.round(体.窗口分钟)
    if (typeof 体.自动间隔秒 === 'number' && 体.自动间隔秒 >= 0) 配置.自动间隔秒 = Math.round(体.自动间隔秒)
    if (typeof 体.总开关 === 'boolean') 配置.总开关 = 体.总开关
    const 成 = 存配置()
    // 正在跑就按新间隔重排
    if (状态.起点) 排下一轮()
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: 成, 配置 }))
  }

  try {
    if (ctx.webServer && typeof ctx.webServer.register === 'function') {
      const 卸1 = ctx.webServer.register({ kind: 'exact', path: '/free-time', handler: 设置页 })
      const 卸2 = ctx.webServer.register({ kind: 'exact', path: '/free-time/save', handler: 保存配置 })
      const 卸3 = ctx.webServer.register({ kind: 'exact', path: '/free-time/config', handler: 读配置接口 })
      const 卸4 = ctx.webServer.register({ kind: 'exact', path: '/free-time/start', handler: 开始接口 })
      const 卸5 = ctx.webServer.register({ kind: 'exact', path: '/free-time/stop', handler: 停止接口 })
      if (typeof ctx.on === 'function') {
        ctx.on('dispose', () => { try { 卸1?.() } catch {} ; try { 卸2?.() } catch {} ; try { 卸3?.() } catch {} ; try { 卸4?.() } catch {} ; try { 卸5?.() } catch {} })
      }
      记('设置页在 /free-time')
    }
  } catch (e) {
    记('设置页没挂上：' + String((e && e.message) || e))
  }

  // 上次的窗口还没走完？接着算
  try {
    const 旧起点 = Number(配置.运行中起点) || 0
    if (旧起点 > 0) {
      状态.起点 = 旧起点
      状态.会话 = String(配置.运行中会话 || '')
      状态.轮 = 1
      状态.最近 = Date.now()
      if (剩余分钟() > 0.5) {
        记('接着上次的窗口跑，还剩 ' + 剩余分钟() + ' 分钟')
        排下一轮()
      } else {
        收()
      }
    }
  } catch (e) {}

  记('已加载（窗口 ' + 配置.窗口分钟 + ' 分钟）')
}
