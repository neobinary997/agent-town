import { randomBytes, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const base = 'http://127.0.0.1:8797'
const { TOWN_ADMIN_KEY, TOWN_TOKEN_A, TOWN_WATCH } = process.env
const bearer = (token) => ({ Authorization: 'Bearer ' + token })
const client = new Client({ name: 'admin-smoke', version: '1' })
let cookie
let stage = '管理端认证'

function check(ok) {
  if (!ok) throw Error('管理端断言失败')
}

async function request(path, headers, expected = 200) {
  const response = await fetch(base + path, {
    method: path.startsWith('/api/live') ? 'GET' : 'POST',
    headers,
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
  check(status.seats.length === 3 && status.seats.every((seat, slot) =>
    seat.slot === slot && typeof seat.name === 'string' &&
    (seat.issuedAt === null || Number.isFinite(seat.issuedAt))))
  if (path === '/api/admin/login') {
    const session = response.headers.get('set-cookie')
    check(/;\s*HttpOnly\b/i.test(session) && /;\s*Secure\b/i.test(session) && /;\s*SameSite=Strict\b/i.test(session))
    cookie = session.split(';')[0]
    check(/^[^=]+=.+/.test(cookie))
  }
  if (path !== '/api/admin/issue/0') check(!('token' in status))
  return status
}

const admin = (action, revision, expected) => request('/api/admin/' + action, {
  Origin: base,
  ...(cookie && { Cookie: cookie }),
  ...(revision && { 'If-Match': revision }),
}, expected)
const rejectMcp = (token) => request('/mcp', bearer(token), 401)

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
  check(initial.seats.every((seat) => seat.state === 'free'))

  stage = '席位签发与版本冲突'
  const first = await admin('issue/0', initial.revision)
  check(first.token && first.seats[0].state === 'issued')
  await admin('issue/0', initial.revision, 409)
  const second = await admin('issue/0', first.revision)
  check(second.token && second.token !== first.token)
  await rejectMcp(first.token)
  const status = await admin('status')
  check(!JSON.stringify(status).includes(second.token))

  stage = 'MCP 连接与入镇计时'
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: bearer(second.token), redirect: 'error' },
  }))
  check((await client.listTools()).tools.length === 9)
  const ready = await admin('status')
  check(ready.round === 'ready' && ready.endsAt === null && ready.seats[0].state === 'issued')
  const entry = await client.callTool({ name: 'enter_town', arguments: { request_id: randomUUID() } })
  check(!entry.isError && entry.structuredContent?.ok)
  const active = await admin('status')
  check(active.round === 'active' && active.endsAt > Date.now() && active.seats[0].state === 'online')
  await admin('issue/0', active.revision, 409)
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

  stage = '撤销与登出'
  const revoked = await admin('revoke/0', active.revision)
  check(revoked.seats[0].state === 'revoked')
  await rejectMcp(second.token)
  await admin('issue/0', revoked.revision, 409)
  const fresh = await admin('round', revoked.revision)
  check(fresh.round === 'ready' && fresh.purgeAt === null && fresh.seats.every(s => s.state === 'free'))
  await rejectMcp(second.token)
  const unused = await admin('issue/0', fresh.revision)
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
  await client.close().catch(() => {})
}
