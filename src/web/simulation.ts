import { Streets, distance, type Area, type Layout, type Point } from '../shared/geography.ts'
import { outings, residents, type Outing } from '../shared/locals.ts'

export type Actor = Point & {
  index: number
  area: Area
  at: string
  path: Point[]
  direction: number
  step: number
  status: string
  sighting?: string
  line: string
  reaction: boolean
  wait: number
  moving: boolean
}
export interface Entry {
  id: number
  time: string
  area: Area
  at: string
  text: string
  sighting?: string
  ids: number[]
}
interface Group extends Outing {
  stage: number
  elapsed: number
  speaking: boolean
  rounds: number
}
export class Town {
  streets: Record<Area, Streets>
  actors: Actor[] = []
  groups: Group[] = []
  entries: Entry[] = []
  elapsed = 0
  minutes = 610
  private serial = 0
  constructor(maps: Record<Area, Layout>, offsets?: Record<Area, Point>) {
    this.streets = {
      square: new Streets(maps.square),
      farm: new Streets(maps.farm),
      harbor: new Streets(maps.harbor),
      bay: new Streets(maps.bay),
    }
    if (offsets) {
      for (const area of Object.keys(this.streets) as Area[]) {
        for (const node of this.streets[area].nodes.values()) {
          node.x += offsets[area].x
          node.y += offsets[area].y
        }
      }
    }
    for (const trip of outings) {
      const group = { ...trip, stage: 0, elapsed: 0, speaking: false, rounds: 0 }
      this.groups.push(group)
      trip.ids.forEach((index, i) => {
        const at = trip.from[i],
          n = this.streets[trip.area].get(at)
        this.actors[index] = {
          index,
          area: trip.area,
          at,
          x: n.x + (i ? 37 : -37),
          y: n.y,
          path: [],
          direction: 0,
          step: 0,
          status: '在' + n.place,
          line: '',
          reaction: false,
          wait: 0,
          moving: false,
        }
      })
      if (group.from.every((at) => at === group.plan[0][0])) this.arrive(group)
      else this.depart(group, true)
    }
    this.tick(0)
  }
  get clock() {
    return [Math.floor(this.minutes / 60) % 24, Math.floor(this.minutes) % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')
  }
  private log(g: Group, text: string) {
    const at = this.streets[g.area].get(g.plan[g.stage][0]).place
    this.entries.unshift({ id: ++this.serial, time: this.clock, ids: g.ids, at, area: g.area, text })
    if (this.entries.length > 120) this.entries.pop()
  }
  private arrive(g: Group) {
    g.elapsed = 0
    g.speaking = true
    const [a, b] = g.ids.map((id) => this.actors[id])
    a.direction = a.x < b.x ? 2 : 1
    b.direction = a.x < b.x ? 1 : 2
    a.status = '和' + residents[b.index].name + '交谈'
    b.status = '和' + residents[a.index].name + '交谈'
    this.log(
      g,
      residents[a.index].name +
        '和' +
        residents[b.index].name +
        '在' +
        this.streets[g.area].get(a.at).place +
        '碰面了',
    )
  }
  private depart(g: Group, initial = false) {
    const streets = this.streets[g.area],
      key = g.plan[g.stage][0],
      dest = streets.get(key)
    g.elapsed = 0
    g.speaking = false
    const [first, second] = g.ids.map((id) => this.actors[id])
    const primary = streets.path(first.at, key)
    const exitEast = primary[1].x > primary[0].x
    const firstLeads = exitEast ? first.x > second.x : first.x < second.x
    const approachEast = dest.x > primary[primary.length - 2].x
    const firstOnRight = initial ? first.x > second.x : firstLeads === approachEast
    g.ids.forEach((index, i) => {
      const a = this.actors[index],
        route = streets.path(a.at, key)
      const sign = (i === 0) === firstOnRight ? 1 : -1
      a.line = ''
      a.reaction = false
      // Leave in travel order, so the two friends don't walk on top of each other.
      const lead = firstLeads ? 0 : 1
      a.wait = initial ? (index === 1 ? 2 : 0) : i === lead ? 0.3 : 2.55
      // Use opposite sides of each lane. At the meeting, take the nearest
      // unoccupied side first when approaching from opposite directions.
      a.path = route.slice(1).map((n, j) => {
        if (j === route.length - 2) return { x: n.x + sign * 37, y: n.y }
        const vertical = Math.abs(n.y - route[j].y) > Math.abs(n.x - route[j].x)
        return { x: n.x + sign * (vertical ? 10 : 3), y: n.y + sign * (vertical ? 3 : 8) }
      })
      a.at = key
      a.status = '前往' + dest.place
    })
  }
  private move(a: Actor, dt: number) {
    if (!a.path.length) return
    a.wait -= dt
    if (a.wait > 0) return
    const next = a.path[0],
      d = distance(a, next),
      delta = dt * 54
    if (d <= delta) {
      a.x = next.x
      a.y = next.y
      a.path.shift()
      if (!a.path.length) {
        a.direction = 0
        a.moving = false
        a.status = '在' + this.streets[a.area].get(a.at).place + '等人'
      }
      return
    }
    const dx = next.x - a.x,
      dy = next.y - a.y
    a.direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 1) : dy > 0 ? 0 : 3
    a.x += (dx * delta) / d
    a.y += (dy * delta) / d
    a.moving = true
    a.step += delta
  }
  tick(dt: number) {
    this.elapsed += dt
    this.minutes = (this.minutes + dt / 6) % 1440
    for (const a of this.actors) this.move(a, dt)
    for (const g of this.groups) {
      const [a, b] = g.ids.map((id) => this.actors[id])
      if (!g.speaking && !a.path.length && !b.path.length) this.arrive(g)
      if (!g.speaking) continue
      const [, first, reply, event] = g.plan[g.stage]
      const old = g.elapsed,
        t = (g.elapsed += dt)
      a.line = t < 3.6 ? first : ''
      b.line = t >= 3.8 && t < 7.5 ? reply : ''
      a.reaction = t > 7.5 && t < 9
      if (old < 3.8 && t >= 3.8) this.log(g, '「' + first + '」 「' + reply + '」')
      if (old < 7.5 && t >= 7.5)
        this.log(g, residents[a.index].name + '和' + residents[b.index].name + event)
      if (t >= 9.3) {
        g.stage = (g.stage + 1) % g.plan.length
        g.rounds++
        this.depart(g)
      }
    }
  }
}
