import { residents } from './residents.ts'

export type Area = 'square' | 'harbor' | 'farm' | 'bay'
export const places: Record<Area, string> = {
  square: '中央广场',
  farm: '东郊农园',
  harbor: '南港码头',
  bay: '海湾邮局',
}
export interface Point {
  x: number
  y: number
}
interface Node extends Point {
  name: string
  place: string
  links: Node[]
}
interface LayoutObject extends Point {
  name: string
  point?: boolean
  properties?: { name: string; value: string }[]
  polyline?: Point[]
}
export type Layout = { layers: { type: string; objects?: LayoutObject[]; image?: string }[] }
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

// The same authored waypoint graph drives movement, meetings and place names.
export class Streets {
  nodes = new Map<string, Node>()
  constructor(data: Layout) {
    const objects = data.layers.flatMap((layer) => layer.objects ?? [])
    for (const o of objects.filter((o) => o.point)) {
      this.nodes.set(o.name, {
        name: o.name,
        x: o.x,
        y: o.y,
        place: o.properties?.find((p) => p.name === 'place')?.value ?? '',
        links: [],
      })
    }
    for (const o of objects.filter((o) => o.polyline)) {
      let prev: Node | undefined
      for (const p of o.polyline!) {
        const n = [...this.nodes.values()].find((n) => distance(n, { x: o.x + p.x, y: o.y + p.y }) < 1)
        if (!n) throw Error('路线上缺少节点 ' + o.name)
        if (prev) {
          prev.links.push(n)
          n.links.push(prev)
        }
        prev = n
      }
    }
  }
  get(key: string) {
    const node = this.nodes.get(key)
    if (!node) throw Error('地点不存在 ' + key)
    return node
  }
  path(start: string, end: string): Node[] {
    const a = this.get(start),
      b = this.get(end)
    const cost = new Map([[a, 0]]),
      previous = new Map<Node, Node>(),
      queue = new Set([a])
    while (queue.size) {
      const current = [...queue].reduce((n, m) => (cost.get(n)! < cost.get(m)! ? n : m))
      if (current === b) {
        const result = [b]
        while (result[0] !== a) result.unshift(previous.get(result[0])!)
        return result
      }
      queue.delete(current)
      for (const next of current.links) {
        const value = cost.get(current)! + distance(current, next)
        if (value >= (cost.get(next) ?? Infinity)) continue
        cost.set(next, value)
        previous.set(next, current)
        queue.add(next)
      }
    }
    throw Error('道路不连通 ' + start + ' → ' + end)
  }
}

type Meeting = [at: string, line: string, answer: string, detail: string]
type Outing = { area: Area; ids: [number, number]; from: [string, string]; plan: Meeting[] }
const outings: Outing[] = [
  {
    area: 'square',
    ids: [0, 2],
    from: ['fountain', 'fountain'],
    plan: [
      ['fountain', '我什么都能修！', '那你修不修故事？', '聊起了修故事的点子'],
      ['board', '借我一张纸吧。', '好，来写第一张告示！', '贴出了征集故事的告示'],
      ['book', '这本书少了最后一页。', '我们一起写个结尾？', '在书架上发现一本缺页的书'],
      ['cafe', '主角要不要开家店？', '就叫「故事修理铺」！', '给故事里的小店取了名'],
      ['clock', '钟楼敲响时开张？', '等一下，我带了新稿！', '交换了各自的故事结尾'],
      ['gw', '听听这个新结局？', '好啊，我正想听呢。', '在集市旁读完了故事'],
    ],
  },
  {
    area: 'square',
    ids: [1, 3],
    from: ['flower', 'cafe'],
    plan: [
      ['corner', '尝尝我种的薄荷？', '配柠檬塔刚刚好！', '想出了薄荷柠檬塔的配方'],
      ['garden', '这枝玫瑰送你。', '谢谢，我去拿小饼干！', '交换了鲜花和饼干'],
      ['sw', '今天的风有点甜。', '是我的面包出炉啦。', '闻到了刚出炉的面包香'],
      ['fruit', '这些草莓真香！', '留一篮做果酱吧。', '一起挑选了新鲜草莓'],
      ['flower', '窗边还缺一盆花。', '用我的小茶壶来种！', '给花店布置了新橱窗'],
      ['ge', '给蜜蜂也留点花吧。', '嗯，我来浇水。', '给集市旁的花浇了水'],
    ],
  },
  {
    area: 'square',
    ids: [4, 5],
    from: ['bridge', 'book'],
    plan: [
      ['se', '有你的明信片！', '是海盐寄来的！', '签收了南港寄来的明信片'],
      ['bridge', '这里能看见小鱼。', '等我画下它的影子。', '一起在桥上找到了小鱼'],
      ['field', '画一张田园风景吧！', '我来帮你贴到镇上！', '商量着画一张农园海报'],
      ['rose', '花瓣飘到信封上了。', '就用它做邮票吧。', '收集了一片蔷薇花瓣'],
      ['gardenE', '海报画完了吗？', '明天还要画新的一张！', '在花径上卷好了海报'],
      ['orchard', '你的画寄去哪里？', '南港，寄给海盐。', '约好了下一趟送信的时间'],
    ],
  },
  {
    area: 'harbor',
    ids: [6, 7],
    from: ['cross', 'cross'],
    plan: [
      ['cross', '今天的风向不错。', '要去看海豚吗？', '在码头商量出海时间'],
      ['pier', '缆绳都系好了吗？', '还差一个水手结。', '一起检查了船上的缆绳'],
      ['boat', '看，蓝色的帆！', '是从北方回来的船。', '认出了远方的商船'],
      ['fish', '今天收获怎么样？', '一筐虾，还有颗珍珠！', '在鱼市称了今天的收获'],
      ['light', '灯塔的灯芯该换了。', '我正好带了一盒。', '给灯塔换了新灯芯'],
      ['ship', '新船该叫什么呀？', '叫它小泡沫号！', '给新船取了名字'],
    ],
  },
  {
    area: 'farm',
    ids: [8, 9],
    from: ['cross', 'cross'],
    plan: [
      ['cross', '第一筐苹果归谁？', '送给镇上的孩子吧！', '给镇里的孩子留了一筐苹果'],
      ['seed', '今年试试种蓝莓？', '我帮你留一块地。', '一起挑选了新的种子'],
      ['road', '风车今天转得真快！', '磨点小麦给糖糖吧。', '约好给糖糖送面粉'],
      ['north', '玉米长得比我还高。', '快到收获的时候了。', '数了数成熟的玉米'],
      ['sheep', '小羊又来蹭我了。', '它惦记你的苹果呢。', '一起探望牧场的小羊'],
      ['pond', '鸭子们都到齐了吗？', '一二三，正好！', '在池塘边数了数鸭子'],
    ],
  },
]
export type Actor = Point & {
  index: number
  area: Area
  at: string
  path: Point[]
  direction: number
  step: number
  status: string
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
