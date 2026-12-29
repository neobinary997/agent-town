import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { World } from '../mcp/world.ts'

const write = (args = {}) => ({ request_id: randomUUID(), ...args })
const restore = (world) =>
  new World({ now: world.now, snapshot: JSON.parse(JSON.stringify(world.snapshot())) })

test('临近管理场次清理时缩短入镇期限，清理时结束等待', async () => {
  let now = 100_000
  const expiresAt = now + 10_000
  const world = new World({ now: () => now, expiresAt, size: 3 })
  const { visit_id, cursor, expires_unix_ms } = await world.call(0, 'enter_town', write())
  assert.equal(expires_unix_ms, expiresAt)
  const recovered = restore(world)
  const waiting = recovered.call(0, 'wait_for_event', { visit_id, after: cursor, timeout_seconds: 30 })
  now = expiresAt
  recovered.tick()
  assert.equal((await waiting).code, 'VISIT_UNAVAILABLE')
  assert.equal(recovered.events.at(-1).kind, 'leave')
})

test('还原后保留授权、发言回执、冷却、额度和各自的事件游标', async () => {
  const world = new World({ now: () => 100_000, grants: [['town:visit', 'town:say'], ['town:visit']] })
  const a = await world.call(0, 'enter_town', write())
  const b = await world.call(1, 'enter_town', write())
  assert.equal(b.budget.speech_left, 0)
  const speech = { visit_id: a.visit_id, place_id: a.place_id, text: '你好' }
  const args = write(speech)
  const message = await world.call(0, 'say', args)
  const recovered = restore(world)
  assert.deepEqual(await recovered.call(0, 'say', args), message)
  assert.equal((await recovered.call(0, 'say', { ...args, text: '再见' })).code, 'REQUEST_CONFLICT')
  assert.equal((await recovered.call(0, 'say', write(speech))).code, 'RATE_LIMITED')
  assert.equal(recovered.events.length, 3)
  const view = await recovered.call(0, 'observe', { visit_id: a.visit_id })
  assert.deepEqual(view.budget, { actions_left: 19, speech_left: 14 })
  assert.deepEqual(view.destinations, [])
  const page = await recovered.call(1, 'wait_for_event', { visit_id: b.visit_id, after: b.cursor })
  assert.equal(page.events[0].event_id, message.event_id)
  assert.equal((await recovered.call(1, 'observe', { visit_id: a.visit_id })).code, 'VISIT_UNAVAILABLE')
  recovered.revoke(0)
  assert.equal((await restore(recovered).call(0, 'say', args)).code, 'VISIT_UNAVAILABLE')
})

test('重启后沿用行程和到期时间，丢弃旧等待回调，抵达事件只产生一次', async () => {
  let now = 100_000
  const world = new World({ now: () => now })
  assert.equal(world.nextWake(), null)
  const entry = await world.call(0, 'enter_town', write())
  const visit_id = entry.visit_id
  const move = write({ visit_id, place_id: 'square:bridge' })
  const trip = await world.call(0, 'move_to', move)
  const { cursor } = await world.call(0, 'observe', { visit_id })
  const args = { visit_id, after: cursor }
  const abort = new AbortController()
  const pending = world.call(0, 'wait_for_event', args, abort.signal)
  const snapshot = world.snapshot()
  assert.equal('wait' in snapshot.residents[0], false)
  abort.abort()
  await pending
  const recovered = new World({ now: world.now, snapshot })
  assert.deepEqual(await recovered.call(0, 'move_to', move), trip)
  assert.equal(recovered.nextWake(), trip.arrival_unix_ms)
  const waiting = recovered.call(0, 'wait_for_event', args)
  now = trip.arrival_unix_ms
  recovered.tick()
  recovered.tick()
  assert.equal((await waiting).events[0].kind, 'arrived')
  assert.equal(recovered.events.filter((e) => e.kind === 'arrive').length, 1)
  assert.equal(snapshot.events.length, 2)
  assert.equal(recovered.nextWake(), entry.expires_unix_ms)
  now = entry.expires_unix_ms
  const expired = restore(recovered)
  expired.tick()
  assert.equal(expired.nextWake(), null)
  assert.equal(expired.events.at(-1).kind, 'leave')
  assert.equal((await expired.call(0, 'observe', { visit_id })).code, 'VISIT_UNAVAILABLE')
})

test('还原读取频率限制和首次发言状态，保留已关闭的委托', async () => {
  const world = new World({ now: () => 100_000 })
  const entry = await world.call(0, 'enter_town', write())
  const visit_id = entry.visit_id
  for (let i = 0; i < 30; i++) await world.call(0, 'observe', { visit_id })
  const recovered = restore(world)
  assert.equal((await recovered.call(0, 'observe', { visit_id })).code, 'RATE_LIMITED')
  assert.ok((await recovered.call(0, 'say', write({ visit_id, place_id: entry.place_id, text: '你好' }))).ok)
  const leave = write({ visit_id })
  assert.ok((await recovered.call(0, 'leave_town', leave)).ended)
  const closed = restore(recovered)
  assert.equal(closed.nextWake(), null)
  assert.ok((await closed.call(0, 'leave_town', leave)).ended)
  assert.equal((await closed.call(0, 'enter_town', write())).code, 'VISIT_UNAVAILABLE')
})
