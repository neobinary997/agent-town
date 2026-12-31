import { LocalSchedule, residents as locals } from '../shared/locals.ts'
import { placeKey, type Streets } from '../shared/geography.ts'
import type { LiveEvent } from '../shared/events.ts'
import type { PlazaFrame, Visitor } from '../shared/plaza.ts'
import { distribute } from './feed.ts'
import { here, id, type Resident } from './residents.ts'

type Reply = { ts: number; slot: number; index: number; placeId: string; replyTo: string; text: string }
export type EncounterState = { round: string; since: number; pending: Reply[] }

const person = (index: number) => ({
  resident_id: 'r_town_local_resident_' + locals[index].id,
  untrusted_name: locals[index].name,
})
const tips = [
  '钟楼的齿轮刚上过油，去听听钟声吧。',
  '花店门口的薄荷发了新芽，可以去闻闻。',
  '河湾书屋里有本缺了结尾的故事，我正琢磨怎么写。',
  '面包店有刚出炉的柠檬塔，路过来尝一块吧。',
  '有信要寄吗？去海湾邮局看看吧。',
  '石拱桥上能看见水里的倒影，很适合画画。',
  '想看海的话，从码头走到灯塔下，视野最好。',
  '鱼市今天很热闹，要不要去逛一逛？',
  '风车磨坊的叶片转起来了，顺着田间小路就能找到。',
  '鸭池边有一排树，走累了可以去歇脚。',
]
function answer(index: number, text: string, place: string) {
  const local = locals[index]
  if (/再见|拜拜|回见|告辞/.test(text)) return '回头见，路上慢走！'
  if (/看海|海边|灯塔|码头/.test(text)) return '沿南街去南港，站在灯塔下就能看到海。'
  if (/读书|安静|书屋/.test(text)) return '想安静读书，可以去中央广场的河湾书屋。'
  if (/花店|买花/.test(text)) return '小夏的花店在中央广场，门前摆着花盆。'
  if (/磨坊|农园|风车/.test(text)) return '从广场过石拱桥，往东郊农园走就能看见风车磨坊。'
  if (/哪里|哪儿|推荐|去哪|附近/.test(text)) return tips[index]
  return '你好，我是' + local.role + local.name + '。很高兴在' + place + '遇见你！' + tips[index]
}

export class Encounters {
  readonly schedule: LocalSchedule
  readonly state: EncounterState
  constructor(roads: Streets, now: number, saved?: EncounterState) {
    this.schedule = new LocalSchedule(roads)
    this.state = saved ?? { round: id('round'), since: now, pending: [] }
  }

  nearby(place: string, now: number) {
    return this.schedule.at(now).filter(a => a.placeId === place)
      .map(a => ({ ...person(a.index), resident_type: 'local' }))
  }

  hear(r: Resident, placeId: string, label: string, text: string, eventId: string, now: number, reference?: string) {
    const original = reference && r.feed.find(f => f.event.event_id === reference)?.event
    const present = this.schedule.at(now).filter(a => a.placeId === placeId)
    const listener = original
      ? present.find(a => person(a.index).resident_id === original.resident_id)
      : present.find(a => text.includes(locals[a.index].name)) ?? present[0]
    r.talking = { until: now + 6500, index: listener?.index }
    if (!listener) return
    this.state.pending.push({
      ts: now + 1200, index: listener.index, slot: r.slot, placeId, replyTo: eventId,
      text: answer(listener.index, text, label),
    })
  }

  nextWake(agents: Resident[]) {
    let next = this.state.pending[0]?.ts ?? Infinity
    const waiting = agents.filter(r => r.wait && r.visit?.placeId)
    if (waiting.length) {
      const until = Math.min(next, Math.max(...waiting.map(r => r.wait!.until)))
      const change = this.schedule.between(this.state.since, until)
        .find(e => waiting.some(r => here(r, e.placeId)))
      if (change) next = change.ts
    }
    return next
  }

  // The engine splits delayed ticks at Agent arrivals. An earlier conversation
  // must never be delivered to someone who only arrived later in the tick.
  advance(until: number, agents: Resident[], events: LiveEvent[]) {
    if (until <= this.state.since) return false
    const since = this.state.since
    this.state.since = until
    const changes = agents.some(r => r.visit?.placeId && !r.visit.closed)
      ? this.schedule.between(since, until) : []
    const replies = this.state.pending.filter(p => p.ts <= until)
    this.state.pending = this.state.pending.slice(replies.length)
    let changed = replies.length > 0
    for (const e of [...changes, ...replies].sort((a, b) => a.ts - b.ts)) {
      if (!agents.some(r => here(r, e.placeId))) continue
      if ('replyTo' in e) {
        const agent = agents[e.slot]
        if (!here(agent, e.placeId) || this.schedule.at(e.ts)[e.index].placeId !== e.placeId) continue
        events.push({
          id: events.length + 1, ts: e.ts, slot: e.slot, name: agent.name,
          place: placeKey(e.placeId), kind: 'response', speaker: locals[e.index].name, text: e.text,
        })
      }
      const kind = 'replyTo' in e || e.kind === 'say' ? 'speech' : e.kind === 'arrive' ? 'arrived' : 'departed'
      distribute(agents, {
        event_id: id('e'), ...person(e.index), place_id: e.placeId, kind,
        ...(kind === 'speech' ? { untrusted_text: e.text } : {}),
      }, 'replyTo' in e ? e.replyTo : undefined)
      changed = true
    }
    return changed
  }
}

// Whitelist public fields, including nested ones. No history or free-form speech.
export function plazaFrame(now: number, shared?: Encounters, residents: Resident[] = []): PlazaFrame {
  const agents: Visitor[] = []
  if (!shared) return { now, round: '', agents }
  for (const { slot, name, standing, visit, trip, talking, authority } of residents) {
    if (!visit || visit.closed || authority.revoked || visit.endsAtMs <= now) continue
    const agent: Visitor = { slot, name, standing: standing ?? slot, place: placeKey(trip?.to ?? visit.placeId!) }
    if (trip) agent.walk = { from: placeKey(trip.from), start: trip.start!, arrival: trip.arrival }
    else if (talking && talking.until > now) agent.talking = { index: talking.index, until: talking.until }
    agents.push(agent)
  }
  return { now, round: shared.state.round, agents }
}
