import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { serve } from '../mcp/server.ts'
import { World } from '../mcp/world.ts'
import { runResident } from './resident.mjs'
import { exploration, ExploreWorld, localEnvironment } from './explore.mjs'

const mode = process.argv[2] ?? 'server'
const port = Number(process.env.TOWN_PORT ?? 4177)
if (!['server', 'pair', 'explore', 'watch', 'example'].includes(mode)) throw Error('Unknown mode')
const environment = localEnvironment(process.env.TOWN_ENVIRONMENT)
const trips = mode === 'explore' ? exploration(process.argv.slice(3), process.env) : undefined
if (!(port > 0 && port < 65536 && Number.isInteger(port))) throw Error('Invalid TOWN_PORT')
const file = new URL('../.town/last-run.json', import.meta.url)
const temp = new URL('../.town/last-run-' + process.pid + '.tmp', import.meta.url)
mkdirSync(new URL('../.town/', import.meta.url), { recursive: true, mode: 0o700 })
const replay =
  mode === 'example'
      ? await (await import('./example.mjs')).postcardExample(environment)
    : mode === 'watch'
      ? JSON.parse(readFileSync(file, 'utf8'))
      : undefined
const tokens =
  mode === 'pair' || trips
    ? [0, 1].map(() => randomBytes(32).toString('base64url'))
    : mode === 'server'
      ? [process.env.TOWN_TOKEN_A, process.env.TOWN_TOKEN_B]
      : undefined
if (tokens?.some((t) => !t))
  throw Error('请设置 TOWN_TOKEN_A 和 TOWN_TOKEN_B，或使用 pnpm town:pair 自动分配两份凭据。')
function permissions(slot) {
  const allowed = (process.env['TOWN_ALLOW_' + slot] ?? '').split(',').filter(Boolean)
  if (allowed.some((name) => !['move', 'say', 'board', 'publish', 'create'].includes(name)))
    throw Error('可选权限为 move,say,board,publish,create，用英文逗号分隔。')
  return ['town:visit', ...allowed.map((name) => 'town:' + name)]
}
const world = trips
  ? new ExploreWorld({ solo: trips[0].solo, environment })
  : mode === 'server'
    ? new World({ shared: true, grants: [permissions('A'), permissions('B')], environment })
    : mode === 'pair'
      ? new World({ shared: true, environment: environment ?? 'classic' })
      : undefined
let last = 0
const app = await serve({
  port,
  tokens,
  replay,
  world,
  onEvent(events) {
    if (events.length === last || replay) return
    for (const event of events.slice(last))
      console.log(new Date(event.ts).toLocaleTimeString(), event.name, event.kind, event.place)
    last = events.length
    try {
      writeFileSync(temp, JSON.stringify(events), { mode: 0o600 })
      renameSync(temp, file)
    } catch {
      console.error('未能保存本地回放，直播不受影响。')
    }
  },
})
const controller = new AbortController()
console.log('地图 ' + app.url + '/?live=1' + (replay ? '&replay=1' : ''))
if (mode === 'example') console.log('预写示例 · 查看成品 ' + app.url + '/?live=1&view=board')
if (!replay) console.log('共享首页 ' + app.url + '/ · 显示名字、位置和互动状态')
if (!replay) console.log('MCP ' + app.url + '/mcp')
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  controller.abort()
  await app.close()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
if (mode === 'pair' || trips) {
  const participants = trips?.length ?? tokens.length
  if (trips) {
    console.log(trips[0].solo
      ? '独行探索 · 仅观察和移动，行程与见闻会显示在本机地图和回放中。'
      : '双人探索 · 行程、见闻、公开发言与署名作品会显示在本机地图和回放中。')
  }
  const results = await Promise.all(
    tokens.slice(0, participants).map(async (token, slot) => {
      const ok = await runResident(slot, app.url, token, controller.signal, { trip: trips?.[slot] })
      app.world.revoke(slot)
      return ok
    }),
  )
  if (!results.every(Boolean) || !app.world.residents.slice(0, participants).every((r) => r.visit)) {
    console.error('会话未完整结束。请检查本机的 Codex CLI 和登录状态。')
    if (!app.world.events.length) await stop()
    process.exitCode = 1
  }
  if (app.world.events.length) console.log('回看 ' + app.url + '/?live=1&replay=1')
}
