import type Phaser from 'phaser'
import type { Area } from './simulation.ts'
import { origins, tileWidth, tileHeight } from './geography.ts'

const details = {
  bay: {
    lamps: [
      [442, 240],
      [657, 194],
      [1162, 199],
    ],
    chimneys: [[264, 68]],
    trees: [
      [218, 44],
      [1430, 45],
    ],
    water: [
      [30, 820, 300, 182],
      [600, 767, 425, 226],
      [1145, 909, 330, 100],
    ],
  },
  square: {
    lamps: [
      [521, 438],
      [554, 438],
      [523, 601],
      [552, 601],
      [975, 436],
      [1006, 438],
      [986, 597],
      [1013, 598],
      [716, 333],
      [842, 333],
      [780, 168],
      [506, 340],
      [1021, 339],
    ],
    chimneys: [
      [476, 139],
      [1027, 36],
      [85, 751],
      [1085, 782],
      [1444, 770],
      [155, 262],
    ],
    water: [
      [1184, 16, 91, 59],
      [1201, 169, 49, 108],
      [1210, 275, 76, 184],
      [1240, 594, 76, 213],
      [1196, 838, 55, 171],
      [725, 503, 91, 36],
    ],
    trees: [
      [270, 665],
      [30, 289],
      [653, 8],
      [1127, 151],
      [1285, 849],
    ],
  },
  harbor: {
    lamps: [
      [101, 137],
      [702, 60],
      [830, 60],
      [702, 190],
      [832, 190],
      [698, 364],
      [839, 366],
      [397, 500],
      [432, 500],
      [650, 497],
      [679, 497],
      [857, 496],
      [894, 496],
      [1155, 500],
      [1188, 500],
      [668, 647],
      [865, 646],
      [648, 795],
      [894, 796],
      [1272, 329],
    ],
    chimneys: [],
    water: [
      [250, 792, 380, 222],
      [916, 805, 299, 214],
      [14, 691, 153, 74],
      [1369, 779, 156, 221],
      [4, 143, 30, 160],
    ],
    trees: [
      [411, 21],
      [908, 34],
      [1199, 63],
    ],
  },
  farm: {
    lamps: [
      [682, 381],
      [837, 383],
      [644, 535],
      [887, 535],
      [1011, 133],
      [458, 335],
      [573, 765],
    ],
    chimneys: [
      [445, 207],
      [1031, 39],
      [553, 645],
    ],
    water: [
      [1035, 770, 194, 148],
      [1229, 874, 88, 43],
    ],
    trees: [
      [104, 130],
      [1182, 139],
      [1402, 671],
      [542, 219],
      [891, 826],
    ],
  },
}

export class Atmosphere {
  drawing: Phaser.GameObjects.Graphics
  veil: Phaser.GameObjects.Rectangle
  lights: Phaser.GameObjects.Image[]
  evening: Phaser.GameObjects.Rectangle
  constructor(scene: Phaser.Scene) {
    this.drawing = scene.add.graphics().setDepth(2500)
    const width = tileWidth * 2
    const height = tileHeight * 2
    this.evening = scene.add
      .rectangle(width / 2, height / 2, width + 4, height + 4, 0xff8d3d)
      .setAlpha(0)
      .setDepth(2900)
    this.veil = scene.add
      .rectangle(width / 2, height / 2, width + 4, height + 4, 0x101944)
      .setAlpha(0)
      .setDepth(3000)
    const c = document.createElement('canvas')
    c.width = c.height = 144
    const ctx = c.getContext('2d')!,
      grad = ctx.createRadialGradient(72, 72, 0, 72, 72, 72)
    for (const [k, s] of [
      [0, '#fffacd'],
      [0.08, '#ffe49cdc'],
      [0.29, '#ffc04672'],
      [1, '#ffae2600'],
    ] as const)
      grad.addColorStop(k, s)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 144, 144)
    scene.textures.addCanvas('light', c)
    this.lights = Array.from(
      { length: Object.values(details).reduce((n, area) => n + area.lamps.length, 0) },
      () => scene.add.image(0, 0, 'light').setDepth(3100).setVisible(false),
    )
  }
  update(t: number, minutes: number) {
    const g = this.drawing
    const hour = minutes / 60,
      sun = Math.min(1, Math.max(0, Math.min((hour - 5) / 2, (20 - hour) / 2)))
    this.veil.setAlpha(0.57 * (1 - sun))
    this.evening.setAlpha(Math.sin(Math.PI * sun) * 0.23)
    g.clear()
    const areas = Object.keys(origins) as Area[]
    let light = 0
    for (const district of areas) {
      const { x, y } = origins[district]
      for (const pos of details[district].lamps) {
        const lamp = this.lights[light++]
        lamp.setVisible(sun < 1)
        lamp
          .setPosition(pos[0] + x, pos[1] + y)
          .setAlpha((1 - sun) * (0.94 + Math.sin(t * 4 + light) * 0.055))
      }
      g.save()
      g.translateCanvas(x, y)
      this.drawArea(district, t, sun)
      g.restore()
    }
    for (let i = light; i < this.lights.length; i++) this.lights[i].setVisible(false)
  }
  private drawArea(area: Area, t: number, sun: number) {
    const data = details[area],
      g = this.drawing
    for (const [x, y, w, h] of data.water) {
      for (let i = 0; i < (w * h) / 550; i++) {
        const phase = t * 0.95 + i * 0.372,
          f = phase % 1,
          n = Math.floor(phase)
        const a = x + Math.floor(w * ((i * 0.417 + n * 0.39) % 1)),
          b = y + Math.floor(h * ((i * 0.938 + n * 0.85) % 1))
        const intensity = Math.sin(Math.PI * f)
        g.fillStyle(0xf2ffff, intensity * 0.92).fillRect(a - 4, b, 7, 2)
        if (intensity > 0.84) g.fillRect(a - 1, b - 3, 2, 8)
      }
    }
    for (const [x, y] of data.chimneys)
      for (let j = 0; j < 4; j++) {
        const p = (t * 0.32 + j / 4 + x * 0.03) % 1
        g.fillStyle(0xfff9f4, (1 - p) * 0.68).fillCircle(
          x + p * 22 + 3 * Math.sin(t + p * 9),
          y - p * 53,
          4 + p * 7,
        )
      }
    for (const [x, y] of data.trees)
      for (let i = 0; i < 9; i++) {
        const f = (t * 0.1 + i * 0.247 + x / 96) % 1
        const ax = Math.floor(x + ((i * 47) % 100) - 40 + f * 73 + 15 * Math.sin(i + t * 1.4)),
          ay = Math.floor(y + f * 160)
        g.fillStyle(i % 2 ? 0xffd1dd : 0xffaab7, Math.sin(Math.PI * f))
          .fillRect(ax, ay, 4, 3)
          .fillRect(ax + 2, ay - 2, 3, 2)
      }
    if (area === 'square') {
      for (let i = 0; i < 24; i++) {
        const a = (2 * Math.PI * i) / 24
        const x = 770 + Math.cos(a) * 33,
          y = 469 + Math.sin(a) * 12,
          f = (t * 1.12 + i * 0.173) % 1
        if (i > 12 && i < 21) continue
        g.fillStyle(0xe6ffff, 0.83).fillRect(x + Math.cos(a) * f * 6, y + f * f * 49, 2, 2 + f * 5)
      }
      for (let i = 0; i < 8; i++) {
        const f = (t * 0.84 + i * 0.73) % 1,
          x = 728 + ((i * 31) % 87),
          y = 510 + ((i * 19) % 23)
        g.lineStyle(1.6, 0xc4ffff, 0.9 * (1 - f)).strokeEllipse(x, y, 4 + 15 * f, 2 + 6 * f)
      }
    }
    if (sun < 1)
      for (let i = 0; i < 65; i++) {
        const x = ((i * 71.49) % 1536) + Math.sin(t + i) * 9,
          y = ((i * 157.87) % 970) + 26 + Math.cos(t * 0.8 + i) * 7
        g.fillStyle(0xfff589, (1 - sun) * (0.5 + 0.5 * Math.sin(i + t * 2))).fillRect(x, y, 4, 4)
      }
  }
}
