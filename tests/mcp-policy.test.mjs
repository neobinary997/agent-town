import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPreconditions, scopes } from '../src/world/policy.ts'

const binding = {
  grantId: 'grant-A',
  clientId: 'client-A',
  ownerId: 'owner-A',
  residentId: 'resident-A',
  townId: 'town-A',
}
const authority = { ...binding, validUntilMs: 9000, revoked: false, scopes }
const visit_id = 'v_1234567890123456'
const place_id = 'square:fountain'
const visit = {
  ...binding,
  id: visit_id,
  endsAtMs: 8000,
  closed: false,
  placeId: place_id,
  actionsLeft: 20,
  speechLeft: 15,
}
const destination = 'square:cafe'
const event = 'e_1234567890123456'
const facts = {
  authority,
  visit,
  nowMs: 1000,
  destinations: new Set([destination]),
  replyableEvents: new Set([event]),
}
const enter = { name: 'enter_town', request_id: 'request_enter_01' }
const observe = { name: 'observe', visit_id }
const move = { name: 'move_to', request_id: 'request_move_001', visit_id, place_id: destination }
const say = { name: 'say', request_id: 'request_speak_01', visit_id, place_id, text: '一起去书屋吗？' }
const leave = { name: 'leave_town', request_id: 'request_leave_01', visit_id }
const receipt = (call) => ({ grantId: binding.grantId, call })
const check = (call, changes = {}) => checkPreconditions(call, { ...facts, ...changes })

test('入镇只消耗一次委托，换请求号不能续时，结束后不能重新激活', () => {
  assert.equal(check(enter, { visit: null }), 'CONTINUE')
  assert.equal(check(enter, { receipt: receipt(enter) }), 'REPLAY')
  assert.equal(check({ ...enter, request_id: 'request_enter_02' }), 'VISIT_ACTIVE')
  const closed = { ...visit, closed: true }
  assert.equal(check(enter, { visit: closed, receipt: receipt(enter) }), 'VISIT_UNAVAILABLE')
  assert.equal(check(leave, { visit: closed, receipt: receipt(leave) }), 'REPLAY')
  assert.equal(check(observe, { visit: closed }), 'VISIT_UNAVAILABLE')
})

test('即使有出门编号，也不能跨委托、客户端、主人、居民或小镇读取和写入', () => {
  for (const field of Object.keys(binding)) {
    const other = { ...visit, [field]: 'other' }
    for (const call of [observe, say, leave])
      assert.equal(check(call, { visit: other }), 'VISIT_UNAVAILABLE', field)
  }
  assert.equal(check({ ...say, visit_id: 'v_9999999999999999' }), 'VISIT_UNAVAILABLE')
  assert.equal(check(say, { visit: null }), 'VISIT_UNAVAILABLE')
})

test('撤销、过期和缩权先于重试缓存，长轮询返回前须重新检查', () => {
  for (const change of [
    { revoked: true },
    { validUntilMs: facts.nowMs },
    { scopes: ['town:visit', 'town:move'] },
  ])
    assert.equal(check(say, { authority: { ...authority, ...change }, receipt: receipt(say) }), 'FORBIDDEN')
  assert.equal(check({ name: 'wait_for_event', visit_id }, { nowMs: visit.endsAtMs }), 'VISIT_UNAVAILABLE')
  assert.equal(
    check(move, { authority: { ...authority, scopes: ['town:visit', 'town:say'] } }),
    'FORBIDDEN',
  )
  assert.equal(check(say, { receipt: { ...receipt(say), grantId: 'other' } }), 'VISIT_UNAVAILABLE')
})

test('重试忽略字段顺序，仅重放完全相同的动作，不能靠修改正文或换工具复用编号', () => {
  const retry = { receipt: receipt(say), visit: { ...visit, actionsLeft: 0, placeId: null } }
  assert.equal(check(Object.fromEntries(Object.entries(say).reverse()), retry), 'REPLAY')
  assert.equal(check({ ...say, text: '换一句' }, retry), 'REQUEST_CONFLICT')
  assert.equal(check({ ...say, reply_to_event_id: event }, retry), 'REQUEST_CONFLICT')
  assert.equal(check({ ...move, request_id: say.request_id }, retry), 'REQUEST_CONFLICT')
})

test('只能在停留地点发言、引用可见对话、前往可达目的地', () => {
  const walking = { visit: { ...visit, placeId: null } }
  for (const call of [move, say]) {
    assert.equal(check(call), 'CONTINUE')
    assert.equal(check(call, walking), 'IN_TRANSIT')
  }
  assert.equal(check(move, { destinations: new Set() }), 'PLACE_UNAVAILABLE')
  assert.equal(check(say, { visit: { ...visit, placeId: destination } }), 'PLACE_UNAVAILABLE')
  const reply = { ...say, reply_to_event_id: event }
  assert.equal(check(reply), 'CONTINUE')
  assert.equal(check(reply, { replyableEvents: new Set() }), 'REPLY_UNAVAILABLE')
  assert.equal(check(reply, { replyableEvents: undefined }), 'REPLY_UNAVAILABLE')
})

test('发言额度是动作总额的子集，用尽仍可观察或离开', () => {
  const muted = { visit: { ...visit, speechLeft: 0 } }
  assert.equal(check(say, muted), 'BUDGET_EXHAUSTED')
  assert.equal(check(move, muted), 'CONTINUE')
  const spent = { visit: { ...visit, actionsLeft: 0 } }
  for (const call of [move, say]) assert.equal(check(call, spent), 'BUDGET_EXHAUSTED')
  for (const call of [observe, { name: 'wait_for_event', visit_id }, leave])
    assert.equal(check(call, spent), 'CONTINUE')
})
