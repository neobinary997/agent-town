import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { World, travelTime } from '../mcp/world.ts'
import roads from '../mcp/roads.ts'
import { LiveTown } from '../src/web/live.ts'

const fountain = 'square:fountain'
const bridge = 'square:bridge'
const mill = 'farm:mill'
const pond = 'farm:pond'
const pier = 'harbor:pier'
const light = 'harbor:light'
const sites = [bridge, mill, pond, pier, light]

function outing(environment) {
  let now = 100_000
  let world = new World({ environment, now: () => now })
  async function enter(slot) {
    const { visit_id } = await world.call(slot, 'enter_town', { request_id: randomUUID() })
    return {
      observe: () => world.call(slot, 'observe', { visit_id }),
      move: (place_id) => world.call(slot, 'move_to', { visit_id, place_id, request_id: randomUUID() }),
      wait: (after) => world.call(slot, 'wait_for_event', { visit_id, after }),
      say: (place_id) => world.call(slot, 'say', { visit_id, place_id, request_id: randomUUID(), text: '你好' }),
    }
  }
  return {
    enter,
    get events() { return world.events },
    at(time) {
      now = time
      world.tick()
    },
    restore() {
      const snapshot = JSON.parse(JSON.stringify(world.snapshot()))
      world = new World({ now: () => now, snapshot, environment: 'classic' })
    },
  }
}

test('两种环境共用五处简介和真实步行时间，走到现场才知道差别', async () => {
  const rounds = []
  for (const environment of ['wind', 'rain']) {
    const town = outing(environment)
    const a = await town.enter(0)
    const start = await a.observe()
    assert.deepEqual(start.destinations.filter((d) => d.description).map((d) => d.place_id).sort(), [...sites].sort())
    assert.equal(start.destinations.length, 19)
    for (const d of start.destinations)
      assert.equal(d.walk_seconds, Math.ceil(travelTime(fountain, d.place_id) / 1000))
    const facts = [start.position.sighting.text]
    for (const place of sites) {
      const before = await a.observe()
      const trip = await a.move(place)
      const walk = before.destinations.find((d) => d.place_id === place)
      assert.equal(walk.walk_seconds, Math.ceil((trip.arrival_unix_ms - town.events.at(-1).ts) / 1000))
      town.at(trip.arrival_unix_ms)
      const here = await a.observe()
      const { text, observed_unix_ms } = here.position.sighting
      assert.equal(observed_unix_ms, trip.arrival_unix_ms)
      assert.ok(!JSON.stringify(before).includes(text))
      assert.equal(town.events.at(-1).sighting, text)
      facts.push(text)
    }
    assert.equal(new Set(facts).size, 6)
    const quiet = await a.move('bay:post')
    town.at(quiet.arrival_unix_ms)
    assert.equal((await a.observe()).position.sighting.text, '此处暂无特别动静。')
    rounds.push({ facts, choices: start.destinations })
  }
  assert.deepEqual(rounds[0].choices, rounds[1].choices)
  for (const [i, text] of rounds[0].facts.entries()) assert.notEqual(text, rounds[1].facts[i])
})

test('在途恢复没有剧透，本人到站收到见闻，同一轮来访顺序和重复观察不改变事实', async () => {
  const town = outing('rain')
  const a = await town.enter(0)
  const b = await town.enter(1)
  const start = await a.observe()
  assert.equal(start.events.at(-1).sighting, undefined)
  assert.match(start.position.sighting.text, /雨停/)
  const trip = await a.move(mill)
  town.at(trip.arrival_unix_ms - 1)
  town.restore()
  const walking = await a.observe()
  assert.equal(walking.position.state, 'walking')
  assert.ok(!('sighting' in walking.position))
  assert.deepEqual(walking.destinations, [])
  assert.doesNotMatch(JSON.stringify([walking, town.events]), /木棚顶/)
  const next = a.wait(walking.cursor)
  town.at(trip.arrival_unix_ms)
  const [arrived] = (await next).events
  assert.equal(arrived.kind, 'arrived')
  assert.match(arrived.sighting.text, /木棚顶/)
  const here = await a.observe()
  assert.deepEqual(here.position.sighting, arrived.sighting)
  assert.doesNotMatch(JSON.stringify(await b.observe()), /木棚顶/)
  town.restore()
  town.at(trip.arrival_unix_ms + 1000)
  assert.deepEqual(await a.observe(), here)
  const later = await b.move(mill)
  town.at(later.arrival_unix_ms)
  const second = (await b.observe()).position.sighting
  assert.equal(second.text, arrived.sighting.text)
  assert.ok(second.observed_unix_ms > arrived.sighting.observed_unix_ms)
  const neighbor = await a.observe()
  assert.ok(!('sighting' in neighbor.events.at(-1)))
  assert.deepEqual(neighbor.position.sighting, arrived.sighting)
  assert.equal(neighbor.budget.actions_left, 19)
})

test('经典对照和旧格式不补写新环境，新建场次默认启用探索', async () => {
  const classic = outing('classic')
  const a = await classic.enter(0)
  const start = await a.observe()
  assert.deepEqual(start.position, { state: 'here', place_id: fountain })
  assert.ok(start.destinations.every((d) => !('walk_seconds' in d) && !('description' in d)))
  const trip = await a.move(pier)
  classic.restore()
  classic.at(trip.arrival_unix_ms)
  assert.equal((await a.observe()).position.sighting, undefined)
  assert.ok(classic.events.every((e) => !('sighting' in e)))
  const fresh = await outing().enter(0)
  assert.match((await fresh.observe()).position.sighting.text, /水雾|雨停/)
})

test('实况、重连和回放按抵达进度显示见闻，发言后仍在，走动时清空', async () => {
  const town = outing('wind')
  const a = await town.enter(0)
  town.at(101_000)
  const trip = await a.move(bridge)
  town.at(trip.arrival_unix_ms)
  town.at(trip.arrival_unix_ms + 1000)
  await a.say(bridge)
  const events = JSON.parse(JSON.stringify(town.events))
  const live = new LiveTown(roads)
  const snapshot = { now: events.at(-1).ts, events }
  live.receive(snapshot)
  live.receive(snapshot)
  assert.equal(live.entries.length, 4)
  assert.match(live.actors[0].sighting, /闷响/)
  live.replay()
  assert.match(live.actors[0].sighting, /水雾/)
  live.tick(1.2)
  assert.equal(live.actors[0].sighting, undefined)
  assert.doesNotMatch(JSON.stringify(live.entries), /闷响/)
  live.receive(snapshot)
  live.tick(5)
  assert.equal(live.actors[0].sighting, events[2].sighting)
  assert.equal(live.entries[0].sighting, events[2].sighting)
  assert.equal(live.replaying, true)
  live.resume()
  assert.equal(live.entries.filter((e) => e.sighting).length, 2)
  assert.throws(() => live.receive({ now: snapshot.now, events: [{ ...events[1], sighting: '提前抵达' }] }))
})
