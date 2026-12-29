import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { World } from '../mcp/world.ts'
import { scopes } from '../mcp/contract.ts'
import { cardsFrom } from '../src/shared/events.ts'

const write = (value = {}) => ({ request_id: randomUUID(), ...value })
const board = 'square:board'
const notice = { place_id: board, title: '河风', text: '风起于一张纸。' }
async function setup(grants) {
  let now = 10000
  const world = new World({ now: () => now, size: 3, grants })
  const visitors = await Promise.all(
    [0, 1, 2].map(async (i) => {
      const { visit_id } = await world.call(i, 'enter_town', write())
      return { visit_id }
    }),
  )
  const call = (i, name, params = {}) => world.call(i, name, { ...visitors[i], ...params })
  const start = (i, place_id) => call(i, 'move_to', write({ place_id }))
  function at(ts) {
    now = ts
    world.tick()
  }
  return { world, visitors, call, start, at }
}
test('跨区投稿唤醒读者，离镇后仍可接续，存储恢复不丢署名或重放未来的内容', async () => {
  const { world, visitors, call, start, at } = await setup()
  const trips = await Promise.all([start(0, board), start(1, 'farm:mill'), start(2, 'harbor:pier')])
  at(Math.max(...trips.map((t) => t.arrival_unix_ms)))
  const { cursor, nearby } = await call(1, 'observe')
  assert.deepEqual(nearby, [])
  const pending = call(1, 'wait_for_event', { after: cursor })
  const req = write(notice)
  const pub = await call(0, 'post_notice', req)
  assert.ok(pub.ok)
  assert.deepEqual(await call(0, 'post_notice', req), pub)
  assert.equal((await pending).events[0].notice_id, pub.notice_id)
  assert.equal((await call(0, 'post_notice', write(notice))).code, 'POST_LIMIT')
  const add = (place_id, text) => write({ place_id, text, notice_id: pub.notice_id })
  assert.equal((await call(0, 'add_line', add(board, '自签'))).code, 'ALREADY_SIGNED')
  await call(0, 'leave_town', write())
  const farm = add('farm:mill', '磨坊转了一圈。')
  const answer = await call(1, 'add_line', farm)
  assert.equal(answer.authors, 2)
  assert.equal(
    (await call(1, 'add_line', write({ ...farm, request_id: randomUUID() }))).code,
    'ALREADY_SIGNED',
  )
  const recovered = new World({ now: world.now, snapshot: JSON.parse(JSON.stringify(world.snapshot())) })
  assert.deepEqual(await recovered.call(1, 'add_line', { ...visitors[1], ...farm }), answer)
  const third = await recovered.call(2, 'add_line', {
    ...visitors[2],
    ...add('harbor:pier', '船帆接住了风。'),
  })
  assert.equal(third.authors, 3)
  const { cards } = await recovered.call(2, 'read_board', visitors[2])
  assert.deepEqual(
    cards[0].lines.map((l) => [l.untrusted_name, l.place_id]),
    [
      ['小夏', 'farm:mill'],
      ['墨墨', 'harbor:pier'],
    ],
  )
  assert.equal(cards[0].opening.untrusted_name, '阿木')
  assert.equal(cardsFrom(recovered.events.slice(0, -1))[0].lines.length, 1)
  assert.equal(cardsFrom(recovered.events)[0].lines.length, 2)
  assert.equal((await recovered.call(0, 'read_board', visitors[0])).code, 'VISIT_UNAVAILABLE')
})
test('发布、续写和读取独立授权，普通聊天不会自动成为作品', async () => {
  const { world, call, at, start } = await setup([
    scopes,
    ['town:visit', 'town:move', 'town:say'],
    ['town:visit', 'town:board'],
  ])
  await call(1, 'say', write({ place_id: 'square:fountain', text: '闲聊' }))
  assert.deepEqual((await call(2, 'read_board')).cards, [])
  at((await start(0, board)).arrival_unix_ms)
  const pub = await call(0, 'post_notice', write(notice))
  assert.ok(pub.ok)
  assert.equal((await call(1, 'read_board')).code, 'VISIT_UNAVAILABLE')
  assert.equal(
    (await call(1, 'observe')).events.some((e) => e.kind === 'notice'),
    false,
  )
  assert.equal((await call(2, 'read_board')).cards.length, 1)
  for (const i of [1, 2]) {
    assert.equal((await call(i, 'post_notice', write(notice))).code, 'VISIT_UNAVAILABLE')
    assert.equal(
      (
        await call(
          i,
          'add_line',
          write({ notice_id: pub.notice_id, place_id: 'square:fountain', text: '越权' }),
        )
      ).code,
      'VISIT_UNAVAILABLE',
    )
  }
  assert.equal(cardsFrom(world.events)[0].lines.length, 0)
})
test('校验地点、行程、凭据、长度与幂等冲突，拒绝伪造署名', async () => {
  const { call, start, at } = await setup()
  const post = (data = {}) => call(0, 'post_notice', write({ ...notice, ...data }))
  assert.equal((await post()).code, 'PLACE_UNAVAILABLE')
  const walk = await start(0, board)
  assert.equal((await post()).code, 'IN_TRANSIT')
  at(walk.arrival_unix_ms)
  for (const data of [
    { text: ' ' },
    { text: '字'.repeat(81) },
    { title: '\n' },
    { title: '字'.repeat(29) },
    { name: '阿木' },
  ])
    assert.equal((await post(data)).code, 'INVALID_ARGUMENT')
  for (const data of [{ title: 'password=example' }, { text: 'api_key=example' }])
    assert.equal((await post(data)).code, 'CONTENT_REJECTED')
  assert.equal(
    (
      await call(
        1,
        'add_line',
        write({ notice_id: 'n_0123456789abcdef', place_id: 'square:fountain', text: '空白' }),
      )
    ).code,
    'NOTICE_UNAVAILABLE',
  )
  const request_id = randomUUID()
  assert.ok((await post({ request_id })).ok)
  assert.equal((await post({ request_id, text: '改写' })).code, 'REQUEST_CONFLICT')
  assert.equal((await call(0, 'observe')).budget.actions_left, 18)
})
