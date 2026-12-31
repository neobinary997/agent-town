import { randomBytes, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const base = 'http://127.0.0.1:8797'
const { TOWN_ADMIN_KEY, TOWN_TOKEN_A, TOWN_WATCH } = process.env
const bearer = (token) => ({ Authorization: 'Bearer ' + token })
const client = new Client({ name: 'admin-smoke', version: '1' })
const newcomer = new Client({ name: 'admin-smoke', version: '1' })
let cookie
let stage = '管理端认证'

function check(ok) {
  if (!ok) throw Error('管理端断言失败')
}

async function request(path, headers, expected = 200, body) {
  const response = await fetch(base + path, {
    method: path.startsWith('/api/live') ? 'GET' : 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  check(response.status === expected)
  if (expected !== 200 || path.startsWith('/api/live')) {
    await response.body?.cancel()
    return
  }
  const status = await response.json()
  check(typeof status.revision === 'string' && status.revision.length > 0)
  check(status.seats.length >= 3 && status.seats.every((seat, slot) =>
    seat.slot === slot && typeof seat.name === 'string' &&
    (seat.issuedAt === null || Number.isFinite(seat.issuedAt))))
  if (path === '/api/admin/login') {
    const session = response.headers.get('set-cookie')
    check(/;\s*HttpOnly\b/i.test(session) && /;\s*Secure\b/i.test(session) && /;\s*SameSite=Strict\b/i.test(session))
    cookie = session.split(';')[0]
    check(/^[^=]+=.+/.test(cookie))
  }
  const issue = /^\/api\/admin\/residents\/(\d+)\/issue$/.exec(path)
  if (issue || path === '/api/admin/add') {
    const slot = issue ? Number(issue[1]) : status.seats.length - 1
    check(status.issuedSlot === slot && status.seats[slot].state === 'issued' && status.token)
  } else {
    check(!('token' in status) && !('issuedSlot' in status))
  }
  return status
}

const admin = (action, revision, expected, name = '') => request('/api/admin/' + action, {
  Origin: base,
  ...(cookie && { Cookie: cookie }),
  ...(revision && { 'If-Match': revision }),
  ...(action === 'add' && { 'Content-Type': 'application/json' }),
}, expected, action === 'add' ? JSON.stringify({ name }) : undefined)
const rejectMcp = (token) => request('/mcp', bearer(token), 401)

async function publicMap() {
  const res = await fetch(base + '/api/plaza', { signal: AbortSignal.timeout(5000) })
  check(res.ok && res.headers.get('content-type')?.includes('text/event-stream'))
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let frame = ''
  try {
    while (!frame.includes('\n\n')) {
      const { value, done } = await reader.read()
      check(!done)
      frame += value
    }
    const data = JSON.parse(frame.split('\n\n')[0].slice(6))
    check(!data.events && Array.isArray(data.agents))
    return data
  } finally {
    await reader.cancel()
  }
}

async function main() {
  check(TOWN_ADMIN_KEY && TOWN_TOKEN_A && TOWN_WATCH)
  await admin('status', null, 401)
  await request('/api/admin/login', bearer(TOWN_ADMIN_KEY), 403)
  await request('/api/live?managed=1', {}, 401)
  for (const token of [randomBytes(32).toString('base64url'), TOWN_TOKEN_A, TOWN_WATCH]) {
    await request('/api/admin/login', { Origin: base, ...bearer(token) }, 401)
  }
  await rejectMcp(TOWN_ADMIN_KEY)
  const initial = await request('/api/admin/login', { Origin: base, ...bearer(TOWN_ADMIN_KEY) })
  await request('/api/live?managed=1', { Cookie: cookie })
  await request('/api/live', { Cookie: cookie }, 401)
  await request('/api/admin/status', { Origin: 'http://localhost:8797', Cookie: cookie }, 403)
  check(initial.round === 'ready' && initial.endsAt === null && initial.purgeAt === null)
  check(initial.seats.length === 3 && initial.seats.every((seat) => seat.state === 'free'))

  stage = '席位签发与版本冲突'
  const first = await admin('residents/0/issue', initial.revision)
  check(first.token && first.seats[0].state === 'issued')
  await admin('residents/0/issue', initial.revision, 409)
  const second = await admin('residents/0/issue', first.revision)
  check(second.token && second.token !== first.token)
  await rejectMcp(first.token)
  const status = await admin('status')
  check(!JSON.stringify(status).includes(second.token))
  const beforeEntry = await admin('add', status.revision, 200, '新居民')
  check(beforeEntry.seats.length === 4 && beforeEntry.seats[3].name === '新居民')

  stage = 'MCP 连接与入镇计时'
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: bearer(second.token), redirect: 'error' },
  }))
  check((await client.listTools()).tools.length === 9)
  const ready = await admin('status')
  check(ready.shared && (await publicMap()).agents.length === 0)
  check(ready.round === 'ready' && ready.endsAt === null && ready.seats[0].state === 'issued')
  const entry = await client.callTool({ name: 'enter_town', arguments: { request_id: randomUUID() } })
  check(!entry.isError && entry.structuredContent?.ok)
  const active = await admin('status')
  check(active.round === 'active' && active.endsAt > Date.now() && active.seats[0].state === 'online')
  await admin('residents/0/issue', active.revision, 409)
  await admin('round', active.revision, 409)
  stage = '管理场次定位与权限隔离'
  const path = entry.structuredContent.watch_path
  check(/^\/residents\/r_[\w-]+$/.test(path))
  const lookup = await fetch(base + path, {
    headers: { Cookie: cookie + '; __Host-town-view=' + TOWN_WATCH },
    redirect: 'manual',
  })
  check(lookup.status === 302 && lookup.headers.get('location') === base + '/?live=1&managed=1&follow=0')
  const attempt = await client.callTool({ name: 'say', arguments: {
    request_id: randomUUID(), visit_id: entry.structuredContent.visit_id,
    place_id: 'square:fountain', text: second.token,
  }}).then(() => false, () => true)
  check(attempt)

  stage = '扩充席位与多位数重签'
  let added = active
  for (let slot = 4; slot <= 10; slot++) {
    added = await admin('add', added.revision)
    check(added.issuedSlot === slot && added.endsAt === active.endsAt && added.seats[0].state === 'online')
  }
  check(new Set(added.seats.map(s => s.name)).size === 11)
  // An old tab uses the last digit of the URL as the recipient. Reject before rotating.
  await admin('issue/10', added.revision, 404)
  const replacement = await admin('residents/10/issue', added.revision)
  check(replacement.token !== added.token && replacement.seats[10].name === added.seats[10].name)
  await rejectMcp(added.token)

  stage = '新增居民入镇与定位'
  await newcomer.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: bearer(replacement.token), redirect: 'error' },
  }))
  const joined = await newcomer.callTool({ name: 'enter_town', arguments: { request_id: randomUUID() } })
  const resident = joined.structuredContent
  const original = entry.structuredContent
  check(!joined.isError && resident?.ok && resident.resident_id !== original.resident_id)
  check(resident.visit_id !== original.visit_id && resident.place_id === original.place_id)
  const observe = async (sdk, visit) => {
    const result = await sdk.callTool({ name: 'observe', arguments: { visit_id: visit.visit_id } })
    check(!result.isError && result.structuredContent?.ok)
    return result.structuredContent.nearby
  }
  check((await observe(client, original)).some(p => p.resident_id === resident.resident_id))
  check((await observe(newcomer, resident)).some(p => p.resident_id === original.resident_id))
  check(resident.watch_path === '/residents/' + resident.resident_id)
  const follow = await fetch(base + resident.watch_path, { headers: { Cookie: cookie }, redirect: 'manual' })
  check(follow.status === 302 && follow.headers.get('location') === base + '/?live=1&managed=1&follow=10')
  const online = await admin('status')
  check(online.endsAt === active.endsAt && online.seats[10].state === 'online')

  stage = '匿名首页显示居民，隐藏原话与私人数据'
  const text = '仅供同地居民和授权观众查看'
  const said = await newcomer.callTool({ name: 'say', arguments: {
    visit_id: resident.visit_id, request_id: randomUUID(), place_id: resident.place_id, text,
  } })
  check(said.structuredContent?.ok)
  const map = await publicMap()
  check(map.agents.length === 2 && map.agents.some(p => p.slot === 10 && p.talking))
  const raw = JSON.stringify(map)
  check(![resident.visit_id, resident.resident_id, resident.cursor, replacement.token,
    text, said.structuredContent.event_id].some(secret => raw.includes(secret)))
  stage = '撤销与登出'
  const removed = await admin('residents/10/revoke', online.revision)
  check(removed.seats[10].state === 'revoked' && removed.seats[0].state === 'online')
  await rejectMcp(replacement.token)
  check((await publicMap()).agents.length === 1)
  check(!(await observe(client, original)).some(p => p.resident_id === resident.resident_id))
  const revoked = await admin('residents/0/revoke', removed.revision)
  check(revoked.seats[0].state === 'revoked')
  await rejectMcp(second.token)
  await admin('residents/0/issue', revoked.revision, 409)
  const fresh = await admin('round', revoked.revision)
  check(fresh.seats.length === 3 && (await publicMap()).agents.length === 0)
  await rejectMcp(beforeEntry.token)
  check(fresh.round === 'ready' && fresh.purgeAt === null && fresh.seats.every(s => s.state === 'free'))
  await rejectMcp(second.token)
  const unused = await admin('residents/0/issue', fresh.revision)
  await admin('round', unused.revision)
  await rejectMcp(unused.token)
  await admin('logout', null, 204)
  await admin('status', null, 401)
  await request('/api/live?managed=1', { Cookie: cookie }, 401)
  console.log('管理端联调通过 · 独立场次、席位签发与撤销、入镇计时、会话失效')
}

try {
  await main()
} catch {
  // SDK errors and response bodies may contain credentials.
  console.error('管理端联调失败 · ' + stage)
  process.exitCode = 1
} finally {
  await newcomer.close().catch(() => {})
  await client.close().catch(() => {})
}
