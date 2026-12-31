import type { LiveEvent, Snapshot } from '../shared/events.ts'
import { areaAt, areaOf, distance, type Streets, type Point } from '../shared/geography.ts'
import type { Actor, Entry } from './simulation.ts'

const timeLabel = (ts: number) =>
  new Date(ts).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

// A replay has its own clock. Compress pauses between actions, keeping the
// same clock for concurrent walks and any messages sent during a walk.
function replayTimeline(events: LiveEvent[]): LiveEvent[] {
  const clock = new Map<number, number>()
  const changes = new Map<number, number>()
  const speeches = new Set<number>()
  for (const event of events) {
    changes.set(event.ts, (changes.get(event.ts) ?? 0) + Number(event.kind === 'move'))
    if (event.kind === 'move') changes.set(event.arrival, (changes.get(event.arrival) ?? 0) - 1)
    if (event.kind === 'say') speeches.add(event.ts)
  }
  const points = [...changes.keys()].sort((a, b) => a - b)
  let elapsed = 0
  let walking = 0
  for (let i = 0; i < points.length; i++) {
    const start = points[i - 1]
    if (i > 0) {
      const gap = points[i] - start
      walking += changes.get(start)!
      const speaking = speeches.has(start)
      const delay = walking ? Math.min(gap, 5000) : Math.min(gap, 1500)
      elapsed += Math.max(delay, speaking ? 3500 : 450)
    }
    clock.set(points[i], elapsed)
  }
  return events.map((e) =>
    e.kind === 'move'
      ? { ...e, ts: clock.get(e.ts)!, arrival: clock.get(e.arrival)! }
      : { ...e, ts: clock.get(e.ts)! },
  )
}

export type Walk = { start: number; end: number; route: Point[]; length: number }

export function makeWalk(
  streets: Streets, from: string, to: string, origin: Point, target: Point,
  start: number, end: number, includeStops = false,
): Walk {
  const route = streets.path(from, to).map(({ x, y }) => ({ x, y }))
  if (includeStops) {
    route.unshift(origin)
    route.push(target)
  } else {
    route[0] = origin
    route[route.length - 1] = target
  }
  const length = route.slice(1).reduce((sum, p, i) => sum + distance(route[i], p), 0)
  return { start, end, route, length }
}

export function updateWalk(actor: Actor, walk: Walk, now: number) {
  const progress = Math.min(1, (now - walk.start) / (walk.end - walk.start))
  let remaining = progress * walk.length
  actor.step = remaining
  for (let i = 1; i < walk.route.length; i++) {
    const a = walk.route[i - 1],
      b = walk.route[i]
    const length = distance(a, b)
    if (length === 0) continue
    if (remaining > length && i < walk.route.length - 1) {
      remaining -= length
      continue
    }
    const dx = b.x - a.x,
      dy = b.y - a.y
    actor.x = a.x + (dx * remaining) / length
    actor.y = a.y + (dy * remaining) / length
    actor.area = areaAt(actor)
    actor.direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 1) : dy > 0 ? 0 : 3
    break
  }
}

export class LiveTown {
  actors: Actor[] = []
  entries: Entry[] = []
  readonly names = new Map<number, string>()
  private readonly positions = new Map<number, number>()
  elapsed = 0
  minutes = 610
  replaying = false
  revision = 0
  private events: LiveEvent[] = []
  private timeline: LiveEvent[] = []
  private playbackSource: LiveEvent[] = []
  private consumed = 0
  private clockMs = 0
  private serverMs = 0
  private walks = new Map<number, Walk>()
  private speakingUntil = new Map<number, number>()

  readonly streets: Streets
  constructor(streets: Streets) {
    this.streets = streets
  }

  get clock() {
    return this.entries[0]?.time ?? ''
  }
  get canReplay() {
    return this.events.length > 0
  }
  get visibleCount() {
    return this.consumed
  }
  get visibleEvents() {
    return (this.replaying ? this.playbackSource : this.events).slice(0, this.consumed)
  }

  receive(snapshot: Snapshot) {
    const { events, now } = snapshot
    if (!Number.isFinite(now) || !Array.isArray(events)) throw Error('实时数据无效')
    for (const [i, e] of events.entries()) {
      if (
        !Number.isSafeInteger(e.slot) ||
        e.slot < 0 ||
        typeof e.name !== 'string' ||
        !Number.isFinite(e.ts) ||
        Math.abs(e.ts) > 8.64e15 ||
        !Number.isSafeInteger(e.id) ||
        e.id <= (events[i - 1]?.id ?? 0) ||
        !this.streets.nodes.has(e.place) ||
        !['enter', 'leave', 'arrive', 'say', 'response', 'move', 'notice', 'line'].includes(e.kind) ||
        ('sighting' in e &&
          ((e.kind !== 'enter' && e.kind !== 'arrive') ||
            typeof e.sighting !== 'string' || !e.sighting.trim() || e.sighting.length > 120)) ||
        (e.kind === 'say' && typeof e.text !== 'string') ||
        (e.kind === 'response' && (typeof e.text !== 'string' || typeof e.speaker !== 'string')) ||
        ((e.kind === 'notice' || e.kind === 'line') &&
          (typeof e.notice_id !== 'string' || typeof e.text !== 'string')) ||
        (e.kind === 'notice' && typeof e.title !== 'string') ||
        (e.kind === 'move' &&
          (!this.streets.nodes.has(e.from) ||
            !Number.isFinite(e.arrival) ||
            Math.abs(e.arrival) > 8.64e15 ||
            !(e.arrival > e.ts)))
      )
        throw Error('实时事件无效')
    }
    const reset = this.events.some((e, i) => e.id !== events[i]?.id || e.ts !== events[i]?.ts)
    this.events = events
    this.serverMs = now
    if (this.replaying) return
    if (reset) this.reset()
    this.timeline = events
    this.clockMs = now
    this.update()
  }

  private reset() {
    this.actors = []
    this.entries = []
    this.names.clear()
    this.positions.clear()
    this.consumed = 0
    this.clockMs = 0
    this.walks.clear()
    this.speakingUntil.clear()
    this.revision++
  }

  toggleReplay() {
    if (this.replaying) this.resume()
    else this.replay()
  }

  replay() {
    if (!this.canReplay) return
    this.reset()
    this.replaying = true
    this.playbackSource = this.events
    this.timeline = replayTimeline(this.playbackSource)
    this.update()
  }

  resume() {
    this.reset()
    this.replaying = false
    this.playbackSource = []
    this.timeline = this.events
    this.clockMs = this.serverMs
    this.update()
  }

  tick(dt: number) {
    this.elapsed += dt
    this.serverMs += dt * 1000
    this.clockMs += dt * 1000
    this.update()
    if (this.replaying && this.clockMs >= this.timeline.at(-1)!.ts + 2200) this.resume()
  }

  private stand(place: string, slot: number) {
    const { x, y } = this.streets.get(place)
    if (slot >= 3) {
      // Fill both sides of the square before spreading into a crowd. Large or
      // sparse IDs should not put a new arrival hundreds of places down the road.
      const position = this.positions.get(slot) ?? this.positions.size
      this.positions.set(slot, position)
      if (place === 'fountain' && position < 10) {
        const side = position % 2 ? 1 : -1
        const pair = Math.floor(position / 2)
        return {
          x: x + side * [178, 132, 226, 144, 240][pair],
          y: y + [0, -100, -100, 102, 102][pair],
        }
      }
      const angle = (position + 1) * Math.PI * (3 - Math.sqrt(5))
      const radius = 118 + 70 * (1 - 1 / Math.sqrt(1 + position / 8))
      return { x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius }
    }
    if (place === 'fountain') return { x: x + [-88, 88, 0][slot], y }
    return { x: x + [-37, 37, 0][slot], y: y + (slot === 2 ? 33 : 0) }
  }

  private apply(event: LiveEvent, ts: number) {
    const { id, slot, name, kind, place } = event
    const at = this.streets.get(place).place
    this.names.set(slot, name)
    let actor = this.actors.find((a) => a.index === slot)
    if (kind === 'response') {
      this.addEntry(id, ts, slot, place, event.speaker + '回应' + name + '「' + event.text + '」')
      return
    }
    if (kind === 'notice' || kind === 'line') {
      const text =
        kind === 'notice' ? name + '发布了《' + event.title + '》' : name + '续写了「' + event.text + '」'
      this.addEntry(id, ts, slot, place, text)
      return
    }
    if (kind === 'leave') {
      this.actors = this.actors.filter((a) => a.index !== slot)
      this.walks.delete(slot)
      this.speakingUntil.delete(slot)
    } else {
      if (!actor) {
        actor = {
          index: slot,
          area: areaOf(place),
          at: place,
          ...this.stand(place, slot),
          path: [],
          direction: 0,
          step: 0,
          status: '',
          line: '',
          reaction: false,
          wait: 0,
          moving: false,
        }
        this.actors.push(actor)
      }
      actor.at = place
      actor.area = areaOf(kind === 'move' ? event.from : place)
      actor.line = ''
      actor.moving = kind === 'move'
      actor.status = kind === 'move' ? '前往' + at : '在' + at
      if (kind !== 'say') actor.sighting = kind === 'move' ? undefined : event.sighting
      if (kind === 'move') {
        this.walks.set(slot, makeWalk(this.streets, event.from, place,
          this.stand(event.from, slot), this.stand(place, slot), event.ts, event.arrival))
      } else {
        this.walks.delete(slot)
        Object.assign(actor, this.stand(place, slot))
        actor.direction = [2, 1, 3][slot % 3]
        if (kind === 'say') {
          // Keep the latest line readable when messages are sent in quick succession.
          for (const other of this.actors) if (other.at === place) other.line = ''
          actor.line = event.text
          this.speakingUntil.set(slot, event.ts + 6500)
        }
      }
    }
    const text =
      kind === 'say'
        ? name + '「' + event.text + '」'
        : name + { enter: '进入小镇', move: '前往' + at, arrive: '抵达' + at, leave: '离开小镇' }[kind]
    this.addEntry(id, ts, slot, place, text, 'sighting' in event ? event.sighting : undefined)
  }

  private addEntry(id: number, ts: number, slot: number, place: string, text: string, sighting?: string) {
    const at = this.streets.get(place).place
    this.entries.unshift({ id, time: timeLabel(ts), area: areaOf(place), at, text, ids: [slot], sighting })
    if (this.entries.length > 120) this.entries.pop()
  }

  private update() {
    while (this.consumed < this.timeline.length && this.timeline[this.consumed].ts <= this.clockMs) {
      const source = this.replaying ? this.playbackSource : this.events
      this.apply(this.timeline[this.consumed], source[this.consumed].ts)
      this.consumed++
    }
    for (const actor of this.actors) {
      if (this.clockMs >= (this.speakingUntil.get(actor.index) ?? 0)) actor.line = ''
      const walk = this.walks.get(actor.index)
      if (!walk) continue
      updateWalk(actor, walk, this.clockMs)
    }
  }
}
