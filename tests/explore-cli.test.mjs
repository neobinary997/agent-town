import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exploration, ExploreWorld, localEnvironment } from '../scripts/explore.mjs'
import { runResident } from '../scripts/resident.mjs'
import { listTools } from '../mcp/contract.ts'

test('探索参数、环境与席位权限', () => {
  assert.throws(() => exploration(['--other'], {}), /--solo/)
  assert.throws(() => localEnvironment('snow'), /TOWN_ENVIRONMENT/)
  for (const value of [undefined, 'wind', 'rain', 'classic']) assert.equal(localEnvironment(value), value)
  const pair = exploration([], {})
  assert.equal(pair.length, 2)
  assert.notEqual(pair[0].goal, pair[1].goal)
  const duo = new ExploreWorld({ solo: false })
  for (const resident of duo.residents) assert.equal(listTools(resident.authority.scopes).length, 9)
  const solo = new ExploreWorld({ solo: true })
  assert.equal(solo.residents[1].authority.revoked, true)
  assert.deepEqual(listTools(solo.residents[0].authority.scopes).map(t => t.name).sort(),
    ['enter_town', 'leave_town', 'move_to', 'observe', 'wait_for_event'])
})

test('每席独立计数，保留第 40 次给离镇', async () => {
  const world = new ExploreWorld({ solo: false })
  const entered = await world.call(0, 'enter_town', { request_id: 'a'.repeat(16) })
  assert.equal(entered.ok, true)
  const visit_id = entered.visit_id
  for (let i = 1; i < 39; i++) await world.call(0, 'observe', { visit_id })
  assert.equal((await world.call(0, 'observe', { visit_id })).code, 'BUDGET_EXHAUSTED')
  const leave = { visit_id, request_id: 'b'.repeat(16) }
  assert.equal((await world.call(0, 'leave_town', leave)).ok, true)
  assert.equal((await world.call(0, 'leave_town', leave)).ended, true)
  assert.equal((await world.call(0, 'observe', { visit_id })).code, 'VISIT_UNAVAILABLE')
  assert.equal((await world.call(1, 'enter_town', { request_id: 'c'.repeat(16) })).ok, true)
})

test('模拟 CLI 核对私有委托、总结、独行工具和旧入口', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'explore-test-'))
  const original = process.env.PATH
  t.after(() => {
    process.env.PATH = original
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir
  const capture = join(dir, 'capture')
  writeFileSync(join(dir, 'codex'), `#!${process.execPath}
const fs = require('node:fs')
const token = process.env.TOWN_RESIDENT_TOKEN
fs.writeFileSync(${JSON.stringify(capture)}, JSON.stringify({
  prompt: fs.readFileSync(0, 'utf8'), args: process.argv, keys: Object.keys(process.env)
}))
console.log(JSON.stringify({type:'thread.started'}))
const secret = '私事正文 私人编号 ' + token
for (const [tool, data, key = 'structured_content'] of [
  ['say', {ok:true, is_reply:true, event_id:'e_same_speech_event'}],
  ['say', {ok:true, is_reply:true, event_id:'e_same_speech_event'}],
  ['say', {ok:true, is_reply:false}, 'structuredContent'],
  ['say', {ok:true}],
  ['say', {ok:false, code:'INVALID_ARGUMENT', field:'reply_to_event_id', reason:'格式错误', hint:secret}],
  ['move_to', {ok:false, code:'INVALID_ARGUMENT', field:secret, reason:secret}],
  [secret, {ok:false, code:'INVALID_ARGUMENT', field:'text'}],
  ['say', {ok:false, code:'REPLY_UNAVAILABLE'}],
  ['say', {ok:false, code:secret}],
]) {
  const item = {type:'mcp_tool_call', server:'town', tool, arguments:{text:secret},
    result:{[key]:data}, status:'completed'}
  if (data.code === secret) item.error = {message:secret}
  console.log(JSON.stringify({type:'item.completed',item}))
}
console.log(JSON.stringify({type:'error', message:secret}))
for (const [type,text] of [['reasoning','内部思考'],['agent_message','中间消息'],['agent_message','现场发现 '+token]])
  console.log(JSON.stringify({type:'item.completed',item:{type,text}}))
`, { mode: 0o700 })
  const logs = []
  t.mock.method(console, 'log', message => logs.push(message))
  t.mock.method(console, 'error', message => logs.push(message))
  const token = 'x'.repeat(43)
  async function invoke(slot, trip, river = false) {
    assert.ok(await runResident(slot, 'http://127.0.0.1:4177', token, new AbortController().signal, { river, trip }))
    const { prompt, args, keys } = JSON.parse(readFileSync(capture, 'utf8'))
    assert.ok(!keys.some(key => key.startsWith('TOWN_GOAL')))
    assert.ok(!args.join(' ').includes(token))
    const tools = JSON.parse(args.at(-2).match(/enabled_tools=(\[.*?\])/)[1])
    return { prompt, tools }
  }
  const env = { TOWN_GOAL_A: '甲的私事', TOWN_GOAL_B: '乙的私事' }
  const trips = exploration([], env)
  for (const [slot, trip] of trips.entries()) {
    const { prompt, tools } = await invoke(slot, trip)
    assert.ok(prompt.includes(trip.goal))
    assert.ok(!prompt.includes(trips[1-slot].goal))
    assert.doesNotMatch(prompt, /必须|喷泉|结伴|至少|主动认识/)
    assert.equal(tools.length, 9)
    assert.ok(logs.includes(['阿木', '小夏'][slot] + ' · town.say INVALID_ARGUMENT reply_to_event_id 格式错误'))
  }
  const solo = await invoke(0, exploration(['--solo'], env)[0])
  assert.equal(solo.tools.length, 5)
  assert.ok(!solo.tools.includes('say'))
  const pair = await invoke(0)
  assert.match(pair.prompt, /结伴/)
  assert.equal(pair.tools.length, 6)
  const cloud = await invoke(2, undefined, true)
  assert.match(cloud.prompt, /南港/)
  assert.equal(cloud.tools.length, 9)
  assert.equal(logs.filter(line => line.includes('现场发现 [redacted]')).length, 3)
  assert.equal(logs.filter(line => line.includes('引用 1 次，普通发言 1 次，未确认 1 次')).length, 4)
  assert.equal(logs.filter(line => line.endsWith('town.move_to INVALID_ARGUMENT')).length, 5)
  assert.doesNotMatch(logs.join('\n'), /私人编号|e_same_speech_event/)
  assert.doesNotMatch(logs.join('\n'), /内部思考|中间消息|私事|x{43}/)
})
