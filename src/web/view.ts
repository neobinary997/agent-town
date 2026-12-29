import Phaser from 'phaser'
import { Town, type Actor } from './simulation.ts'
import {
  WorldStreets,
  areaAt,
  origins,
  places,
  tileHeight as H,
  tileWidth as W,
  type Area,
  type Layout,
  type Point,
} from '../shared/geography.ts'
import { LiveTown } from './live.ts'
import { makeResidentSheet, residents } from './residents.ts'
import { Atmosphere } from './ambient.ts'
import { pixel } from './icons.ts'

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const maps = Object.keys(origins) as Area[]
const embedded: Partial<Record<Area, { map: Layout; image: string }>> = JSON.parse(
  document.getElementById('offline')?.textContent || '{}',
)
export const background = (area: Area) => embedded[area]?.image ?? './maps/' + area + '.webp'
export const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!

interface Pawn {
  label: HTMLDivElement
  chip: HTMLButtonElement
  speech: HTMLDivElement
  shadow: Phaser.GameObjects.Ellipse
  sprite: Phaser.GameObjects.Image
  heart: HTMLCanvasElement
}
export class TownScene extends Phaser.Scene {
  sim!: Town | LiveTown
  live?: LiveTown
  readonly recording = document.getElementById('recording')?.textContent
  readonly watching = !!this.recording || new URLSearchParams(location.search).get('live') === '1'
  private lastFocus = ''
  private placeTitle = ''
  private movingFocus = -1
  private autoFocus = true
  private readonly worldWidth = W * 2
  private readonly worldHeight = H * 2
  land!: Phaser.GameObjects.Image
  effects!: Atmosphere
  area: Area = 'square'
  tracked = -1
  stopped = false
  speed = 1
  center = { x: 768, y: 515 }
  k = 1
  private zoomTarget = 1
  private baseZoom = 1
  private people: Pawn[] = []
  private clickedMap = false
  private mini = el<HTMLCanvasElement>('#mini')
  private miniTerrain = document.createElement('canvas')
  private miniLast = -1
  private effectLast = -1
  onReady = () => {}
  onUI = () => {}
  onBackground = () => {}
  onSelection = () => {}

  preload() {
    this.load.on('progress', (n: number) => {
      el<HTMLProgressElement>('progress').value = n
    })
    this.load.on('loaderror', () => {
      el('#loading b').textContent = '地图加载失败，请刷新重试'
    })
    for (const a of maps) {
      this.load.json(a, embedded[a]?.map ?? './maps/' + a + '.tmj')
      this.load.image(a, background(a))
    }
  }
  create() {
    const data = Object.fromEntries(maps.map((a) => [a, this.cache.json.get(a)])) as Record<Area, Layout>
    if (this.watching) this.live = new LiveTown(new WorldStreets(data))
    this.mini.setAttribute('aria-label', '全镇缩略图，拖动可移动视角')
    this.sim = this.live ?? new Town(data, origins)
    this.land = this.add.image(0, 0, this.worldMap()).setOrigin(0)
    this.miniTerrain.width = this.mini.width
    this.miniTerrain.height = this.mini.height
    this.drawMiniTerrain()
    this.effects = new Atmosphere(this)
    this.people = residents.slice(0, this.watching ? 3 : residents.length).map((r, index) => {
      const sheet = makeResidentSheet(index)
      const texture = this.textures.addCanvas(r.id, sheet)!
      for (let i = 0; i < 16; i++) texture.add(i, 0, (i % 4) * 32, Math.floor(i / 4) * 40, 32, 40)
      texture.setFilter(Phaser.Textures.FilterMode.NEAREST)
      const sprite = this.add.image(0, 0, r.id, 0).setOrigin(0.5, 0.95)
      const shadow = this.add.ellipse(0, 0, 38, 11, 0x402524, 0.31).setDepth(1)
      const label = document.createElement('div')
      label.className = 'actor'
      const chip = document.createElement('button')
      chip.className = 'actor-btn'
      const name = document.createElement('span')
      name.className = 'name'
      chip.append(name)
      chip.onclick = () => this.follow(this.tracked === index ? -1 : index)
      const speech = document.createElement('div')
      speech.className = 'bubble'
      speech.hidden = true
      speech.append(document.createElement('span'))
      const heart = pixel('heart')
      heart.className = 'heart'
      heart.hidden = true
      label.append(chip, speech, heart)
      el('#labels').append(label)
      return { sprite, shadow, label, chip, speech, heart }
    })
    this.resize()
    this.scale.on('resize', () => this.resize())
    this.bindCamera()
    this.onReady()
    this.update(0, 0)
    el('#loading').hidden = true
    el('#hud').hidden = false
  }
  private worldMap() {
    const map = document.createElement('canvas')
    map.width = this.worldWidth
    map.height = this.worldHeight
    const ctx = map.getContext('2d')!
    const source = (area: Area) => this.textures.get(area).getSourceImage() as HTMLImageElement
    for (const area of maps) ctx.drawImage(source(area), origins[area].x, origins[area].y)
    this.joins(ctx, source('square'))
    // Blend the road surfaces and the water where neighboring tiles meet.
    for (const [x, y, width, height] of [
      [W - 12, 484, 24, 72],
      [724, H - 12, 88, 24],
      [W + 728, H - 12, 74, 24],
      [W - 12, H + 790, 24, H - 790],
    ]) {
      const strip = ctx.getImageData(x, y, width, height)
      const pixels = strip.data
      const original = pixels.slice()
      for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
          const offset = width < height ? i : j
          const mix = Math.max(0, 0.5 - Math.abs(offset - 11.5) / 23)
          const px = (j * width + i) * 4
          const mirror = (width < height ? j * width + width - i - 1 : (height - j - 1) * width + i) * 4
          for (let c = 0; c < 3; c++) pixels[px + c] += (original[mirror + c] - pixels[px + c]) * mix
        }
      }
      ctx.putImageData(strip, x, y)
    }
    this.textures.addCanvas('town', map)
    return 'town'
  }

  private joins(ctx: CanvasRenderingContext2D, trees: HTMLImageElement) {
    // Draw crowns across the edge of the districts. The three road exits stay clear.
    let seed = 27
    const noise = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const crown = (x: number, y: number, r: number) => {
      ctx.save()
      ctx.translate(x, y)
      if (noise() < 0.5) ctx.scale(-1, 1)
      ctx.beginPath()
      for (let i = 0; i < 64; i++) {
        const angle = (i * Math.PI) / 32
        const d = r * (1 + 0.07 * Math.sin(angle * 7) + noise() * 0.07)
        ctx.lineTo(Math.cos(angle) * d, Math.sin(angle) * d * 0.76)
      }
      ctx.closePath()
      ctx.clip()
      const [cx, cy, radius] =
        noise() < 0.12 ? [293, 698, 45] : noise() < 0.5 ? [395, 774, 25] : [1137, 944, 22]
      ctx.drawImage(
        trees,
        cx - radius,
        cy - radius * 0.76,
        radius * 2,
        radius * 1.52,
        -r * 1.2,
        -r * 0.92,
        r * 2.4,
        r * 1.84,
      )
      ctx.restore()
    }
    for (let x = 0; x < this.worldWidth; x += 26 + noise() * 10) {
      if (Math.abs((x % W) - 764) < 72) continue
      const roof = (x > 430 && x < 665) || (x > 1045 && x < 1250)
      crown(x, H + (roof ? -11 : 0) + noise() * 10 - 5, roof ? 23 : 26 + noise() * 14)
    }
    for (let y = 0; y < H + 422; y += 22 + noise() * 12) {
      if (y > 451 && y < 581) continue
      crown(W + noise() * 18 - 9, y, 24 + noise() * 12)
    }
    // A short diagonal stone stair from the shipyard to the coastal lane.
    ctx.save()
    ctx.translate(W - 26, H + 485)
    ctx.rotate(-0.48)
    ctx.lineJoin = 'round'
    for (let j = -2; j <= 8; j++) {
      const x = j * 10
      ctx.fillStyle = '#875138'
      ctx.fillRect(x - 1, -29, 12, 58)
      ctx.fillStyle = '#d69668'
      ctx.fillRect(x, -27, 10, 54)
      for (const y of [-24, -8, 8]) {
        ctx.fillStyle = '#ffe3b6'
        ctx.fillRect(x, y, 8, 15)
        ctx.fillStyle = '#facd97'
        ctx.fillRect(x + 2, y + 2, 6, 13)
      }
    }
    ctx.restore()
  }
  private resize() {
    const { width, height } = this.scale
    this.baseZoom = Math.max(width / W, height / H)
    this.k = this.zoomTarget = this.baseZoom * (width < 720 ? 1 : 1.09)
    this.miniLast = -1
  }
  overview() {
    this.follow(-1)
    this.center = { x: W, y: H }
    this.zoomTarget = this.limits.low
  }
  change(area: Area) {
    this.follow(-1)
    this.center = { x: origins[area].x + W / 2, y: origins[area].y + H / 2 }
    this.zoomTarget = this.baseZoom
  }
  follow(index: number) {
    this.movingFocus = -1
    this.autoFocus = false
    const a = this.sim.actors.find((actor) => actor.index === index)
    if (a) {
      this.zoomTarget = Math.max(this.baseZoom * 1.28, 1.45)
    }
    this.tracked = a ? index : -1
    this.onSelection()
  }
  get limits() {
    const low = Math.max(this.scale.width / this.worldWidth, this.scale.height / this.worldHeight)
    return { low, high: Math.max(2.4, this.baseZoom * 2.35) }
  }
  zoom(factor: number) {
    this.autoFocus = false
    this.movingFocus = -1
    this.zoomTarget = clamp(this.zoomTarget * factor, this.limits.low, this.limits.high)
  }
  home() {
    this.follow(-1)
    this.autoFocus = true
    this.lastFocus = ''
    this.center = { x: 768, y: 515 }
    this.zoomTarget = this.baseZoom * (this.scale.width < 720 ? 1 : 1.09)
  }
  focusPlace(key: string) {
    if (!this.live) return
    const { x, y } = this.live.streets.get(key)
    this.follow(-1)
    this.center = { x, y }
    this.zoomTarget = Math.max(this.baseZoom * 1.24, 1.3)
  }
  projectPlace(key: string): Point {
    const { x, y } = this.live!.streets.get(key)
    return {
      x: this.scale.width / 2 + (x - this.center.x) * this.k,
      y: this.scale.height / 2 + (y - this.center.y) * this.k,
    }
  }
  private bindCamera() {
    const canvas = this.game.canvas
    const fingers = new Map<number, Point>()
    let gap = 0,
      last: Point = { x: 0, y: 0 },
      motion = 0
    const pinch = () => {
      const pts = [...fingers.values()]
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
    }
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId)
      last = { x: e.clientX, y: e.clientY }
      fingers.set(e.pointerId, last)
      motion = 0
      if (fingers.size === 2) {
        gap = pinch()
        motion = 20
      }
    })
    canvas.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return
      const now = { x: e.clientX, y: e.clientY }
      fingers.set(e.pointerId, now)
      if (fingers.size === 2) {
        const d = pinch()
        if (gap > 0) this.zoom(d / gap)
        gap = d
      } else {
        const dx = now.x - last.x,
          dy = now.y - last.y
        motion += Math.abs(dx) + Math.abs(dy)
        if (motion > 4) {
          this.autoFocus = false
          this.movingFocus = -1
          if (this.tracked !== -1) this.follow(-1)
          this.center.x -= dx / this.k
          this.center.y -= dy / this.k
        }
      }
      last = now
    })
    const release = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return
      if (fingers.size) last = [...fingers.values()][0]
      else if (motion < 5) this.onBackground()
    }
    canvas.addEventListener('pointerup', release)
    canvas.addEventListener('pointercancel', release)
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        const ratio = e.deltaMode === 1 ? 20 : 1
        this.zoom(Math.exp(-e.deltaY * ratio * (e.ctrlKey ? 0.012 : 0.0018)))
      },
      { passive: false },
    )
    const relocate = (e: PointerEvent) => {
      if (!this.clickedMap) return
      this.autoFocus = false
      this.movingFocus = -1
      if (this.tracked !== -1) this.follow(-1)
      const r = this.mini.getBoundingClientRect()
      this.center.x = ((e.clientX - r.left) * this.worldWidth) / r.width
      this.center.y = ((e.clientY - r.top) * this.worldHeight) / r.height
      this.zoomTarget = Math.max(this.zoomTarget, this.baseZoom * 1.42)
    }
    this.mini.onpointerdown = (e) => {
      this.clickedMap = true
      this.mini.setPointerCapture(e.pointerId)
      relocate(e)
    }
    this.mini.onpointermove = relocate
    this.mini.onlostpointercapture = () => {
      this.clickedMap = false
    }
  }
  private drawMiniTerrain() {
    const ctx = this.miniTerrain.getContext('2d')!
    ctx.drawImage(
      this.land.texture.getSourceImage() as HTMLImageElement,
      0,
      0,
      this.mini.width,
      this.mini.height,
    )
  }
  private drawMini() {
    const ctx = this.mini.getContext('2d')!
    const w = this.mini.width,
      h = this.mini.height
    ctx.drawImage(this.miniTerrain, 0, 0)
    const x = (this.center.x * w) / this.worldWidth,
      y = (this.center.y * h) / this.worldHeight
    const width = (this.scale.width * w) / this.worldWidth / this.k,
      height = (this.scale.height * h) / this.worldHeight / this.k
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.rect(x - width / 2, y - height / 2, width, height)
    ctx.fillStyle = '#301e1b88'
    ctx.fill('evenodd')
    ctx.strokeStyle = '#fffbd8'
    ctx.lineWidth = 4
    ctx.strokeRect(x - width / 2 + 2, y - height / 2 + 2, width - 4, height - 4)
    for (const a of this.sim.actors) {
      const px = (a.x * w) / this.worldWidth,
        py = (a.y * h) / this.worldHeight
      ctx.beginPath()
      ctx.arc(px, py, this.tracked === a.index ? 9 : 6, 0, Math.PI * 2)
      ctx.fillStyle = this.tracked === a.index ? '#fffc67' : residents[a.index].color
      ctx.fill()
      ctx.strokeStyle = '#ffffef'
      ctx.lineWidth = 2.5
      ctx.stroke()
    }
  }
  private drawActor(a: Actor) {
    const { sprite, shadow, label, chip, speech, heart } = this.people[a.index]
    const { width, height } = this.scale
    // Let walkers pass on their right without moving the meeting markers.
    let dx = 0,
      dy = 0
    if (a.moving)
      for (const other of this.sim.actors) {
        if (a === other || (!this.live && a.area !== other.area)) continue
        const gap = Math.hypot(other.x - a.x, other.y - a.y)
        const give = clamp((68 - gap) / 40, 0, 1)
        const side = other.moving && a.direction === other.direction ? (a.index > other.index ? 1 : -1) : 1
        if (a.direction === 0 || a.direction === 3) dx += give * side * (a.direction === 0 ? -15 : 15)
        else dy += give * side * (a.direction === 1 ? -19 : 19)
      }
    const footX = a.x + clamp(dx, -15, 15),
      footY = a.y + clamp(dy, -19, 19)
    const x = Math.round(width / 2 + (footX - this.center.x) * this.k)
    const y = Math.round(height / 2 + (footY - this.center.y) * this.k)
    const scale = clamp(1.57, 1.06 / this.k, 2.2 / this.k)
    const size = Math.round(36 * scale * this.k)
    const visible = x >= -8 && x <= width + 8 && y >= 0 && y < height + size
    label.hidden = !visible
    sprite.setVisible(visible)
    shadow.setVisible(visible)
    if (!visible) return
    const selected = this.tracked === a.index
    const name = this.live ? this.live.names[a.index] : residents[a.index].name
    if (chip.firstElementChild!.textContent !== name) {
      chip.firstElementChild!.textContent = name
      chip.setAttribute('aria-label', '跟随' + name)
    }
    const step = a.moving ? Math.floor(a.step / 8) % 4 : 0
    sprite
      .setPosition(footX, footY)
      .setScale(scale)
      .setFrame(a.direction * 4 + step)
      .setDepth(100 + footY)
    shadow.setPosition(footX, footY - 1).setScale(scale / 1.57)
    label.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    label.style.setProperty('--size', size + 'px')
    label.style.zIndex = String(Math.floor(y) + (a.line ? 2000 : 0) + (selected ? 1000 : 0))
    label.classList.toggle('active', selected)
    chip.setAttribute('aria-pressed', String(selected))
    speech.hidden = !a.line || y < size + 60
    const words = speech.firstElementChild as HTMLSpanElement
    if (a.line && words.textContent !== a.line) words.textContent = a.line
    if (!speech.hidden) {
      const radius = speech.offsetWidth / 2 + 6
      const offset = clamp(x, radius, width - radius) - x
      speech.style.marginLeft = offset + 'px'
      speech.style.setProperty('--tail', clamp(-offset, 18 - radius, radius - 18) + 'px')
      if (this.live) {
        const available = y - size - 120
        words.style.maxHeight = Math.max(42, Math.min(available, height * 0.35)) + 'px'
      }
    }
    heart.hidden = !a.reaction
  }
  update(time: number, delta: number) {
    if (!this.sim) return
    const dt = Math.min(delta, 80) / 1000
    if (!this.stopped) this.sim.tick(this.live && !this.live.replaying ? delta / 1000 : dt * this.speed)
    if (this.live) {
      const entry = this.live.entries[0]
      const key = this.live.revision + ':' + entry?.id
      if (key !== this.lastFocus) {
        this.lastFocus = key
        const actor = this.live.actors.find((a) => a.index === entry?.ids[0])
        this.movingFocus = this.autoFocus && actor ? actor.index : -1
        if (actor && this.tracked === -1 && this.autoFocus) {
          this.zoomTarget = Math.max(this.baseZoom * 1.24, 1.3)
        }
      }
    }
    const { width, height } = this.scale
    const c = this.center,
      k = (this.k += (this.zoomTarget - this.k) * (1 - Math.exp(-dt * 16)))
    const focus = this.tracked === -1 ? this.movingFocus : this.tracked
    const target = this.sim.actors.find((a) => a.index === focus)
    if (this.tracked !== -1 && !target) this.follow(-1)
    if (target) {
      const n = 1 - Math.exp(-dt * 6)
      c.x += (target.x - c.x) * n
      c.y += (target.y - c.y) * n
    }
    const halfW = width / (2 * k),
      halfH = height / (2 * k)
    c.x = halfW >= this.worldWidth / 2 ? this.worldWidth / 2 : clamp(c.x, halfW, this.worldWidth - halfW)
    c.y = halfH >= this.worldHeight / 2 ? this.worldHeight / 2 : clamp(c.y, halfH, this.worldHeight - halfH)
    this.area = areaAt(c)
    const title = k < this.limits.low + 0.002 ? '全镇总览' : places[this.area]
    if (title !== this.placeTitle) {
      this.placeTitle = title
      el('#place').textContent = title
      document.title = '赛博小镇 · ' + title
    }
    this.cameras.main.setZoom(k).centerOn(c.x, c.y)
    if (this.live) {
      for (const [index, pawn] of this.people.entries()) {
        if (this.live.actors.some((a) => a.index === index)) continue
        pawn.label.hidden = true
        pawn.sprite.setVisible(false)
        pawn.shadow.setVisible(false)
      }
    }
    for (const actor of this.sim.actors) this.drawActor(actor)
    if (this.effectLast < 0 || this.sim.elapsed - this.effectLast > 0.032) {
      this.effects.update(this.sim.elapsed, this.sim.minutes)
      this.effectLast = this.sim.elapsed
    }
    if (this.miniLast < 0 || time - this.miniLast >= 65) {
      this.onUI()
      if (width > 720) this.drawMini()
      this.miniLast = time
    }
  }
  setTimeOfDay() {
    this.sim.minutes = this.isDark ? 610 : 1210
    this.effectLast = -1
  }
  get isDark() {
    return this.sim.minutes >= 19 * 60 || this.sim.minutes < 6 * 60
  }
}
