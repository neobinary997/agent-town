import test from 'node:test'
import assert from 'node:assert/strict'
import roads from '../mcp/roads.ts'
import { placeKey, areaOf, areaAt } from '../src/shared/geography.ts'
import { sharedPlaces } from '../src/world/movement.ts'
import { Plaza } from '../src/web/plaza.ts'
import { LiveTown } from '../src/web/live.ts'
import { World } from '../mcp/world.ts'

const guest = (slot, place = 'fountain') => ({ slot, standing: slot, place, name: '访客' + slot })
const frame = (now, agents = [], round = 'first') => ({ now, agents, round })
test('首页两端同时看到新访客，刷新后按服务器时间恢复位置，离镇和换轮清理旧人', () => {
  let now = 9500
  const town = new Plaza(roads, () => now)
  town.receive(frame(now))
  assert.equal(town.actors.length, 10)
  const visitor = guest(3)
  assert.equal(town.receive(frame(now, [visitor])).joined, 13)
  assert.equal(town.actors.length, 11)
  assert.equal(town.receive(frame(now, [visitor])).joined, undefined)
  const walking = { ...visitor, place: 'farm:mill', walk: { from: 'fountain', start: now, arrival: now + 24000 } }
  town.receive(frame(now, [walking, guest(4)]))
  assert.equal(town.actors.length, 12)
  now += 12500
  town.tick(0.016)
  const midway = new Plaza(roads, () => 100)
  midway.receive(frame(now, [walking, guest(4)]))
  assert.deepEqual(midway.actors, town.actors)
  assert.ok(town.actors[10].moving)
  town.receive(frame(now + 11500, [guest(3, 'farm:mill')]))
  assert.equal(town.actors[10].status, '在风车磨坊')
  assert.equal(town.actors[10].area, 'farm')
  assert.equal(town.receive(frame(now + 13000, [], 'next')).reset, true)
  assert.equal(town.actors.length, 10)
  assert.equal(town.names.has(13), false)
  assert.ok(town.entries.every(e => e.ids[0] < 10))
})

test('同地互动在首页只显示状态，私有回放给出实际回应，重连不会重复动态', async () => {
  let now = 1000
  const town = new Plaza(roads, () => now)
  const world = new World({ shared: true, now: () => now })
  const { visit_id, place_id } = await world.call(0, 'enter_town', { request_id: crypto.randomUUID() })
  await world.call(0, 'say', { visit_id, place_id, text: '阿木，哪里适合看海？', request_id: crypto.randomUUID() })
  now += 1300
  world.tick()
  town.receive(world.plaza())
  town.receive(world.plaza())
  assert.equal(town.actors[10].status, '和阿木交谈')
  assert.equal(town.actors[0].line, '')
  assert.equal(town.entries.filter(e => e.text.includes('交谈')).length, 1)
  assert.doesNotMatch(JSON.stringify(town.entries), /适合看海|灯塔/)
  const live = new LiveTown(roads)
  live.receive({ now, events: world.events })
  assert.match(live.entries[0].text, /阿木回应.*灯塔/)
  assert.equal(live.actors.length, 1)
  now += 6000
  town.tick(6)
  assert.equal(town.actors[10].status, '在喷泉边')
})

function safe({ x, y }) {
  return ((x - 770) / 103) ** 2 + ((y - 533) / 60) ** 2 > 1 &&
    !(x >= 721 && x <= 818 && y >= 647 && y <= 729) &&
    !(x >= 1200 && x <= 1380 && y < 1024 && (y <= 481 || y >= 561))
}
test('全部共享地点的前六个席位不站进障碍物，进出道路沿途不穿过喷泉、河流或公告栏', () => {
  let now = 0
  const town = new Plaza(roads, () => now)
  for (const id of sharedPlaces) {
    const at = placeKey(id)
    const agents = Array.from({ length: 6 }, (_, i) => guest(i, at))
    town.receive(frame(1000, agents))
    const visitors = town.actors.slice(10)
    assert.equal(new Set(visitors.map(a => [a.x, a.y].join())).size, visitors.length)
    for (const a of visitors) {
      assert.equal(areaAt(a), areaOf(at))
      assert.ok(safe(a), id + ' ' + a.index)
    }
    if (at === 'fountain') continue
    now = 2000
    town.receive(frame(2000, agents.map(a => ({ ...a, walk: { from: 'fountain', start: 2000, arrival: 12000 } }))))
    for (let t = 2000; t <= 12000; t += 20) {
      now = t
      town.tick(0.02)
      for (const a of town.actors.slice(10)) assert.ok(safe(a), id + ' ' + a.index + ' ' + t)
    }
  }
})
