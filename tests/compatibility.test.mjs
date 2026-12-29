import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import roads from '../mcp/roads.ts'
import { World } from '../mcp/world.ts'
import { cardsFrom } from '../src/shared/events.ts'
import { LiveTown } from '../src/web/live.ts'
import { WorldEngine } from '../src/world/engine.ts'
import { townProtocol } from '../src/world/protocol.ts'

// Generated on 0372c5e with a virtual clock and the scripted example.
// All handles were replaced with deterministic values. No live credentials or user data.
const fixture = (name) =>
  JSON.parse(readFileSync(new URL('./fixtures/' + name + '-0372c5e.json', import.meta.url), 'utf8'))

test('旧快照能原样读写，行走中重试不重复扣额，抵达后旧游标仍可续读', async () => {
  const snapshot = fixture('world')
  let now = snapshot.events.at(-1).ts
  const world = new World({ now: () => now, snapshot })
  assert.deepEqual(world.snapshot(), snapshot)
  const { visit, feed, trip } = snapshot.residents[0]
  const visit_id = visit.id
  const entry = await world.call(0, 'enter_town', { request_id: 'fixture_request_enter' })
  assert.equal(entry.visit_id, visit_id)
  assert.deepEqual(entry.protocol, townProtocol)
  assert.deepEqual(world.snapshot(), snapshot)
  const move = { visit_id, place_id: trip.to, request_id: 'fixture_request_move' }
  assert.deepEqual(await world.call(0, 'move_to', move), {
    ok: true,
    destination: trip.to,
    arrival_unix_ms: trip.arrival,
  })
  assert.deepEqual(world.snapshot(), snapshot)
  const waiting = world.call(0, 'wait_for_event', { visit_id, after: feed.at(-1).cursor })
  now = trip.arrival
  world.tick()
  world.tick()
  const page = await waiting
  assert.deepEqual(page.events.map((event) => event.kind), ['arrived'])
  assert.equal(page.events[0].place_id, 'square:board')
  assert.equal(world.events.length, 3)
  assert.equal((await world.call(0, 'observe', { visit_id })).budget.actions_left, 19)
})

test('旧三人回放可以从半途重连，按进度展示投稿并回到完整记录', () => {
  const events = fixture('replay')
  const live = new LiveTown(roads)
  const walk = events.find((e) => e.kind === 'move' && e.place === 'farm:mill')
  live.receive({ now: (walk.ts + walk.arrival) / 2, events: events.slice(0, walk.id) })
  assert.ok(live.actors.find((a) => a.index === walk.slot).moving)
  assert.equal(cardsFrom(live.visibleEvents)[0].lines.length, 0)
  live.receive({ now: events.at(-1).ts, events })
  live.replay()
  assert.deepEqual(cardsFrom(live.visibleEvents), [])
  live.tick(1000)
  assert.equal(live.replaying, false)
  assert.equal(live.actors.length, 0)
  assert.deepEqual(live.visibleEvents, events)
  const [card] = cardsFrom(live.visibleEvents)
  assert.deepEqual([card.notice, ...card.lines].map((e) => e.name), ['小夏', '阿木', '墨墨'])
})

test('世界规则独立限制发帖地点，MCP 仍按原契约返回参数错误', async () => {
  const engine = new WorldEngine(roads)
  const enter = { request_id: 'fixture_request_enter' }
  const { visit_id, place_id } = await engine.dispatch(0, { name: 'enter_town', ...enter })
  const post = { visit_id, place_id, request_id: 'fixture_request_post', title: '试投', text: '起风了' }
  const before = engine.snapshot()
  const result = await engine.dispatch(0, { name: 'post_notice', ...post })
  assert.equal(result.code, 'PLACE_UNAVAILABLE')
  assert.deepEqual(engine.snapshot(), before)
  const world = new World({ snapshot: before })
  assert.equal((await world.call(0, 'post_notice', post)).code, 'INVALID_ARGUMENT')
  assert.deepEqual(world.snapshot(), before)
})
