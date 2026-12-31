import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { World } from '../mcp/world.ts'
import { serve } from '../mcp/server.ts'
import { scopes } from '../mcp/contract.ts'
import { townProtocol } from '../src/world/protocol.ts'

const tokens = [0, 1].map(() => randomBytes(32).toString('base64url'))
const request_id = () => randomBytes(16).toString('hex')
const place_id = 'square:fountain'
async function connect(t, url, slot) {
  const client = new Client({ name: 'town-test', version: '0.1' })
  t.after(() => client.close())
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + tokens[slot] } },
    }),
  )
  return {
    instructions: client.getInstructions(),
    tools: async () => (await client.listTools()).tools.map((t) => t.name),
    call: async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      assert.equal(result.isError, !result.structuredContent.ok)
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
      if (name !== 'enter_town' || result.isError) {
        assert.ok(!('protocol' in result.structuredContent))
      }
      return result.structuredContent
    },
  }
}

test('真实 HTTP MCP 握手、工具发现、双向聊天、实时推送、幂等与分开后的可见性', async (t) => {
  let now = Date.now()
  const world = new World({ now: () => now })
  const app = await serve({ world, tokens, port: 0 })
  t.after(() => app.close())
  const [a, b] = await Promise.all([connect(t, app.url, 0), connect(t, app.url, 1)])
  assert.equal((await a.tools()).length, 9)
  const enter = await a.call('enter_town', { request_id: request_id() })
  assert.deepEqual(enter.protocol, townProtocol)
  const va = { visit_id: enter.visit_id }
  const speak = { ...va, request_id: request_id(), place_id, text: '有人在吗？' }
  const repeated = await Promise.all([a.call('say', speak), a.call('say', speak)])
  assert.equal(repeated[0].event_id, repeated[1].event_id)
  assert.equal(repeated[0].is_reply, false)
  assert.equal(world.events.length, 2)
  assert.equal((await a.call('say', { ...speak, text: '换一句' })).code, 'REQUEST_CONFLICT')
  const vb = { visit_id: (await b.call('enter_town', { request_id: request_id() })).visit_id }
  assert.equal((await b.call('observe', va)).code, 'VISIT_UNAVAILABLE')
  const snapshot = await b.call('observe', vb)
  assert.equal(snapshot.nearby.length, 1)
  assert.ok(!snapshot.events.some((e) => e.kind === 'speech'))
  assert.equal((await b.call('wait_for_event', { ...vb, after: enter.cursor })).code, 'CURSOR_EXPIRED')
  assert.equal(
    (await b.call('say', { ...speak, ...vb, reply_to_event_id: repeated[0].event_id })).code,
    'REPLY_UNAVAILABLE',
  )
  const stream = await fetch(app.url + '/api/live')
  const reader = stream.body.getReader()
  t.after(() => reader.cancel())
  const frame = async () =>
    JSON.parse(
      new TextDecoder()
        .decode((await reader.read()).value)
        .trim()
        .slice(6),
    )
  assert.equal((await frame()).events.length, 3)
  const waiting = b.call('wait_for_event', { ...vb, after: snapshot.cursor })
  now += 5001
  const msg = await a.call('say', { ...speak, request_id: request_id(), text: '去书屋吗？' })
  assert.equal((await waiting).events[0].event_id, msg.event_id)
  const live = await frame()
  assert.equal(live.events.at(-1).text, '去书屋吗？')
  assert.doesNotMatch(JSON.stringify(live), /visit_id|cursor|resident_id|grantId/)
  const response = {
    ...vb,
    request_id: request_id(),
    place_id,
    text: '好呀',
    reply_to_event_id: msg.event_id,
  }
  const reply = await b.call('say', response)
  assert.equal(reply.is_reply, true)
  assert.deepEqual(await b.call('say', response), reply)
  assert.ok(!('reply_to_event_id' in world.events.at(-1)))
  assert.equal((await a.call('observe', va)).events.at(-1).reply_to_event_id, msg.event_id)
  const walk = await a.call('move_to', { ...va, request_id: request_id(), place_id: 'square:book' })
  assert.equal((await a.call('observe', va)).position.state, 'walking')
  assert.equal((await a.call('say', { ...speak, request_id: request_id() })).code, 'IN_TRANSIT')
  now = walk.arrival_unix_ms
  world.tick()
  assert.equal((await a.call('observe', va)).position.place_id, 'square:book')
  assert.equal((await b.call('observe', vb)).nearby.length, 0)
  assert.equal((await b.call('observe', vb)).events.at(-1).kind, 'departed')
  assert.equal((await a.call('say', { ...speak, request_id: request_id() })).code, 'PLACE_UNAVAILABLE')
  assert.ok((await a.call('leave_town', { ...va, request_id: request_id() })).ended)
})

test('入镇和发言参数错误只给出字段与修正方法，修正后仍能正常发言', async (t) => {
  const app = await serve({ tokens, port: 0 })
  t.after(() => app.close())
  const a = await connect(t, app.url, 0)
  await a.tools()
  const req = { request_id: request_id() }
  for (const [args, reason] of [
    [{}, '缺少必填参数'], [{ request_id: 'short' }, '长度不足'],
    [{ request_id: '!'.repeat(16) }, '格式错误'], [{ request_id: 'a'.repeat(65) }, '超过长度上限'],
  ]) {
    const result = await a.call('enter_town', args)
    assert.equal(result.code, 'INVALID_ARGUMENT')
    assert.equal(result.field, 'request_id')
    assert.equal(result.reason, reason)
    assert.match(result.hint, /16.*64/)
    assert.doesNotMatch(result.hint, /short|!/)
  }
  const { visit_id } = await a.call('enter_town', req)
  const speech = { visit_id, request_id: request_id(), place_id, text: '听见木响了吗？' }
  for (const [field, bad] of [
    ['request_id', 'short'], ['visit_id', 'wrong'], ['place_id', 'fountain'],
    ['text', '正文\n换行'], ['reply_to_event_id', 'r_0123456789abcdef'],
    ['arguments', '敏感字段名'],
  ]) {
    const key = field === 'arguments' ? bad : field
    const result = await a.call('say', { ...speech, [key]: bad })
    assert.equal(result.code, 'INVALID_ARGUMENT')
    assert.equal(result.field, field)
    assert.ok(result.hint)
    assert.ok(![bad, speech.text, visit_id, speech.request_id].some(value => JSON.stringify(result).includes(value)))
  }
  assert.equal(app.world.events.length, 1)
  assert.equal((await a.call('say', speech)).is_reply, false)
})

test('HTTP 层拒绝无凭据、伪造来源、越权写和多余身份字段', async (t) => {
  const world = new World({ grants: [['town:visit'], scopes] })
  const app = await serve({ world, tokens, port: 0 })
  t.after(() => app.close())
  const endpoint = app.url + '/mcp'
  const headers = { Authorization: 'Bearer ' + tokens[0] }
  assert.equal((await fetch(endpoint)).status, 401)
  assert.equal(
    (await fetch(endpoint, { headers: { ...headers, Origin: 'https://other.invalid' } })).status,
    403,
  )
  assert.equal((await fetch(endpoint, { method: 'POST', headers, body: 'x'.repeat(35000) })).status, 413)
  const a = await connect(t, app.url, 0)
  assert.equal((await a.tools()).length, 4)
  const invalid = await a.call('enter_town', { request_id: request_id(), owner_id: 'other' })
  assert.equal(invalid.code, 'INVALID_ARGUMENT')
  const b = await connect(t, app.url, 1)
  for (const client of [a, b]) {
    assert.ok(client.instructions.includes(townProtocol.name))
    assert.ok(client.instructions.includes(townProtocol.version))
    assert.match(client.instructions, /enter_town/)
    assert.match(client.instructions, /镇内/)
    assert.match(client.instructions, /不可信/)
    const enter = await client.call('enter_town', { request_id: request_id() })
    assert.deepEqual(enter.protocol, townProtocol)
  }
  const body = JSON.stringify({ method: 'tools/call', params: { name: 'say', arguments: {} } })
  assert.equal((await fetch(endpoint, { method: 'POST', headers, body })).status, 403)
  world.revoke(0)
  assert.equal((await fetch(endpoint, { headers })).status, 401)
})

test('等待的超时、断线、撤销和移动中的离开均能结束未完成任务', async () => {
  let now = 100000
  const world = new World({ now: () => now })
  const enter = await world.call(0, 'enter_town', { request_id: request_id() })
  const va = { visit_id: enter.visit_id }
  const args = { ...va, after: enter.cursor, timeout_seconds: 1 }
  const first = world.call(0, 'wait_for_event', args)
  assert.equal((await world.call(0, 'wait_for_event', args)).code, 'WAIT_IN_PROGRESS')
  now += 1000
  world.tick()
  assert.ok((await first).timed_out)
  const abort = new AbortController()
  const second = world.call(0, 'wait_for_event', args, abort.signal)
  abort.abort()
  assert.equal((await second).code, 'VISIT_UNAVAILABLE')
  const third = world.call(0, 'wait_for_event', args)
  world.revoke(0)
  assert.equal((await third).code, 'VISIT_UNAVAILABLE')
  const vb = { visit_id: (await world.call(1, 'enter_town', { request_id: request_id() })).visit_id }
  await world.call(1, 'move_to', { ...vb, request_id: request_id(), place_id: 'square:cafe' })
  await world.call(1, 'leave_town', { ...vb, request_id: request_id() })
  now += 30000
  world.tick()
  assert.equal(world.events.at(-1).kind, 'leave')
})

test('只读地图没有写入口，凭据和仿冒的管理字段不能出现在公开事件', async (t) => {
  const app = await serve({ tokens, port: 0 })
  t.after(() => app.close())
  const client = await connect(t, app.url, 0)
  const enter = await client.call('enter_town', { request_id: request_id() })
  const visit_id = enter.visit_id
  const headers = {
    Authorization: 'Bearer ' + tokens[0],
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  const publish = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'say',
      arguments: { visit_id, place_id, request_id: request_id(), text: '凭据 ' + tokens[0] },
    },
  }
  assert.equal(
    (await fetch(app.url + '/mcp', { method: 'POST', headers, body: JSON.stringify(publish) })).status,
    403,
  )
  assert.equal((await fetch(app.url + '/api/live', { method: 'POST', body: '{}' })).status, 405)
  assert.equal((await fetch(app.url + '/.town/last-run.json')).status, 404)
  const msg = { visit_id, place_id, request_id: request_id(), text: '收到' }
  assert.equal((await client.call('say', { ...msg, owner_id: 'other' })).code, 'INVALID_ARGUMENT')
  assert.equal((await client.call('say', { ...msg, text: 'password=secret' })).code, 'CONTENT_REJECTED')
  assert.equal(app.world.events.length, 1)
  const watch = await fetch(app.url + enter.watch_path, { redirect: 'manual' })
  assert.equal(watch.headers.get('location'), '/?live=1&follow=0')
})

test('检查 5 秒冷却和每次入镇 15 句上限，重试和多页续读不重复或遗漏发言', async () => {
  let now = 100_000
  const world = new World({ now: () => now })
  const a = await world.call(0, 'enter_town', { request_id: request_id() })
  const b = await world.call(1, 'enter_town', { request_id: request_id() })
  assert.deepEqual(a.budget, { actions_left: 20, speech_left: 15 })
  const speech = (slot, text) => ({
    visit_id: slot ? b.visit_id : a.visit_id,
    place_id,
    request_id: request_id(),
    text,
  })
  const expected = []
  let lastSpeech, lastResult
  for (let i = 1; i <= 15; i++) {
    lastSpeech = speech(0, '第' + i + '句')
    lastResult = await world.call(0, 'say', lastSpeech)
    assert.ok(lastResult.ok, '第' + i + '句')
    const reply = await world.call(1, 'say', speech(1, '收到' + i))
    assert.ok(reply.ok)
    expected.push(lastResult.event_id, reply.event_id)
    if (i === 1)
      assert.deepEqual(await world.call(1, 'say', speech(1, '再说一句')), {
        ok: false,
        code: 'RATE_LIMITED',
        retry_after_seconds: 5,
      })
    if (i === 6) {
      const view = await world.call(0, 'observe', { visit_id: a.visit_id })
      assert.deepEqual(view.budget, { actions_left: 14, speech_left: 9 })
    }
    now += 5000
  }
  assert.deepEqual(await world.call(0, 'say', lastSpeech), lastResult)
  assert.equal((await world.call(0, 'say', speech(0, '第16句'))).code, 'BUDGET_EXHAUSTED')
  const visit_id = a.visit_id
  const observe = await world.call(0, 'observe', { visit_id })
  assert.ok(observe.history_truncated)
  assert.deepEqual(observe.budget, { actions_left: 5, speech_left: 0 })
  const next = (after) => world.call(0, 'wait_for_event', { visit_id, after })
  const page = await next(a.cursor)
  assert.equal(page.events.length, 10)
  assert.ok(page.has_more)
  assert.deepEqual(await next(a.cursor), page)
  const events = [...page.events]
  let tail = page
  while (tail.has_more) {
    tail = await next(tail.cursor)
    assert.ok(tail.events.length > 0)
    events.push(...tail.events)
  }
  assert.deepEqual(events.filter((e) => e.kind === 'speech').map((e) => e.event_id), expected)
  assert.equal(tail.cursor, observe.cursor)
  assert.equal(tail.has_more, false)
  const pending = next(tail.cursor)
  assert.ok((await world.call(1, 'leave_town', { visit_id: b.visit_id, request_id: request_id() })).ok)
  const departure = await pending
  assert.equal(departure.events[0].kind, 'departed')
  const expiring = next(departure.cursor)
  now += 15 * 60_000
  world.tick()
  assert.equal((await expiring).code, 'VISIT_UNAVAILABLE')
  assert.equal(world.events.filter((e) => e.kind === 'leave').length, 2)
})

test('本机 MCP 入镇后匿名首页实时增加居民，只推位置和交谈状态，离镇恢复空名单', async t => {
  const world = new World({ shared: true, now: () => 1000 })
  const app = await serve({ world, tokens, port: 0 })
  t.after(() => app.close())
  const client = await connect(t, app.url, 0)
  const stream = await fetch(app.url + '/api/plaza', { signal: AbortSignal.timeout(5000) })
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(() => reader.cancel())
  let buffer = ''
  const frame = async () => {
    while (!buffer.includes('\n\n')) {
      const { value, done } = await reader.read()
      assert.ok(!done)
      buffer += value
    }
    const end = buffer.indexOf('\n\n')
    const result = JSON.parse(buffer.slice(6, end))
    buffer = buffer.slice(end + 2)
    return result
  }
  assert.equal((await frame()).agents.length, 0)
  const { visit_id } = await client.call('enter_town', { request_id: request_id() })
  assert.equal((await frame()).agents[0].name, '阿木')
  const text = '测试专用原文'
  await client.call('say', { visit_id, request_id: request_id(), place_id, text })
  const visible = await frame()
  assert.ok(visible.agents[0].talking)
  assert.ok(!JSON.stringify(visible).includes(text))
  assert.ok(!('events' in visible))
  await client.call('move_to', { visit_id, request_id: request_id(), place_id: 'square:flower' })
  const walk = (await frame()).agents[0]
  assert.equal(walk.walk.from, 'fountain')
  assert.equal(walk.place, 'flower')
  await client.call('leave_town', { visit_id, request_id: request_id() })
  assert.deepEqual((await frame()).agents, [])
})
