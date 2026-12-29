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
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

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

export const placeKey = (place: string) => place.replace(/^square:/, '')
export const placeId = (key: string) => (key.includes(':') ? key : 'square:' + key)

export const tileWidth = 1536
export const tileHeight = 1024
export const origins: Record<Area, Point> = {
  square: { x: 0, y: 0 },
  farm: { x: tileWidth, y: 0 },
  harbor: { x: 0, y: tileHeight },
  bay: { x: tileWidth, y: tileHeight },
}

export const areaOf = (key: string): Area =>
  key.startsWith('bay:')
    ? 'bay'
    : key.startsWith('farm:')
      ? 'farm'
      : key.startsWith('harbor:')
        ? 'harbor'
        : 'square'

export function areaAt({ x, y }: Point): Area {
  return y >= tileHeight ? (x >= tileWidth ? 'bay' : 'harbor') : x >= tileWidth ? 'farm' : 'square'
}

// The road exits on the painted maps line up at the eastern and southern edges.
// Keep the original square keys so earlier recordings still follow the same routes.
export class WorldStreets extends Streets {
  constructor(data: Record<Area, Layout>) {
    super(data.square)
    for (const area of ['farm', 'harbor', 'bay'] as const) {
      const { x, y } = origins[area]
      for (const node of new Streets(data[area]).nodes.values()) {
        node.x += x
        node.y += y
        node.name = area + ':' + node.name
        this.nodes.set(node.name, node)
      }
    }
    for (const [name, x, y] of [
      ['quay', 1431, 500],
      ['steps', 1512, 486],
      ['landing', 1568, 451],
    ] as const) {
      this.nodes.set(name, { name, x, y: y + tileHeight, place: '', links: [] })
    }
    for (const [start, end] of [
      ['field', 'farm:west'],
      ['south', 'harbor:north'],
      ['farm:pond', 'bay:north'],
      ['harbor:ship', 'quay'],
      ['quay', 'steps'],
      ['steps', 'landing'],
      ['landing', 'bay:west'],
    ]) {
      const a = this.get(start)
      const b = this.get(end)
      a.links.push(b)
      b.links.push(a)
    }
  }
}
