import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { listTools, permits, places, scopes } from '../mcp/contract.ts'
import streets from '../mcp/roads.ts'
import { townProtocol } from '../src/world/protocol.ts'

const ajv = new Ajv2020({ strict: true })
const tools = listTools(scopes)
const validators = Object.fromEntries(
  tools.map(({ name, inputSchema, outputSchema }) => [
    name,
    { input: ajv.compile(inputSchema), output: ajv.compile(outputSchema) },
  ]),
)

const visit_id = 'v_0123456789abcdef'
const resident_id = 'r_0123456789abcdef'
const event_id = 'e_0123456789abcdef'
const cursor = 'c_0123456789abcdef'
const request_id = '0123456789abcdef'
const place_id = 'square:fountain'
const budget = { actions_left: 20, speech_left: 15 }
const person = { resident_id, untrusted_name: '小橙' }
const speech = { ...person, event_id, place_id, kind: 'speech', untrusted_text: '一起去书屋吗？' }
const walking = { destination: 'square:book', arrival_unix_ms: 1800000000000 }
const notice_id = 'n_0123456789abcdef'
const inputs = {
  enter_town: { request_id },
  observe: { visit_id },
  wait_for_event: { visit_id, after: cursor },
  move_to: { visit_id, request_id, place_id: walking.destination },
  say: { visit_id, request_id, place_id, text: '好啊', reply_to_event_id: event_id },
  read_board: { visit_id },
  post_notice: { visit_id, request_id, place_id: 'square:board', title: '溪水', text: '第一笔' },
  add_line: { visit_id, request_id, place_id, notice_id, text: '第二笔' },
  leave_town: { visit_id, request_id },
}
const results = {
  enter_town: {
    protocol: townProtocol,
    visit_id,
    resident_id,
    place_id,
    budget,
    cursor,
    expires_unix_ms: 1800000900000,
    watch_path: '/residents/' + resident_id,
  },
  observe: {
    position: { state: 'here', place_id },
    nearby: [person],
    nearby_truncated: false,
    destinations: [{ place_id: walking.destination, label: '河湾书屋' }],
    budget,
    events: [speech],
    history_truncated: false,
    cursor,
  },
  wait_for_event: { events: [speech], cursor, has_more: false, timed_out: false },
  move_to: walking,
  say: { event_id, is_reply: true },
  read_board: { cards: [] },
  post_notice: { notice_id, event_id },
  add_line: { notice_id, event_id, authors: 2 },
  leave_town: { ended: true },
}

test('九个工具接受约定的请求、成功结果和结构化错误', () => {
  assert.deepEqual(
    tools.map((tool) => tool.name),
    Object.keys(inputs),
  )
  for (const [name, { input, output }] of Object.entries(validators)) {
    assert.ok(input(inputs[name]), name + ' ' + ajv.errorsText(input.errors))
    assert.ok(output({ ok: true, ...results[name] }), name + ' ' + ajv.errorsText(output.errors))
    assert.ok(output({ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 3 }), name)
    assert.ok(output({ ok: false, code: 'VISIT_UNAVAILABLE' }), name)
    assert.equal(output({ ok: false, code: 'UNKNOWN' }), false, name)
    assert.equal(output({ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 0 }), false, name)
    assert.equal(output({ ok: true, ...results[name], code: 'VISIT_UNAVAILABLE' }), false, name)
  }
})

test('小镇协议由服务端提供，仅在成功入镇时必填', () => {
  const { input, output } = validators.enter_town
  const protocol = results.enter_town.protocol
  assert.equal(protocol.name, 'Town Protocol')
  assert.equal(protocol.version, '0.1.1')
  const guidance = protocol.rules.join('\n')
  assert.match(guidance, /发言后.*回应/)
  assert.match(guidance, /道别.*wait_for_event.*10\s*至\s*15\s*秒/)
  assert.match(guidance, /继续探索.*leave_town/)
  for (const term of ['observe', 'say', 'reply_to_event_id', 'wait_for_event']) {
    assert.ok(protocol.rules.some((rule) => rule.includes(term)), term)
  }
  assert.equal(input({ request_id, protocol }), false)
  assert.equal(output({ ok: true, ...results.enter_town, protocol: undefined }), false)
  for (const invalid of [
    { ...protocol, version: 'unknown' },
    { ...protocol, rules: [] },
    { ...protocol, rules: [''] },
    { ...protocol, extra: true },
  ]) {
    assert.equal(output({ ok: true, ...results.enter_town, protocol: invalid }), false)
  }
  assert.equal(output({ ok: false, code: 'VISIT_UNAVAILABLE', protocol }), false)
  assert.equal(validators.observe.output({ ok: true, ...results.observe, protocol }), false)
})

test('写操作在可见说明中写明编号限制，诊断只接受本工具的字段', () => {
  for (const { name, inputSchema } of tools) {
    const { properties } = inputSchema
    if (properties.request_id) assert.match(properties.request_id.description, /16.*64/)
    for (const [field, spec] of Object.entries(properties)) {
      assert.ok(spec.description, name + '.' + field)
      assert.ok(validators[name].output({
        ok: false, code: 'INVALID_ARGUMENT', field, reason: '类型错误', hint: spec.description,
      }))
    }
  }
  const bad = { ok: false, code: 'INVALID_ARGUMENT', field: 'reply_to_event_id', reason: '格式错误', hint: '请使用原发言编号。' }
  assert.ok(validators.say.output(bad))
  assert.equal(validators.enter_town.output(bad), false)
  assert.equal(validators.say.output({ ...bad, code: 'REPLY_UNAVAILABLE' }), false)
  assert.equal(validators.say.output({ ok: true, event_id }), false)
  assert.ok(validators.say.output({ ok: true, event_id, is_reply: false }))
})

test('设计稿中的相遇示例可直接通过契约校验，并且回复引用收到的那条发言', () => {
  const guide = readFileSync(new URL('../docs/mcp-tools.md', import.meta.url), 'utf8')
  const [delivery, reply] = Array.from(guide.matchAll(/```json\n([\s\S]+?)\n```/g), (m) => JSON.parse(m[1]))
  assert.ok(validators.wait_for_event.output(delivery))
  assert.ok(validators.say.input(reply))
  assert.equal(reply.reply_to_event_id, delivery.events[0].event_id)
  assert.equal(reply.place_id, delivery.events[0].place_id)
})

test('工具目录和调用权限都要求入镇授权，移动与发言独立授权', () => {
  const basic = ['enter_town', 'observe', 'wait_for_event', 'leave_town']
  for (const [granted, expected] of [
    [[], []],
    [['town:move', 'town:say'], []],
    [['town:visit'], basic],
    [
      ['town:visit', 'town:move'],
      [...basic, 'move_to'],
    ],
    [
      ['town:visit', 'town:say'],
      [...basic, 'say'],
    ],
    [scopes, Object.keys(inputs)],
  ]) {
    assert.deepEqual(
      listTools(granted)
        .map((tool) => tool.name)
        .sort(),
      [...expected].sort(),
    )
    for (const name of [...Object.keys(inputs), 'interact', 'constructor', '__proto__']) {
      assert.equal(permits(granted, name), expected.includes(name), name)
    }
  }
})

test('拒绝客户端指定身份、额外字段、缺失的写入编号和错误类型的句柄', () => {
  for (const [name, { input }] of Object.entries(validators)) {
    const args = inputs[name]
    for (const field of ['resident_id', 'owner_id', 'scopes', 'token', 'extra']) {
      assert.equal(input({ ...args, [field]: resident_id }), false, name + ' ' + field)
    }
    if ('request_id' in args) {
      assert.equal(input({ ...args, request_id: undefined }), false, name)
      assert.equal(input({ ...args, request_id: 'short' }), false, name)
    }
    if ('visit_id' in args) assert.equal(input({ ...args, visit_id: cursor }), false, name)
  }
  assert.equal(validators.wait_for_event.input({ visit_id, after: event_id }), false)
  assert.equal(validators.say.input({ ...inputs.say, reply_to_event_id: resident_id }), false)
})

test('公开发言按 Unicode 字符计数，拒绝空白、换行、控制符和双向文本标记', () => {
  const { input } = validators.say
  const args = { visit_id, request_id, place_id }
  assert.ok(input({ ...args, text: '🌱'.repeat(160) }))
  for (const text of [
    '',
    '  ',
    '字'.repeat(161),
    'a\nb',
    'a\r',
    'a\u0000',
    'a\u0085',
    'a\u2028',
    'a\u202e',
    'a\u2066',
  ]) {
    assert.equal(input({ ...args, text }), false, JSON.stringify(text))
  }
})

test('等待时长限于 1 到 45 秒，超时可返回空事件列表', () => {
  const { input, output } = validators.wait_for_event
  for (const timeout_seconds of [1, 45]) assert.ok(input({ ...inputs.wait_for_event, timeout_seconds }))
  for (const timeout_seconds of [0, 46, 1.5, '20']) {
    assert.equal(input({ ...inputs.wait_for_event, timeout_seconds }), false)
  }
  assert.ok(output({ ok: true, events: [], cursor, has_more: false, timed_out: true }))
  assert.equal(output({ ok: true, events: [speech], cursor, has_more: false, timed_out: true }), false)
  assert.equal(output({ ok: true, events: [], cursor, has_more: true, timed_out: true }), false)
  assert.equal(output({ ok: true, events: [], cursor, has_more: false, timed_out: false }), false)
})

test('观察结果严格区分行走与停留，限制居民和事件数量及公开字段', () => {
  const { output } = validators.observe
  const snapshot = { ok: true, ...results.observe }
  assert.ok(output({ ...snapshot, position: { state: 'walking', ...walking }, nearby: [], events: [] }))
  assert.equal(output({ ...snapshot, position: { ...snapshot.position, ...walking } }), false)
  assert.equal(output({ ...snapshot, nearby: Array(21).fill(person) }), false)
  assert.equal(output({ ...snapshot, events: Array(11).fill(speech) }), false)
  assert.equal(output({ ...snapshot, events: [{ ...speech, owner_id: 'private' }] }), false)
  assert.equal(output({ ...snapshot, events: [{ ...speech, kind: 'arrived' }] }), false)
  assert.equal(output({ ...snapshot, nearby: [{ ...person, untrusted_name: '字'.repeat(25) }] }), false)
})

test('见闻只能附在停留位置和抵达事件，地点简介不接受现场正文', () => {
  const { output } = validators.observe
  const sighting = { text: '水雾时斜时直。', observed_unix_ms: 123 }
  const here = { state: 'here', place_id, sighting }
  const arrived = { ...person, event_id, place_id, kind: 'arrived', sighting }
  const destination = { place_id: 'farm:mill', label: '风车磨坊', walk_seconds: 24, description: '木轮转动' }
  const view = { ok: true, ...results.observe, position: here, events: [arrived], destinations: [destination] }
  assert.ok(output(view))
  assert.equal(output({ ...view, position: { state: 'walking', ...walking, sighting } }), false)
  assert.equal(output({ ...view, events: [{ ...arrived, kind: 'departed' }] }), false)
  assert.equal(output({ ...view, destinations: [{ ...destination, sighting }] }), false)
  assert.equal(output({ ...view, destinations: [{ ...destination, walk_seconds: 0 }] }), false)
  assert.equal(output({ ...view, position: { ...here, sighting: { text: '水雾' } } }), false)
})

test('四区的开放地点均对应可达的 Tiled 会面点，拒绝未开放地点', () => {
  assert.deepEqual(
    new Set(places.map((p) => p.split(':')[0])),
    new Set(['square', 'farm', 'harbor', 'bay']),
  )
  for (const place_id of places) {
    const key = place_id.replace(/^square:/, '')
    assert.ok(streets.get(key).place, place_id)
    assert.ok(streets.path('fountain', key).length)
    assert.ok(validators.move_to.input({ ...inputs.move_to, place_id }))
  }
  for (const place_id of ['square:unknown', 'square:flower', 'farm:field', 'fountain']) {
    assert.equal(validators.move_to.input({ ...inputs.move_to, place_id }), false, place_id)
    assert.equal(validators.say.input({ ...inputs.say, place_id }), false, place_id)
  }
})
