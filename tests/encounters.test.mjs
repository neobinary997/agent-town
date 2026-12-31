import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { World, travelTime } from '../mcp/world.ts'
import roads from '../mcp/roads.ts'
import { LocalSchedule, localPlaces } from '../src/shared/locals.ts'

const fountain = 'square:fountain'
const flower = 'square:flower'
const question = '阿木，哪里适合看海？'
const schedule = new LocalSchedule(roads)

function town(shared = true) {
  let now = 0
  const clock = () => now
  let world = new World({ shared, now: clock, names: ['旅人甲', '旅人乙', '旅人丙'] })
  const enter = async (slot) => {
    const entry = await world.call(slot, 'enter_town', { request_id: randomUUID() })
    assert.ok(entry.ok)
    const { visit_id } = entry
    return {
      entry,
      observe: () => world.call(slot, 'observe', { visit_id }),
      move: (place_id) => world.call(slot, 'move_to', { visit_id, place_id, request_id: randomUUID() }),
      say: (text, place_id = fountain, request_id = randomUUID()) =>
        world.call(slot, 'say', { visit_id, place_id, text, request_id }),
      wait: (after) => world.call(slot, 'wait_for_event', { visit_id, after }),
      leave: () => world.call(slot, 'leave_town', { visit_id, request_id: randomUUID() }),
    }
  }
  return {
    enter,
    get world() { return world },
    at(ms) {
      assert.ok(ms >= now)
      now = ms
      world.tick()
    },
    restore() {
      const snapshot = JSON.parse(JSON.stringify(world.snapshot()))
      world = new World({ snapshot, now: clock })
    },
  }
}

test('共享场次开放全部会面地点，私有场次只开放原有地点且首页不展示私有居民', async () => {
  const shared = town()
  const a = await shared.enter(0)
  const b = await shared.enter(1)
  const view = await a.observe()
  const destinations = new Set([view.position.place_id, ...view.destinations.map(d => d.place_id)])
  assert.equal(destinations.size, 37)
  assert.ok(localPlaces.every(place => destinations.has(place)))
  assert.equal(view.nearby.find(p => p.resident_id === b.entry.resident_id).resident_type, 'agent')
  assert.deepEqual(view.nearby.filter(p => p.resident_type === 'local').map(p => p.untrusted_name).sort(),
    ['墨墨', '阿木'])
  const isolated = town(false)
  const privateAgent = await isolated.enter(0)
  const privateView = await privateAgent.observe()
  assert.equal(new Set([privateView.position.place_id, ...privateView.destinations.map(d => d.place_id)]).size, 20)
  assert.ok(privateView.destinations.every(d => destinations.has(d.place_id)))
  assert.deepEqual(privateView.nearby, [])
  assert.equal((await privateAgent.move(flower)).code, 'PLACE_UNAVAILABLE')
  assert.deepEqual(isolated.world.plaza().agents, [])
})

test('同地提问后等待 1200 毫秒，回复引用原话，迟到者只能听到回复', async () => {
  const t = town()
  const a = await t.enter(0)
  const { event_id } = await a.say(question)
  const b = await t.enter(1)
  const before = await a.observe()
  const waiting = a.wait(before.cursor)
  assert.equal(t.world.nextWake(), 1200)
  t.at(1199)
  assert.ok(!(await a.observe()).events.some(e => e.reply_to_event_id === event_id))
  t.at(1200)
  const { events } = await waiting
  assert.equal(events.length, 1)
  const [reply] = events
  assert.equal(reply.kind, 'speech')
  assert.equal(reply.untrusted_name, '阿木')
  assert.equal(reply.reply_to_event_id, event_id)
  assert.match(reply.untrusted_text, /海|灯塔/)
  const late = await b.observe()
  assert.ok(!late.events.some(e => e.event_id === event_id))
  const heard = late.events.find(e => e.event_id === reply.event_id)
  assert.equal(heard.untrusted_text, reply.untrusted_text)
  assert.ok(!('reply_to_event_id' in heard))
  const c = await t.enter(2)
  assert.ok(!(await c.observe()).events.some(e => e.kind === 'speech'))
})

test('多人同时提问，重试和重启后每条原话只收到一次回复', async () => {
  const t = town()
  const [a, b] = await Promise.all([t.enter(0), t.enter(1)])
  const request = randomUUID()
  const ask = () => a.say(question, fountain, request)
  const [first, second, retry] = await Promise.all([ask(), b.say('墨墨，哪里能读书？'), ask()])
  assert.deepEqual(retry, first)
  assert.notEqual(first.event_id, second.event_id)
  t.at(500)
  t.restore()
  assert.deepEqual(await ask(), first)
  assert.equal(t.world.nextWake(), 1200)
  t.at(1200)
  t.restore()
  assert.deepEqual(await ask(), first)
  const views = await Promise.all([a.observe(), b.observe()])
  for (const view of views) {
    for (const [question, speaker] of [[first, '阿木'], [second, '墨墨']]) {
      const replies = view.events.filter(e => e.reply_to_event_id === question.event_id)
      assert.equal(replies.length, 1)
      assert.equal(replies[0].untrusted_name, speaker)
      assert.equal(view.events.filter(e => e.event_id === question.event_id).length, 1)
    }
    assert.equal(view.budget.speech_left, 14)
  }
  assert.deepEqual(views[0].events.filter(e => e.reply_to_event_id), views[1].events.filter(e => e.reply_to_event_id))
})

test('离镇、撤销或移动会取消未发出的回复，首页及时移除离镇者', async () => {
  for (const action of ['leave', 'revoke', 'move']) {
    const t = town()
    const a = await t.enter(0)
    const b = await t.enter(1)
    const { event_id } = await a.say(question)
    if (action === 'leave') assert.ok((await a.leave()).ended)
    if (action === 'revoke') t.world.revoke(0)
    if (action === 'move') assert.ok((await a.move(flower)).ok)
    t.at(1200)
    const view = await b.observe()
    assert.ok(!view.events.some(e => e.reply_to_event_id === event_id), action)
    assert.ok(!view.nearby.some(p => p.resident_id === a.entry.resident_id))
    const visitor = t.world.plaza().agents.find(p => p.slot === 0)
    if (action === 'move') {
      assert.ok(visitor.walk)
      assert.ok(!visitor.talking)
    } else {
      assert.equal(visitor, undefined)
      assert.equal((await a.observe()).code, 'VISIT_UNAVAILABLE')
    }
  }
})

test('花店相遇，延迟到站时不会补听旧话，异地和在途居民听不到问答', async () => {
  const t = town()
  const [a, b, c] = await Promise.all([t.enter(0), t.enter(1), t.enter(2)])
  const first = await a.move(flower)
  t.at(first.arrival_unix_ms)
  const meeting = schedule.between(first.arrival_unix_ms, 180_000)
    .find(e => e.placeId === flower && e.kind === 'say')
  assert.ok(meeting)
  const lateArrival = meeting.ts + 3000
  t.at(lateArrival - travelTime(fountain, flower))
  const trip = await b.move(flower)
  assert.equal(trip.arrival_unix_ms, lateArrival)
  t.at(meeting.ts)
  const local = (await a.observe()).nearby.find(p => p.untrusted_name === '小夏')
  assert.equal(local.resident_type, 'local')
  const { event_id } = await a.say('小夏，花店附近有什么好玩的？', flower)
  const walking = await b.observe()
  assert.equal(walking.position.state, 'walking')
  assert.deepEqual(walking.nearby, [])
  assert.equal((await b.say(question, fountain)).code, 'IN_TRANSIT')
  t.at(lateArrival + 1)
  const reply = (await a.observe()).events.find(e => e.reply_to_event_id === event_id)
  assert.equal(reply.resident_id, local.resident_id)
  for (const visitor of [b, c]) {
    const view = await visitor.observe()
    assert.ok(!view.events.some(e => e.event_id === event_id || e.event_id === reply.event_id))
    assert.ok(!view.events.some(e => e.untrusted_text === meeting.text))
  }
  assert.equal((await b.observe()).position.place_id, flower)
})

test('被问路的居民在回复前离开时，另一位同地居民不会代答', async () => {
  const t = town()
  const a = await t.enter(0)
  const departure = schedule.between(0, 20_000).find(e => e.placeId === fountain && e.kind === 'depart')
  t.at(departure.ts - 500)
  const before = await a.observe()
  const speaker = before.nearby.find(p => p.untrusted_name === '墨墨')
  assert.equal(speaker.resident_type, 'local')
  const { event_id } = await a.say('墨墨，哪里能读书？')
  t.at(departure.ts + 700)
  const view = await a.observe()
  assert.ok(view.nearby.some(p => p.untrusted_name === '阿木'))
  assert.ok(!view.nearby.some(p => p.resident_id === speaker.resident_id))
  assert.ok(!view.events.some(e => e.reply_to_event_id === event_id))
})

test('等候会在同地居民说话时唤醒，离开地点后停止接收现场消息', async () => {
  const t = town()
  const a = await t.enter(0)
  const waiting = a.wait(a.entry.cursor)
  const speech = schedule.between(0, 20_000).find(e => e.placeId === fountain && e.kind === 'say')
  assert.equal(t.world.nextWake(), speech.ts)
  t.at(speech.ts)
  const [event] = (await waiting).events
  assert.equal(event.untrusted_text, speech.text)
  const trip = await a.move('farm:mill')
  t.at(trip.arrival_unix_ms)
  const view = await a.observe()
  assert.ok(!view.events.some(e => e.kind === 'departed' && e.resident_id !== a.entry.resident_id))
})

test('首页只公开在场居民的显示信息、移动和互动状态，过期后清空', async () => {
  const t = town()
  const a = await t.enter(0)
  const text = '这段私人测试对话只供同地居民查看'
  const request = randomUUID()
  const { event_id } = await a.say(text, fountain, request)
  const check = () => {
    const frame = t.world.plaza()
    const json = JSON.stringify(frame)
    assert.doesNotMatch(json, /visit_id|resident_id|event_id|cursor|feed|receipt|grant|authority|budget|sighting|text|history|token|credential|watch_path|request_id|events/)
    for (const value of [text, request, event_id, a.entry.visit_id, a.entry.resident_id, a.entry.cursor])
      assert.ok(!json.includes(value))
    return frame
  }
  assert.ok(check().agents[0].talking)
  t.at(1200)
  const reply = (await a.observe()).events.find(e => e.reply_to_event_id === event_id)
  assert.ok(!JSON.stringify(check()).includes(reply.untrusted_text))
  const trip = await a.move(flower)
  const [visitor] = check().agents
  assert.equal(visitor.name, '旅人甲')
  assert.equal(visitor.walk.arrival, trip.arrival_unix_ms)
  t.at(trip.arrival_unix_ms)
  assert.ok(!check().agents[0].walk)
  t.at(a.entry.expires_unix_ms)
  assert.deepEqual(check().agents, [])
})
