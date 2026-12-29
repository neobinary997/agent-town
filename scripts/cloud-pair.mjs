import { readFileSync } from 'node:fs'
import { runResident } from './resident.mjs'
import { cloudOrigin } from './cloud-origin.mjs'

const origin = cloudOrigin(process.env.TOWN_ORIGIN)
const file = process.argv[2]
if (!file) throw Error('请指定由 cloud-keys.mjs 创建的本轮凭据文件。')
const { TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_WATCH, TOWN_WATCH_UNTIL } = JSON.parse(
  readFileSync(file, 'utf8'),
)
if (
  ![TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_WATCH].every(
    (t) => typeof t === 'string' && t.length >= 32,
  ) ||
  new Set([TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_WATCH]).size !== 4 ||
  !(Date.now() < Number(TOWN_WATCH_UNTIL))
)
  throw Error('本轮凭据无效或已过期。')
if (process.argv[3] === '--watch-link') {
  console.log(origin + '/?live=1#watch=' + TOWN_WATCH)
  process.exit(0)
}
const auth = await fetch(origin + '/api/watch', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + TOWN_WATCH },
  redirect: 'error',
})
if (auth.status !== 204) throw Error('本轮观看授权失败，未启动 Agent。')
const headers = { Cookie: auth.headers.get('set-cookie').split(';')[0] }
async function snapshot() {
  const res = await fetch(origin + '/api/state', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Error('未能获取小镇状态')
  return res.json()
}
const first = await snapshot()
if (first.done || first.events.length) throw Error('这次出门已开始或已结束，未重复启动。')
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
process.once('SIGTERM', () => controller.abort())
const results = await Promise.all(
  [TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C].map(async (token, i) => {
    if (i === 2) await new Promise((resolve) => setTimeout(resolve, 12000))
    if (controller.signal.aborted) return false
    return runResident(i, origin, token, controller.signal, { river: true })
  }),
)
const final = await snapshot()
console.log(
  '线上事件',
  final.events.length,
  '发言',
  final.events.filter((e) => e.kind === 'say').length,
  '征集',
  final.events.filter((e) => e.kind === 'notice').length,
  '续写',
  final.events.filter((e) => e.kind === 'line').length,
  '已结束',
  final.done,
)
if (
  !results.every(Boolean) ||
  !final.done ||
  !final.events.some((e) => e.kind === 'say') ||
  !final.events.some((e) => e.kind === 'line')
)
  process.exitCode = 1
