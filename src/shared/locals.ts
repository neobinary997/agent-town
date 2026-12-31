import { distance, placeKey, type Area, type Point, type Streets } from './geography.ts'

export const residents = [
  { id: 'amu', name: '阿木', role: '修理匠', color: '#db8b30' },
  { id: 'xia', name: '小夏', role: '花艺师', color: '#47996c' },
  { id: 'mo', name: '墨墨', role: '作家', color: '#7f5b9f' },
  { id: 'tang', name: '糖糖', role: '烘焙师', color: '#d96c68' },
  { id: 'lin', name: '林野', role: '邮差', color: '#407bb9' },
  { id: 'qiao', name: '乔乔', role: '画家', color: '#bc528d' },
  { id: 'haiyan', name: '海盐', role: '船长', color: '#325481' },
  { id: 'paopao', name: '泡泡', role: '渔夫', color: '#289e9e' },
  { id: 'songguo', name: '松果', role: '农夫', color: '#cb7934' },
  { id: 'yezi', name: '叶子', role: '果农', color: '#83a83c' },
]

type Meeting = [at: string, line: string, answer: string, detail: string]
export type Outing = { area: Area; ids: [number, number]; from: [string, string]; plan: Meeting[] }
export const outings: Outing[] = [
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
export const localPlaces = outings.flatMap(({ area, plan }) => plan.map(([at]) => area + ':' + at))

export type LocalEvent = {
  ts: number
  index: number
  kind: 'arrive' | 'depart' | 'say'
  placeId: string
  text?: string
}

type Walk = {
  depart: number
  arrive: number
  points: Point[]
  lengths: number[]
}

type Stop = {
  placeId: string
  label: string
  start: number
  lines: [string, string]
  walks: [Walk, Walk]
}

type Cycle = {
  group: Outing
  stops: Stop[]
  events: LocalEvent[]
  duration: number
}

const speed = 54 / 1000
const secondLine = 3800
const conversation = 9300

function makeWalk(route: Point[], startSide: number, endSide: number, depart: number): Walk {
  const points = route.map((node, i) => {
    if (i === 0) return { x: node.x + startSide * 37, y: node.y }
    if (i === route.length - 1) return { x: node.x + endSide * 37, y: node.y }
    const prev = route[i - 1]
    const vertical = Math.abs(node.y - prev.y) > Math.abs(node.x - prev.x)
    return { x: node.x + endSide * (vertical ? 10 : 3), y: node.y + endSide * (vertical ? 3 : 8) }
  })
  const lengths = points.slice(1).map((point, i) => distance(points[i], point))
  const arrive = depart + Math.ceil(lengths.reduce((sum, length) => sum + length, 0) / speed)
  return { depart, arrive, points, lengths }
}

function makeCycle(streets: Streets, group: Outing): Cycle {
  const { area, plan, ids } = group
  const stops: Stop[] = []
  const events: LocalEvent[] = []
  let start = 0
  let side = -1
  // A pair can swap sides over one lap. In that case a second lap restores the initial stance.
  do {
    for (const [i, [at, first, reply]] of plan.entries()) {
      const placeId = area + ':' + at
      const next = area + ':' + plan[(i + 1) % plan.length][0]
      const route = streets.path(placeKey(placeId), placeKey(next))
      const exitEast = route[1].x > route[0].x
      const approachEast = route.at(-1)!.x > route.at(-2)!.x
      const firstLeads = exitEast === (side === 1)
      const endSide = firstLeads === approachEast ? 1 : -1
      const walks: [Walk, Walk] = [
        makeWalk(route, side, endSide, start + conversation + (firstLeads ? 300 : 2550)),
        makeWalk(route, -side, -endSide, start + conversation + (firstLeads ? 2550 : 300)),
      ]
      stops.push({ placeId, label: route[0].place, start, lines: [first, reply], walks })
      events.push(
        { ts: start, index: ids[0], kind: 'say', placeId, text: first },
        { ts: start + secondLine, index: ids[1], kind: 'say', placeId, text: reply },
      )
      for (const [j, walk] of walks.entries()) {
        events.push(
          { ts: walk.depart, index: ids[j], kind: 'depart', placeId },
          { ts: walk.arrive, index: ids[j], kind: 'arrive', placeId: next },
        )
      }
      start = Math.max(walks[0].arrive, walks[1].arrive)
      side = endSide
    }
  } while (side !== -1)
  return { group, stops, events: events.sort((a, b) => a.ts - b.ts), duration: start }
}

function walking(walk: Walk, time: number) {
  const step = (time - walk.depart) * speed
  let remaining = step
  for (const [i, length] of walk.lengths.entries()) {
    if (remaining > length) {
      remaining -= length
      continue
    }
    const a = walk.points[i]
    const b = walk.points[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 1) : dy > 0 ? 0 : 3
    return { x: a.x + dx * remaining / length, y: a.y + dy * remaining / length, direction, step }
  }
  throw Error('行程时间超出路线长度')
}

function position(cycle: Cycle, phase: number, slot: number) {
  const { group, stops } = cycle
  let current = stops.length - 1
  while (stops[current].start > phase) current--
  const stop = stops[current]
  const next = stops[(current + 1) % stops.length]
  const walk = stop.walks[slot]
  const elapsed = phase - stop.start
  const index = group.ids[slot]
  const base = { index, area: group.area, line: '', reaction: false }
  if (phase >= walk.depart && phase < walk.arrive) {
    return {
      ...base, ...walking(walk, phase), at: placeKey(next.placeId), placeId: null,
      status: '前往' + next.label, moving: true,
    }
  }
  const waiting = phase >= walk.arrive
  const location = waiting ? next : stop
  const point = waiting ? walk.points.at(-1)! : walk.points[0]
  const talking = !waiting && elapsed < conversation
  const partner = group.ids[1 - slot]
  const line = talking && (slot === 0 ? elapsed < 3600 : elapsed >= secondLine && elapsed < 7500)
  return {
    ...base, ...point, at: placeKey(location.placeId), placeId: location.placeId, moving: false, step: 0,
    direction: talking ? (point.x < stop.walks[1 - slot].points[0].x ? 2 : 1) : 0,
    status: talking ? '和' + residents[partner].name + '交谈' : '在' + location.label + '等人',
    line: line ? stop.lines[slot] : '',
    reaction: slot === 0 && elapsed >= 7500 && elapsed < 9000,
  }
}

// The server and every viewer sample the same periodic routes using Unix milliseconds.
export class LocalSchedule {
  private readonly cycles: Cycle[]

  constructor(streets: Streets) {
    this.cycles = outings.map((group) => makeCycle(streets, group))
  }

  at(ms: number) {
    const actors: ReturnType<typeof position>[] = []
    for (const cycle of this.cycles) {
      const phase = ((ms % cycle.duration) + cycle.duration) % cycle.duration
      for (const [slot, index] of cycle.group.ids.entries()) actors[index] = position(cycle, phase, slot)
    }
    return actors
  }

  between(afterMs: number, throughMs: number): LocalEvent[] {
    const result: LocalEvent[] = []
    for (const { duration, events } of this.cycles) {
      for (let lap = Math.floor(afterMs / duration); lap <= Math.floor(throughMs / duration); lap++) {
        for (const event of events) {
          const ts = lap * duration + event.ts
          if (ts > afterMs && ts <= throughMs) result.push({ ...event, ts })
        }
      }
    }
    return result.sort((a, b) => a.ts - b.ts)
  }
}
