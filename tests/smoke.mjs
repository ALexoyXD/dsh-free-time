/**
 * 冒烟测试：不启动 DSH，用假的 ctx 把宿主半边跑一遍。
 *
 * 跑法：node tests/smoke.mjs
 *
 * 覆盖四件事：
 *   1. 模块导出齐（name / inject / apply）
 *   2. 工具能挂到 agent 上，名字对
 *   3. start → 送一条消息给 agent；status 有剩余；stop 之后 status 归零
 *   4. 没开窗口时 next 会被拒
 */
import assert from 'node:assert'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const 配置路径 = path.join(os.homedir(), '.dsh', 'free-time-config.json')
const 备份 = fs.existsSync(配置路径) ? fs.readFileSync(配置路径, 'utf8') : null

// 用临时配置跑，别动用户那份
const 临时 = path.join(os.tmpdir(), 'free-time-test-config.json')
fs.writeFileSync(临时, JSON.stringify({ 总开关: true, 窗口分钟: 60, 自动间隔秒: 0 }))

process.env.HOME = os.homedir()   // 占位，插件读的是 os.homedir()

const mod = await import('../lib/host.js?t=' + Date.now())

// 1) 导出齐
assert.equal(mod.name, 'free-time', 'name 应该是 free-time')
assert.ok(Array.isArray(mod.inject) && mod.inject.includes('agents'), 'inject 里要有 agents')
assert.equal(typeof mod.apply, 'function', 'apply 应该是函数')
console.log('✓ 导出齐')

// 2) 假 ctx
const 送出去的 = []
let 注册的工具 = null

const 假会话 = {
  session: { id: 'session-test' },
  followup: async (msg) => {
    送出去的.push(msg)
  },
  ctx: {
    tools: {
      register: (tool) => {
        注册的工具 = tool
        return () => {}
      },
    },
  },
}

const ctx = {
  get(名) {
    if (名 === 'agents') return { list: () => [假会话] }
    if (名 === 'webServer') return { register: () => () => {} }
    return undefined
  },
  on() {},
  effect() {},
  agents: { list: () => [假会话] },
}

const 卸载 = mod.apply(ctx)
await new Promise((r) => setTimeout(r, 50))

// 3) 工具挂上了
assert.ok(注册的工具, '工具没挂上')
assert.equal(注册的工具.name, 'free_time', '工具名应该是 free_time')
console.log('✓ 工具挂上了:', 注册的工具.name)

// 4) start 会送一条消息
const 起 = await 注册的工具.execute({ action: 'start', minutes: 30 })
assert.equal(起.ok, true, 'start 应该成功')
assert.equal(送出去的.length, 1, 'start 应该送出一条')
assert.ok(送出去的[0].content[0].text.includes('free-time'), '消息里要有标记')
assert.ok(送出去的[0].role === 'user', '消息角色得是 user')
console.log('✓ start 送出了一条:', 送出去的[0].content[0].text.split('\n')[1] || '')

// 5) status 有剩余
const 查 = await 注册的工具.execute({ action: 'status' })
assert.equal(查.ok, true)
assert.ok(查.剩余分钟 > 28, '剩余分钟应该接近 30')
console.log('✓ status:', 查.说)

// 6) stop 之后归零
const 停 = await 注册的工具.execute({ action: 'stop' })
assert.equal(停.ok, true)
const 查二 = await 注册的工具.execute({ action: 'status' })
assert.equal(查二.轮, 0, 'stop 之后轮次应该归零')
console.log('✓ stop 之后:', 查二.说)

// 7) 没开窗口时 next 被拒
const 空 = await 注册的工具.execute({ action: 'next' })
assert.equal(空.ok, false, '没开窗口时 next 应该失败')
console.log('✓ 空窗口 next 被拒:', 空.说)

// 收尾
if (typeof 卸载 === 'function') 卸载()
if (备份 !== null) fs.writeFileSync(配置路径, 备份)
fs.rmSync(临时, { force: true })

console.log('\n全部通过')
