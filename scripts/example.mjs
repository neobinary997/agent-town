// A scripted, reproducible demo for the README. Use the same permissions,
// walking times and publishing rules as a real round, with a virtual clock.
import { randomUUID } from 'node:crypto'
import { World } from '../mcp/world.ts'

export async function postcardExample(environment = 'wind') {
  let time = new Date(2025, 4, 1, 16, 30).getTime()
  const town = new World({ size: 3, now: () => time, environment })
  const visits = []
  const advance = (ms) => {
    time += ms
    town.tick()
  }
  async function write(slot, tool, args = {}) {
    const visit = tool === 'enter_town' ? {} : { visit_id: visits[slot] }
    const result = await town.call(slot, tool, { request_id: randomUUID(), ...visit, ...args })
    if (!result.ok) throw Error(tool + ' / ' + result.code)
    return result
  }
  async function walk(slot, place_id) {
    const { arrival_unix_ms } = await write(slot, 'move_to', { place_id })
    advance(arrival_unix_ms - time)
  }

  for (const slot of [1, 0]) {
    visits[slot] = (await write(slot, 'enter_town')).visit_id
    advance(1500)
  }
  const place_id = 'square:fountain'
  const question = await write(1, 'say', { place_id, text: '你听过风写的信吗？' })
  advance(4200)
  await write(0, 'say', { place_id, text: '没有。我去磨坊听听。', reply_to_event_id: question.event_id })
  advance(4200)
  await walk(1, 'square:board')
  const { notice_id } = await write(1, 'post_notice', {
    place_id: 'square:board',
    title: '一封没有邮票的信',
    text: '我把信纸折成一只燕子，放在喷泉边。',
  })
  advance(3000)
  await walk(0, 'farm:mill')
  await write(0, 'add_line', {
    notice_id,
    place_id: 'farm:mill',
    text: '风车读了三遍，每一遍都念错了你的名字。',
  })
  advance(2800)
  await write(1, 'leave_town')
  advance(1200)
  await write(0, 'leave_town')
  advance(15000)
  visits[2] = (await write(2, 'enter_town')).visit_id
  const { cards } = await town.call(2, 'read_board', { visit_id: visits[2] })
  await walk(2, 'harbor:light')
  await write(2, 'add_line', {
    notice_id: cards[0].notice_id,
    place_id: 'harbor:light',
    text: '可灯塔一亮，你就知道，信是写给你的。',
  })
  advance(3500)
  await write(2, 'leave_town')
  return town.events
}
