import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { places, Streets } from '../src/shared/geography.ts'
import { Town } from '../src/web/simulation.ts'
import { atlases, pose, residents } from '../src/web/residents.ts'

const read = (name) => readFileSync(new URL('../public/maps/' + name, import.meta.url))
const data = Object.fromEntries(Object.keys(places).map((key) => [key, JSON.parse(read(key + '.tmj'))]))

test('场景范围、步行路线与 Tiled 对象一致，所有路口两两可达', () => {
  for (const [id, map] of Object.entries(data)) {
    const file = map.layers.find((l) => l.type === 'imagelayer').image
    assert.equal(file, id + '.png')
    for (const base of [id, id + '-night']) {
      const image = read(base + '.png')
      assert.equal(image.readUInt32BE(16), map.width * map.tilewidth)
      assert.equal(image.readUInt32BE(20), map.height * map.tileheight)
      const webp = read(base + '.webp')
      assert.equal(webp.toString('ascii', 8, 12), 'WEBP')
      assert.ok(webp.length < image.length)
    }
    const roads = new Streets(map)
    const nodes = [...roads.nodes.values()]
    for (const a of nodes)
      for (const b of nodes) {
        const route = roads.path(a.name, b.name)
        assert.equal(route[0], a)
        assert.equal(route.at(-1), b)
        for (let i = 1; i < route.length; i++) assert.ok(route[i].links.includes(route[i - 1]))
      }
  }
})

test('居民图集保留透明通道和裁切尺寸，行走方向与路网一致', () => {
  assert.equal(atlases.length * 5, residents.length)
  for (const id of atlases) {
    const atlas = read('people-' + id + '.webp')
    // The VP8X canvas stores 24-bit little-endian dimensions minus one.
    assert.equal(atlas.toString('ascii', 8, 16), 'WEBPVP8X')
    assert.ok(atlas[20] & 0x10)
    assert.equal(atlas.readUIntLE(24, 3) + 1, 1024)
    assert.equal(atlas.readUIntLE(27, 3) + 1, 1536)
  }
  assert.deepEqual(pose(0, false, 19), { frame: 0, flip: false })
  assert.deepEqual(pose(1, false, 19), { frame: 2, flip: true })
  assert.deepEqual(pose(2, true, 19), { frame: 3, flip: false })
  assert.equal(pose(3, true, 30).frame, 4)
})

test('十位居民会移动、相遇和回应，对话后会继续出发', () => {
  const sim = new Town(data)
  const talk = new Set(),
    moving = new Set(),
    respond = new Set()
  assert.equal(sim.actors.length, residents.length)
  assert.equal(new Set(residents.map((r) => r.id)).size, sim.actors.length)
  assert.equal(sim.actors[0].line, '我什么都能修！')
  const history = new Set()
  let overlaps = 0
  for (let frame = 0; frame < 60 * 12 * 20; frame++) {
    sim.tick(0.05)
    for (const a of sim.actors) {
      assert.ok(a.x > 0 && a.y > 0 && a.x < 1536 && a.y < 1024)
      if (a.line) talk.add(a.index)
      if (a.moving) moving.add(a.index)
      if (a.reaction) respond.add(a.index)
      if (a.area === 'square') {
        assert.ok(((a.x - 770) / 103) ** 2 + ((a.y - 533) / 60) ** 2 > 1, '走进了喷泉')
        assert.ok(a.x < 721 || a.x > 818 || a.y < 647 || a.y > 729, '穿过了公告栏')
        assert.ok(a.x < 1200 || a.x > 1380 || (a.y > 481 && a.y < 561), '过河时离开了石桥')
      }
      for (const b of sim.actors.slice(0, a.index)) {
        if (a.area !== b.area || a.moving || b.moving) continue
        if (Math.abs(a.x - b.x) < 28 && Math.abs(a.y - b.y) < 38) overlaps++
      }
    }
    const row = sim.entries[0]
    assert.ok(row.at && row.text && places[row.area])
    history.add(row.id)
  }
  for (const g of sim.groups) {
    assert.ok(g.rounds >= g.plan.length * 3)
    for (const [name] of g.plan) assert.ok(sim.streets[g.area].get(name).place)
  }
  assert.equal(overlaps, 0, '停留时角色重叠')
  assert.equal(talk.size, residents.length)
  assert.equal(moving.size, residents.length)
  assert.equal(respond.size, sim.groups.length)
  assert.ok(history.size > 120)
  assert.equal(sim.entries.length, 120)
})

test('整点、午夜和暂停时钟', () => {
  const sim = new Town(data)
  sim.minutes = 1439.5
  sim.tick(0)
  assert.equal(sim.clock, '23:59')
  sim.tick(3)
  assert.equal(sim.clock, '00:00')
})
