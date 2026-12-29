import { Streets, type Area, type Layout, type Point } from './simulation.ts'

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
