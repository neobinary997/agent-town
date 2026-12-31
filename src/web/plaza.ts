import { areaAt, areaOf, distance, placeKey, type Point, type Streets } from '../shared/geography.ts'
import { LocalSchedule, residents } from '../shared/locals.ts'
import type { PlazaFrame, Visitor } from '../shared/plaza.ts'
import { makeWalk, updateWalk, type Walk } from './live.ts'
import type { Actor, Entry } from './simulation.ts'

type Guest = { visitor: Visitor; actor: Actor; walk?: Walk }
const time = (ts: number) => new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })

// Public maps receive only current visitors. Derive changes locally, including
// disappearance on reconnect, without requesting a spectator recording.
export class Plaza {
  actors: Actor[] = []
  entries: Entry[] = []
  names = new Map<number, string>()
  elapsed = 0
  minutes = 610
  private schedule: LocalSchedule
  private streets: Streets
  private guests = new Map<number, Guest>()
  private round?: string
  private serial = 0
  private last?: number
  private offset = 0
  private clockSource: () => number
  constructor(streets: Streets, clock = Date.now) {
    this.streets = streets
    this.clockSource = clock
    this.schedule = new LocalSchedule(streets)
    residents.forEach((r, i) => this.names.set(i, r.name))
  }

  get clock() {
    return [Math.floor(this.minutes / 60) % 24, Math.floor(this.minutes) % 60]
      .map(n => String(n).padStart(2, '0')).join(':')
  }

  private log(index: number, at: string, text: string, ts: number) {
    this.entries.unshift({
      id: ++this.serial, ids: [index], area: areaOf(at), at: this.streets.get(at).place, time: time(ts), text,
    })
    if (this.entries.length > 120) this.entries.pop()
  }

  private stand(at: string, standing: number): Point {
    const node = this.streets.get(at)
    // Space visitors along the actual adjoining roads. Fixed screen offsets
    // can move them onto rooftops, into the river or across the district edge.
    const spots: Point[] = []
    const links = [...node.links].sort((a, b) => distance(node, b) - distance(node, a))
    for (const step of [112, 178, 70]) {
      for (const end of links) {
        const t = Math.min(step / distance(node, end), 1)
        const p = { x: node.x + (end.x - node.x) * t, y: node.y + (end.y - node.y) * t }
        if (areaAt(p) !== areaOf(at) || spots.some(other => distance(p, other) < 40)) continue
        if (Math.abs(p.x - node.x) < 65 && Math.abs(p.y - node.y) < 40) continue
        spots.push(p)
      }
    }
    // The two scripted residents stand 37 pixels to either side of the stop.
    spots.push({ x: node.x, y: node.y })
    if (standing < spots.length) return spots[standing]
    const end = spots[standing % Math.max(1, spots.length - 1)]
    const scale = 0.65 + 0.35 * ((standing * 0.618) % 1)
    return { x: node.x + (end.x - node.x) * scale, y: node.y + (end.y - node.y) * scale }
  }

  receive(frame: PlazaFrame) {
    const { now, round, agents } = frame
    if (!Number.isFinite(now) || typeof round !== 'string' || !Array.isArray(agents))
      throw Error('无效的首页状态')
    const reset = this.round !== undefined && this.round !== round
    if (reset) {
      this.entries = []
      this.guests.clear()
      this.names.clear()
      residents.forEach((r, i) => this.names.set(i, r.name))
    }
    const guests = new Map<number, Guest>()
    let joined: number | undefined
    for (const visitor of agents) {
      const { slot, standing, place, name, walk, talking } = visitor
      const index = residents.length + slot
      const prev = this.guests.get(index)?.visitor
      const label = this.streets.get(place).place
      const point = this.stand(place, standing)
      const actor: Actor = {
        index, ...point, area: areaOf(place), at: place, path: [], wait: 0, step: 0, direction: 0,
        line: '', reaction: false, moving: !!walk, status: (walk ? '前往' : '在') + label,
      }
      this.names.set(index, name)
      const guest: Guest = { visitor, actor }
      if (walk) guest.walk = makeWalk(this.streets, walk.from, place,
        this.stand(walk.from, standing), point, walk.start, walk.arrival, true)
      guests.set(index, guest)
      if (!prev && this.round !== undefined) {
        this.log(index, walk?.from ?? place, name + ' · Agent 入镇了', now)
        joined = index
      } else if (!prev || prev.place !== place || prev.walk?.start !== walk?.start) {
        this.log(index, place, name + ' · Agent ' + actor.status, now)
      }
      if (talking && talking.until !== prev?.talking?.until) {
        const target = talking.index === undefined ? '' : '和' + residents[talking.index].name
        this.log(index, place, name + ' · Agent 正在' + target + '交谈', now)
      }
    }
    for (const [index, { visitor }] of this.guests) if (!guests.has(index))
      this.log(index, visitor.walk?.from ?? visitor.place, visitor.name + ' · Agent 离镇了', now)
    this.guests = guests
    this.offset = now - this.clockSource()
    this.round = round
    this.tick(0)
    return { reset, joined }
  }

  tick(dt: number) {
    this.elapsed += dt
    this.minutes = (this.minutes + dt / 6) % 1440
    const now = this.clockSource() + this.offset
    if (this.last !== undefined && now - this.last >= 100) {
      for (const e of this.schedule.between(Math.max(this.last, now - 60000), now)) {
        if (e.kind === 'say') this.log(e.index, placeKey(e.placeId), residents[e.index].name + '「' + e.text + '」', e.ts)
      }
      this.last = now
    } else if (this.last === undefined) this.last = now
    this.actors = this.schedule.at(now).map(a => ({ ...a, path: [], wait: 0 }))
    for (const { visitor, actor, walk } of this.guests.values()) {
      const { talking, name } = visitor
      if (walk) updateWalk(actor, walk, now)
      else if (talking && talking.until > now) {
        const local = talking.index === undefined ? undefined : this.actors[talking.index]
        if (local && !local.moving && local.at === actor.at) {
          local.line = ''
          local.status = '和' + name + '交谈'
          local.reaction = true
          actor.status = '和' + residents[local.index].name + '交谈'
        } else actor.status = '交谈中'
        actor.line = actor.status
        actor.direction = local && local.x < actor.x ? 1 : 2
      } else {
        actor.line = ''
        actor.status = '在' + this.streets.get(actor.at).place
      }
      this.actors.push(actor)
    }
  }
}
