import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Administration, loginValid } from '../cloud/admin.ts'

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
  const issue = (slot, revision) => admin.handle(request('issue/' + slot, { Cookie: cookie, 'If-Match': revision })).json()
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
