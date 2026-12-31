import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Administration, loginValid } from '../cloud/admin.ts'
import { World } from '../mcp/world.ts'

const key = 'town_admin_' + 'x'.repeat(43)
const hash = createHash('sha256').update(key).digest('hex')
const request = (action, headers) => new Request('https://town.example/api/admin/' + action, {
  method: 'POST', headers,
})

test('管理员登录只接受独立密钥，刷新登录、更换密钥和超时均使原会话失效', t => {
  let now = 1
  t.mock.method(Date, 'now', () => now)
  const db = new Map()
  const store = { get: k => structuredClone(db.get(k)), put: (k, v) => db.set(k, structuredClone(v)) }
  const admin = new Administration(store, hash)
  const login = request('login', { Authorization: 'Bearer ' + key })
  assert.ok(loginValid(login, hash))
  for (const value of [hash, key.slice(1), key.replace('admin', 'res')]) {
    assert.equal(loginValid(request('login', { Authorization: 'Bearer ' + value }), hash), false)
  }
  const signIn = () => {
    const response = admin.handle(login)
    assert.match(response.headers.get('cache-control'), /no-store/)
    return request('status', { Cookie: response.headers.get('set-cookie').split(';')[0] })
  }
  const first = signIn()
  const second = signIn()
  assert.equal(admin.authenticated(first), false)
  assert.ok(new Administration(store, hash).authenticated(second))
  assert.equal(new Administration(store, '0'.repeat(64)).authenticated(second), false)
  const saved = JSON.stringify([...db.values()])
  assert.ok(!saved.includes(key) && !saved.includes('town_session_'))
  now += 30 * 60_000
  assert.equal(admin.authenticated(second), false)
})

test('管理席位只保存凭据摘要，重启后仍可使用，首次签发七天后统一失效', async t => {
  let now = 100_000
  t.mock.method(Date, 'now', () => now)
  const db = new Map()
  const store = { get: k => structuredClone(db.get(k)), put: (k, v) => db.set(k, structuredClone(v)) }
  const admin = new Administration(store, hash)
  const login = admin.handle(request('login', { Authorization: 'Bearer ' + key }))
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const issue = (slot, revision) => admin.handle(request('residents/' + slot + '/issue', { Cookie: cookie, 'If-Match': revision })).json()
  const a = await issue(0, (await login.json()).revision)
  now += 60_000
  const b = await issue(1, a.revision)
  assert.equal(a.purgeAt, b.purgeAt)
  assert.equal(a.purgeAt, 100_000 + 7 * 86400_000)
  assert.ok(!JSON.stringify([...db.values()]).includes('town_res_'))
  const restored = new Administration(store, hash)
  assert.equal(restored.slot(a.token), 0)
  assert.equal(restored.slot(b.token), 1)
  assert.equal(restored.slot(key), null)
  now = b.purgeAt
  assert.equal(restored.slot(a.token), null)
  assert.equal(restored.slot(b.token), null)
})

test('旧凭据兼容，按需签发并保留每位居民的编号、名字和独立凭据', async () => {
  const oldToken = 'town_res_' + 'a'.repeat(43)
  const oldSeat = { hash: createHash('sha256').update(oldToken).digest('hex'), issuedAt: Date.now() }
  const db = new Map([['registry', {
    seats: [oldSeat, null, null], revision: 'old', purgeAt: Date.now() + 86400_000,
  }]])
  const store = { get: k => structuredClone(db.get(k)), put: (k, v) => db.set(k, structuredClone(v)) }
  let admin = new Administration(store, hash)
  const login = admin.handle(request('login'))
  const cookie = login.headers.get('set-cookie').split(';')[0]
  let state = await login.json()
  const act = (action, name, revision = state.revision) =>
    admin.handle(request(action, { Cookie: cookie, 'If-Match': revision }), undefined, undefined, name)
  assert.equal(admin.slot(oldToken), 0)
  assert.equal(admin.shared, false)
  assert.equal(state.shared, false)
  assert.deepEqual(admin.names, ['阿木', '小夏', '墨墨'])
  for (const action of ['residents/3/issue', 'residents/01/issue', 'residents/-1/issue', 'residents/888888888888888888888/revoke']) {
    assert.equal(act(action).status, 404)
  }
  for (const name of ['<img>', '名\u202e字', 'a'.repeat(25), {}, null]) {
    assert.equal(act('add', name).status, 400)
  }
  assert.equal(act('add', ' 阿木 ').status, 422)
  const stale = state.revision
  state = await act('add', '  居民 5  ').json()
  assert.equal(state.seats[3].name, '居民 5')
  assert.equal(act('add', '新居民', stale).status, 409)
  const tokens = [state.token]
  for (let slot = 4; slot <= 100; slot++) {
    state = await act('add', '').json()
    assert.equal(state.issuedSlot, slot)
    tokens.push(state.token)
  }
  assert.equal(new Set(admin.names).size, 101)
  assert.equal(admin.names[4], '居民 6')
  admin = new Administration(store, hash)
  tokens.forEach((token, i) => assert.equal(admin.slot(token), i + 3))
  assert.equal(admin.slot(oldToken), 0)
  assert.equal(act('issue/100').status, 404)
  assert.equal(admin.slot(tokens.at(-1)), 100)
  const replaced = await act('residents/100/issue').json()
  assert.equal(admin.slot(tokens.at(-1)), null)
  assert.equal(admin.slot(replaced.token), 100)
  assert.equal(replaced.seats[100].name, state.seats[100].name)
  state = replaced
  state = await act('residents/100/revoke').json()
  assert.equal(admin.shared, false)
  assert.equal(admin.slot(replaced.token), null)
  assert.equal(admin.slot(tokens.at(-2)), 99)
  assert.equal(state.seats[100].state, 'revoked')
  assert.ok(!JSON.stringify([...db.values()]).includes('town_res_'))
})

test('所有人离镇后仍能添加居民，计时结束后不会因增员延长本轮', async t => {
  let now = 100_000
  t.mock.method(Date, 'now', () => now)
  const db = new Map()
  const admin = new Administration({ get: k => db.get(k), put: (k, v) => db.set(k, v) }, hash)
  const login = admin.handle(request('login'))
  const cookie = login.headers.get('set-cookie').split(';')[0]
  let world
  let state = await login.json()
  const act = action =>
    admin.handle(request(action, { Cookie: cookie, 'If-Match': state.revision }), world)
  for (const slot of admin.names.keys()) state = await act('residents/' + slot + '/issue').json()
  world = new World({ names: admin.names })
  for (const slot of admin.names.keys()) {
    const { visit_id } = await world.call(slot, 'enter_town', { request_id: crypto.randomUUID() })
    const left = await world.call(slot, 'leave_town', { visit_id, request_id: crypto.randomUUID() })
    assert.ok(left.ok)
  }
  state = await act('status').json()
  assert.equal(state.round, 'active')
  now = state.endsAt - 500
  const added = await act('add').json()
  assert.equal(added.endsAt, state.endsAt)
  assert.equal(world.residents[3].authority.validUntilMs, added.endsAt)
  now = state.endsAt
  state = await act('status').json()
  assert.equal(state.round, 'ended')
  assert.equal(act('add').status, 409)
  assert.equal(world.residents.length, 4)
})
