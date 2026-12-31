import { test } from 'node:test'
import assert from 'node:assert/strict'
import roads from '../mcp/roads.ts'
import { areaAt, placeKey } from '../src/shared/geography.ts'
import { LocalSchedule, localPlaces, residents } from '../src/shared/locals.ts'

const schedule = new LocalSchedule(roads)

test('开场在喷泉交谈，错开离开，途中不能提前出现在目的地', () => {
  const actors = schedule.at(0)
  assert.equal(actors.length, residents.length)
  assert.deepEqual(actors.map((a) => a.index), residents.map((_, i) => i))
  assert.equal(actors[0].placeId, 'square:fountain')
  assert.equal(actors[2].placeId, 'square:fountain')
  assert.equal(actors[0].line, '我什么都能修！')
  assert.equal(schedule.at(3800)[2].line, '那你修不修故事？')
  const departures = schedule.between(0, 12000).filter((e) => e.kind === 'depart' && e.placeId === 'square:fountain')
  assert.equal(departures.length, 2)
  assert.ok(departures[0].ts < departures[1].ts)
  const midway = schedule.at(departures[0].ts)
  assert.equal(midway[departures[0].index].placeId, null)
  assert.equal(midway[departures[1].index].placeId, 'square:fountain')
  assert.equal(midway[departures[0].index].at, 'board')
})

test('跨轮次按左开右闭区间取事件，出发、抵达和台词与同一时刻的画面一致', () => {
  const start = 1_800_000_000_000
  const end = start + 900_000
  const events = schedule.between(start, end)
  const split = events[Math.floor(events.length / 2)].ts
  assert.deepEqual(events, [...schedule.between(start, split), ...schedule.between(split, end)])
  assert.deepEqual(schedule.between(split, split), [])
  assert.equal(new Set(localPlaces).size, 30)
  const visited = new Set()
  const fresh = new LocalSchedule(roads)
  for (const [i, event] of events.entries()) {
    const { ts, index, kind, placeId } = event
    assert.ok(Number.isInteger(ts) && ts > start && ts <= end && ts >= (events[i - 1]?.ts ?? start))
    const before = schedule.at(ts - 1)[index]
    const actor = schedule.at(ts)[index]
    assert.deepEqual(actor, fresh.at(ts)[index])
    if (kind === 'depart') {
      assert.equal(before.placeId, placeId)
      assert.equal(actor.placeId, null)
      assert.equal(actor.moving, true)
    } else {
      assert.equal(actor.placeId, placeId)
      assert.equal(actor.at, placeKey(placeId))
      assert.equal(actor.moving, false)
      if (kind === 'say') assert.equal(actor.line, event.text)
      else {
        assert.equal(before.placeId, null)
        visited.add(placeId)
      }
    }
  }
  assert.deepEqual(visited, new Set(localPlaces))
})

test('循环路线避开障碍物，停留时彼此分开', () => {
  for (let t = 0; t < 900_000; t += 50) {
    const actors = schedule.at(t)
    for (const a of actors) {
      assert.equal(areaAt(a), a.area)
      if (a.area === 'square') {
        assert.ok(((a.x - 770) / 103) ** 2 + ((a.y - 533) / 60) ** 2 > 1, '走进了喷泉')
        assert.ok(a.x < 721 || a.x > 818 || a.y < 647 || a.y > 729, '穿过了公告栏')
        assert.ok(a.x < 1200 || a.x > 1380 || (a.y > 481 && a.y < 561), '过河时离开了石桥')
      }
      for (const b of actors.slice(0, a.index)) {
        if (a.area !== b.area || a.moving || b.moving) continue
        assert.ok(Math.abs(a.x - b.x) >= 28 || Math.abs(a.y - b.y) >= 38, '停留时角色重叠')
      }
    }
  }
})
