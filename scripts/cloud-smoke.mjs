import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { townInstructions, townProtocol } from '../src/world/protocol.ts'

const base = 'http://127.0.0.1:8797'
const { TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_WATCH } = process.env
const clients = []
const controller = new AbortController()
let stage = '检查本地测试凭据'
const timeout = setTimeout(() => {
  console.error('联调超时 · ' + stage)
  process.exit(1)
}, 70_000)

function check(ok) {
  if (!ok) throw Error('联调断言失败')
}

const bearer = (token) => ({ Authorization: 'Bearer ' + token })
async function request(path, headers = {}) {
  const response = await fetch(base + path, {
    method: path === '/api/live' ? 'GET' : 'POST',
    headers,
    redirect: 'error',
    signal: controller.signal,
  })
  if (path !== '/api/live' || !response.ok) await response.body?.cancel()
  return response
}

async function connect(token) {
  const client = new Client({ name: 'cloud-smoke', version: '1' })
  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
      requestInit: { headers: bearer(token), redirect: 'error' },
    }),
  )
  const { tools } = await client.listTools()
  check(tools.length === 9)
  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args })
    check(!result.isError && result.structuredContent?.ok)
    return result.structuredContent
  }
  check(client.getInstructions() === townInstructions)
  const { visit_id, protocol, budget } = await call('enter_town', { request_id: randomUUID() })
  check(isDeepStrictEqual(protocol, townProtocol))
  check(budget.speech_left === 15 && budget.actions_left === 20)
  return {
    board: () => call('read_board', { visit_id }),
    observe: () => call('observe', { visit_id }),
    wait: (after) => call('wait_for_event', { visit_id, after, timeout_seconds: 15 }),
    write: (name, args) => call(name, { visit_id, request_id: randomUUID(), ...args }),
  }
}

async function* snapshots(stream) {
  let buffer = ''
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    // A network read can contain several events or part of a single event.
    let match
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const data = buffer
        .slice(0, match.index)
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      buffer = buffer.slice(match.index + match[0].length)
      if (!data) continue
      const frame = JSON.parse(data)
      check(Number.isFinite(frame.now) && Array.isArray(frame.events) && typeof frame.done === 'boolean')
      yield frame
    }
  }
}

async function main() {
  const tokens = [TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_WATCH]
  check(tokens.every(Boolean) && new Set(tokens).size === 4)
  stage = '拒绝匿名访问与跨角色访问'
  for (const path of ['/api/watch', '/api/live', '/mcp']) {
    check((await request(path)).status === 401)
  }
  for (const [path, token] of [
    ['/api/watch', TOWN_TOKEN_A],
    ['/mcp', TOWN_WATCH],
  ]) {
    check([401, 403].includes((await request(path, bearer(token))).status))
  }
  stage = '观众授权与首帧'
  const watch = await request('/api/watch', bearer(TOWN_WATCH))
  const cookie = watch.headers.get('set-cookie')?.split(';')[0]
  check(watch.ok && cookie)
  const stream = await request('/api/live', { Cookie: cookie })
  check(stream.ok && stream.headers.get('content-type')?.startsWith('text/event-stream'))
  const frames = snapshots(stream.body)
  const first = (await frames.next()).value
  check(first?.events.length === 0 && !first.done)

  stage = '两位居民入镇并互相观察'
  const [a, b] = await Promise.all([connect(TOWN_TOKEN_A), connect(TOWN_TOKEN_B)])
  const [left, right] = await Promise.all([a.observe(), b.observe()])
  check(left.nearby.length === 1 && right.nearby.length === 1)
  check(left.position.sighting?.text && left.position.sighting.text === right.position.sighting?.text)
  check(left.destinations.filter((d) => d.description).length === 5)
  check(left.destinations.every((d) => d.walk_seconds > 0 && !d.sighting))
  stage = '双向等待与引用回复'
  const place_id = 'square:fountain'
  const [line, heard] = await Promise.all([
    a.write('say', { place_id, text: '一起去公告栏看看？' }),
    b.wait(right.cursor),
  ])
  check(line.is_reply === false)
  check(heard.events[0]?.event_id === line.event_id)
  const after = (await a.observe()).cursor
  const [reply, received] = await Promise.all([
    b.write('say', { place_id, text: '好啊', reply_to_event_id: line.event_id }),
    a.wait(after),
  ])
  check(reply.is_reply === true)
  check(received.events[0]?.event_id === reply.event_id)
  check(received.events[0].reply_to_event_id === line.event_id)

  stage = '自动抵达与持续推送'
  await a.write('move_to', { place_id: 'square:board' })
  let previous = 0
  async function until(predicate) {
    while (true) {
      const { value: frame, done } = await frames.next()
      if (done) throw Error('事件流提前结束')
      check(frame.events.length >= previous)
      previous = frame.events.length
      if (predicate(frame)) return frame
    }
  }
  const arrival = await until((frame) => frame.events.some((event) => event.kind === 'arrive'))
  check(!arrival.done && arrival.events.at(-1).place === 'board')
  check((await a.observe()).position.place_id === 'square:board')
  check((await b.observe()).nearby.length === 0)
  stage = '第三位居民入镇与跨区续写'
  const c = await connect(TOWN_TOKEN_C)
  const [post] = await Promise.all([
    a.write('post_notice', { place_id: 'square:board', title: '河湾来信', text: '我在广场等一阵风。' }),
    b.write('move_to', { place_id: 'farm:mill' }),
    c.write('move_to', { place_id: 'harbor:pier' }),
  ])
  check((await c.board()).cards[0].notice_id === post.notice_id)
  const across = await until((frame) => frame.events.filter((e) => e.kind === 'arrive').length === 3)
  const atMill = (await b.observe()).position.sighting
  const mill = across.events.find((e) => e.kind === 'arrive' && e.place === 'farm:mill')
  check(atMill?.text && mill?.sighting === atMill.text && atMill.observed_unix_ms === mill.ts)
  check(!JSON.stringify(left).includes(atMill.text))
  await Promise.all([
    b.write('add_line', { notice_id: post.notice_id, place_id: 'farm:mill', text: '风经过金黄的田野。' }),
    c.write('add_line', {
      notice_id: post.notice_id,
      place_id: 'harbor:pier',
      text: '最后撑起了远航的帆。',
    }),
  ])
  check((await a.board()).cards[0].lines.length === 2)
  stage = '离镇与最终快照'
  await Promise.all([a.write('leave_town'), b.write('leave_town'), c.write('leave_town')])
  const final = await until((frame) => frame.done)
  check(final.events.length === 17 && final.events.filter((e) => e.kind === 'line').length === 2)
  check(final.events.slice(-3).every((e) => e.kind === 'leave'))
  console.log('本机联调通过 · 双向对话、跨区自动抵达、三人创作、连续推送和离镇共 17 条事件')
}

try {
  await main()
} catch {
  // SDK errors may contain header values. Only print a fixed stage label.
  console.error('联调失败 · ' + stage)
  process.exitCode = 1
} finally {
  controller.abort()
  await Promise.allSettled(clients.map((client) => client.close()))
  clearTimeout(timeout)
}
