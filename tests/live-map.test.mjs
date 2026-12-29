import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Streets, WorldStreets } from '../src/shared/geography.ts'
import { appearance } from '../src/web/residents.ts'
import { LiveTown } from '../src/web/live.ts'
import { watchTown } from '../src/web/watch.ts'

const streets = new Streets(JSON.parse(readFileSync(new URL('../public/maps/square.tmj', import.meta.url))))
const world = new WorldStreets(
  Object.fromEntries(
    ['square', 'farm', 'harbor', 'bay'].map((area) => [
      area,
      JSON.parse(readFileSync(new URL('../public/maps/' + area + '.tmj', import.meta.url))),
    ]),
  ),
)
const start = 1800000000000
const event = (id, offset, slot, kind, extra = {}) => ({
  id,
  ts: start + offset,
  slot,
  name: slot ? '小夏' : '阿木',
  kind,
  place: 'fountain',
  ...extra,
})
const events = [
  event(1, 0, 0, 'enter'),
  event(2, 100, 1, 'enter'),
  event(3, 200, 0, 'say', { text: '一起去书屋吗？' }),
  event(4, 4000, 1, 'say', { text: '好啊，走吧！' }),
  event(5, 5000, 0, 'move', { from: 'fountain', place: 'book', arrival: start + 15000 }),
  event(6, 15000, 0, 'arrive', { place: 'book' }),
  event(7, 65000, 0, 'leave', { place: 'book' }),
  event(8, 66000, 1, 'leave'),
]
function snapshot(count, offset) {
  return { now: start + offset, events: events.slice(0, count) }
}

test('观看邀请换取凭据后清除片段，重连保留跟随目标，结束时关闭事件流', async (t) => {
  const live = new LiveTown(streets)
  const statuses = []
  const followed = []
  const history = []
  let stream
  globalThis.location = { pathname: '/', search: '?live=1&follow=1', hash: '#watch=example' }
  globalThis.history = { replaceState: (_, __, url) => history.push(url) }
  globalThis.EventSource = class {
    static CLOSED = 2
    constructor(url) {
      this.url = url
      stream = this
    }
    close() {
      this.closed = true
    }
  }
  t.after(() => {
    delete globalThis.location
    delete globalThis.history
    delete globalThis.EventSource
  })
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  watchTown({ follow: (slot) => followed.push(slot) }, live, (status) => statuses.push(status), assert.fail)
  await new Promise(setImmediate)
  assert.deepEqual(request.mock.calls[0].arguments, [
    '/api/watch',
    { method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer example' } },
  ])
  assert.deepEqual(history, ['/?live=1&follow=1'])
  assert.equal(stream.url, '/api/live')
  stream.onmessage({ data: JSON.stringify(snapshot(1, 10)) })
  assert.deepEqual(followed, [])
  stream.onerror()
  stream.onmessage({ data: JSON.stringify(snapshot(3, 300)) })
  stream.onmessage({ data: JSON.stringify({ ...snapshot(8, 67000), done: true }) })
  assert.deepEqual(followed, [1])
  assert.deepEqual(statuses, ['直播', '重连中', '直播', '历史记录'])
  assert.equal(stream.closed, true)
  assert.equal(live.replaying, false)
})

test('离线记录默认回放，直接查看作品时跳过回放', (t) => {
  const recording = JSON.stringify({ ...snapshot(8, 67000), archived: true })
  const statuses = []
  let boardOpened = false
  globalThis.location = { search: '' }
  t.after(() => delete globalThis.location)
  const game = { recording, follow: assert.fail }
  const playback = new LiveTown(streets)
  watchTown(game, playback, (status) => statuses.push(status), assert.fail)
  assert.equal(playback.replaying, true)
  playback.toggleReplay()
  assert.equal(playback.replaying, false)
  globalThis.location.search = '?view=board&replay=1'
  const board = new LiveTown(streets)
  watchTown(game, board, (status) => statuses.push(status), () => {
    boardOpened = true
  })
  assert.equal(boardOpened, true)
  assert.equal(board.replaying, false)
  assert.deepEqual(statuses, ['历史记录', '历史记录'])
})

test('快照重连不重复发言，角色同地分开站，离开后只显示在场居民', () => {
  const live = new LiveTown(streets)
  live.receive(snapshot(3, 300))
  live.receive(snapshot(3, 400))
  assert.equal(live.entries.length, 3)
  assert.equal(live.actors[0].line, events[2].text)
  assert.ok(live.actors[1].x - live.actors[0].x > 50)
  live.receive(snapshot(4, 4000))
  assert.equal(live.actors[0].line, '')
  assert.equal(live.actors[1].line, events[3].text)
  live.receive(snapshot(7, 65000))
  assert.deepEqual(
    live.actors.map((a) => a.index),
    [1],
  )
  live.receive(snapshot(8, 66000))
  assert.equal(live.actors.length, 0)
  assert.equal(live.canReplay, true)
  live.receive({ now: start + 70000, events: [] })
  assert.equal(live.entries.length, 0)
})

test('半途加入直播时恢复路网上的位置，后续抵达事件才结束移动', () => {
  const live = new LiveTown(streets)
  live.receive(snapshot(5, 10000))
  const actor = live.actors[0]
  assert.ok(actor.moving)
  assert.ok(actor.x < streets.get('fountain').x && actor.x > streets.get('book').x)
  const before = actor.step
  live.tick(1)
  assert.ok(actor.step > before)
  live.receive(snapshot(6, 15000))
  assert.equal(actor.moving, false)
  assert.equal(actor.x, streets.get('book').x - 37)
})

test('回放按先后显示发言和行动，压缩长时间等待，接收新快照后可返回直播', () => {
  const live = new LiveTown(streets)
  live.receive(snapshot(7, 65000))
  live.replay()
  assert.deepEqual(
    live.entries.map((e) => e.id),
    [1],
  )
  live.tick(1)
  assert.equal(live.actors[0].line, events[2].text)
  live.receive(snapshot(8, 66000))
  live.tick(3.5)
  assert.equal(live.actors[1].line, events[3].text)
  live.tick(4)
  assert.ok(live.actors[0].moving)
  live.tick(6)
  assert.equal(live.replaying, true)
  assert.equal(live.entries[0].id, 7)
  live.resume()
  assert.equal(live.actors.length, 0)
  assert.equal(live.entries[0].id, 8)
  live.replay()
  live.tick(30)
  assert.equal(live.replaying, false)
  assert.equal(live.entries[0].id, 8)
})

test('异常事件不会破坏已显示的地图，回放时断流重连可接收新一轮互动', () => {
  const live = new LiveTown(streets)
  live.receive(snapshot(3, 300))
  assert.throws(() => live.receive({ now: start, events: [{ ...events[0], place: 'unknown' }] }))
  assert.equal(live.actors.length, 2)
  live.replay()
  live.receive({ now: start + 9000, events: [] })
  live.tick(1)
  assert.equal(live.actors[0].line, events[2].text)
  live.resume()
  assert.equal(live.actors.length, 0)
})

test('两个跨区路口能双向通行，半途重连保持同一条路和所在区域', () => {
  for (const [end, exit, entrance, edge, boundary] of [
    ['farm:mill', 'field', 'farm:west', 'x', 1536],
    ['harbor:pier', 'south', 'harbor:north', 'y', 1024],
  ]) {
    const route = world.path('fountain', end).map((n) => n.name)
    assert.equal(route[route.indexOf(exit) + 1], entrance)
    assert.deepEqual(
      world.path(end, 'fountain').map((n) => n.name),
      route.reverse(),
    )
    const events = [
      event(1, 0, 2, 'enter'),
      event(2, 1000, 2, 'move', { from: 'fountain', place: end, arrival: start + 21000 }),
    ]
    const live = new LiveTown(world)
    live.receive({ now: start + 1000, events })
    const actor = live.actors[0]
    let previous = actor[edge]
    let crossed = false
    for (let i = 0; i < 200; i++) {
      live.tick(0.1)
      assert.ok(Math.abs(actor[edge] - previous) < 20)
      if (actor[edge] >= boundary) {
        assert.equal(actor.area, end.split(':')[0])
        if (!crossed) {
          const joined = new LiveTown(world)
          joined.receive({ now: start + 1100 + 100 * i, events })
          assert.deepEqual(joined.actors[0], actor)
          crossed = true
        }
      }
      previous = actor[edge]
    }
    assert.ok(crossed)
  }
})

test('三位居民分开站，回放中的公告与续写只在对应时刻出现', () => {
  const live = new LiveTown(world)
  const events = [
    event(1, 0, 0, 'enter'),
    event(2, 100, 1, 'enter'),
    event(3, 200, 2, 'enter', { name: '墨墨' }),
    event(4, 6000, 0, 'notice', { notice_id: 'n1', title: '海风', text: '潮水慢慢退去。' }),
    event(5, 12000, 2, 'line', { notice_id: 'n1', text: '留下一枚贝壳。' }),
  ]
  live.receive({ now: start + 13000, events })
  assert.equal(new Set(live.actors.map((a) => a.x)).size, 3)
  assert.deepEqual(live.visibleEvents, events)
  live.replay()
  live.tick(1)
  assert.deepEqual(live.visibleEvents, events.slice(0, 3))
  live.tick(1.5)
  assert.deepEqual(live.visibleEvents, events.slice(0, 4))
  live.tick(1.5)
  assert.deepEqual(live.visibleEvents, events)
})

test('东南海湾形成环路，鸭池往返造船厂经过海湾邮局，无需折返广场', () => {
  const path = world.path('farm:pond', 'harbor:ship').map((n) => n.name)
  assert.ok(path.includes('bay:post'))
  assert.ok(!path.includes('fountain'))
  assert.deepEqual(
    world.path('harbor:ship', 'farm:pond').map((n) => n.name),
    path.reverse(),
  )
})

test('高编号居民先入镇，重连和回放保留独立姓名、站位、行走和公告', () => {
  const live = new LiveTown(world)
  const high = Number.MAX_SAFE_INTEGER
  const first = event(1, 0, high, 'enter', { name: '<海风>' })
  live.receive({ now: start, events: [first] })
  assert.equal(live.names.size, 1)
  assert.equal(live.names.get(high), '<海风>')
  assert.equal(live.actors.length, 1)
  const events = [
    first,
    event(2, 0, 3, 'enter'),
    event(3, 0, 10, 'enter'),
    event(4, 0, 99, 'enter'),
    event(5, 1000, 99, 'move', { from: 'fountain', place: 'book', arrival: start + 11000 }),
    event(6, 11000, 99, 'arrive', { place: 'book' }),
    event(7, 12000, high, 'notice', { name: '<海风>', notice_id: 'n1', title: '海风', text: '潮水' }),
    event(8, 13000, 10, 'line', { notice_id: 'n1', text: '贝壳' }),
  ]
  const halfway = { now: start + 6000, events: events.slice(0, 5) }
  live.receive(halfway)
  live.receive(halfway)
  assert.equal(live.actors.length, 4)
  assert.equal(live.names.size, 4)
  assert.equal(new Set(live.actors.map((a) => a.x)).size, 4)
  assert.ok(live.actors.every((a) => [a.x, a.y, a.direction, a.step].every(Number.isFinite)))
  assert.ok(live.actors[3].moving)
  assert.equal(appearance(10), appearance(0))
  assert.equal(appearance(99), 9)
  live.receive({ now: start + 13000, events })
  live.replay()
  assert.equal(live.visibleCount, 4)
  live.tick(6)
  assert.equal(live.actors[3].moving, false)
  assert.equal(live.visibleCount, 6)
  live.tick(2)
  assert.deepEqual(live.visibleEvents, events)
})

test('非法槽号和越界时间被拒绝，已显示居民保留', () => {
  const live = new LiveTown(streets)
  live.receive(snapshot(1, 0))
  for (const slot of [-1, 1.5, '3', null, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => live.receive({ now: start, events: [{ ...events[0], slot }] }))
  }
  assert.throws(() => live.receive({ now: start, events: [{ ...events[0], ts: Number.MAX_VALUE }] }))
  assert.equal(live.actors[0].index, 0)
})

test('高编号跟随链接和超出互动列表长度的历史记录', (t) => {
  const live = new LiveTown(streets)
  const events = Array.from({ length: 130 }, (_, i) => event(i + 1, i, i, 'enter'))
  const followed = []
  globalThis.location = { search: '?follow=129&view=board' }
  t.after(() => delete globalThis.location)
  watchTown(
    { recording: JSON.stringify({ now: start + 130, events }), follow: (slot) => followed.push(slot) },
    live,
    () => {},
    () => {},
  )
  assert.deepEqual(followed, [129])
  assert.equal(live.actors.length, 130)
  assert.equal(new Set(live.actors.map((a) => a.x + ',' + a.y)).size, 130)
  assert.equal(live.entries.length, 120)
  assert.deepEqual(live.visibleEvents, events)
  live.replay()
  live.tick(60)
  assert.equal(live.visibleCount, 130)
})
