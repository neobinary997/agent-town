import Phaser from 'phaser'
import { places, type Area } from './simulation.ts'
import { background, el, TownScene } from './view.ts'
import { residents, makePortrait } from './residents.ts'
import { icon, pixel } from './icons.ts'
import { cardsFrom, type Card } from './board.ts'
import { showBoard } from './postcards.ts'
import './town.css'

for (const node of document.querySelectorAll<HTMLElement>('[data-icon]'))
  node.innerHTML = icon(node.dataset.icon!)
for (const node of document.querySelectorAll<HTMLElement>('[data-pixel]'))
  node.append(pixel(node.dataset.pixel!))
const names: Record<string, string> = {
  map: '小镇地图',
  people: '居民名册',
  events: '小镇动态',
  board: '公告栏',
}
const game = new TownScene()
const portraits = residents
  .slice(0, game.watching ? 3 : residents.length)
  .map((_, id) => makePortrait(id).toDataURL())
const residentName = (index: number) => (game.live ? game.live.names[index] : residents[index].name)
const displayName = (index: number) =>
  residentName(index) + ' · ' + (game.live ? 'Agent' : residents[index].role)
const btn = (key: string) => el<HTMLButtonElement>('#' + key)
let pane = '',
  seen = 0,
  night = false,
  lastEntry = 0,
  revision = 0,
  roster = '',
  connection = '连接中',
  boardKey = '',
  boardSeen = 0,
  gallery = false,
  showUntil = 0,
  wasReplaying = false
let cards: Card[] = []
const panel = el('#panel'),
  contents = el('#contents'),
  selection = el('#selection')
const controls = [...document.querySelectorAll<HTMLButtonElement>('[data-pane]')]
function toggle(wanted = '') {
  pane = pane === wanted ? '' : wanted
  panel.hidden = !pane
  panel.dataset.pane = pane
  for (const b of controls) {
    const on = b.dataset.pane === pane
    b.classList.toggle('active', on)
    b.setAttribute('aria-expanded', String(on))
  }
  if (!pane) return
  el('#panel h2').textContent = names[pane]
  if (pane === 'people')
    el('#panel h2').innerHTML +=
      '<small>' + (game.live ? '在场居民' : residents.length + ' 位模拟居民') + '</small>'
  if (pane === 'map') el('#panel h2').innerHTML += '<small>选择区域前往</small>'
  if (pane === 'events')
    el('#panel h2').innerHTML += '<small>' + (game.live ? '本次互动' : '本次漫游') + '</small>'
  contents.scrollTop = 0
  if (pane === 'map') {
    contents.innerHTML =
      '<button class="row all-areas" data-overview="1">全镇总览 ' +
      icon('expand') +
      '</button>' +
      (Object.keys(places) as Area[])
        .map((key) => {
          const n = game.sim.actors.filter((a) => a.area === key).length
          return (
            '<button class="row map ' +
            (game.area === key ? 'chosen' : '') +
            '" data-area="' +
            key +
            '"><img alt="" src="' +
            background(key) +
            '"><div><strong>' +
            places[key] +
            '</strong><small>' +
            n +
            ' 位居民' +
            (key === game.area ? ' · 当前位置' : '') +
            '</small></div>' +
            icon(key === game.area ? 'tick' : 'right') +
            '</button>'
          )
        })
        .join('')
  }
  if (pane === 'board') {
    showBoard(contents, cards, game, portraits, gallery)
    showUntil = 0
  }
  if (pane === 'people') roster = ''
  if (pane === 'events') {
    lastEntry = 0
    contents.replaceChildren()
  }
  refresh()
}
function updateRoster() {
  const order = [...game.sim.actors].sort(
    (a, b) => Number(b.area === game.area) - Number(a.area === game.area),
  )
  const key = JSON.stringify(order.map((a) => [a.index, a.area, residentName(a.index)]))
  if (key === roster) return
  roster = key
  contents.replaceChildren()
  if (!order.length) contents.textContent = '目前没有居民在场'
  for (const { index: i, area } of order) {
    const row = document.createElement('button')
    row.className = 'row'
    row.dataset.id = String(i)
    row.innerHTML =
      '<img alt=""><div><strong></strong><small><span></span></small></div>' +
      icon(game.tracked === i ? 'tick' : 'right')
    row.querySelector('img')!.src = portraits[i]
    row.querySelector('strong')!.textContent = displayName(i)
    const status = row.querySelector<HTMLElement>('small span')!
    status.dataset.status = String(i)
    status.before(places[area] + ' · ')
    contents.append(row)
  }
}
function openBoard(exhibit = false) {
  gallery = exhibit
  if (pane === 'board') {
    showBoard(contents, cards, game, portraits, gallery)
    contents.scrollTop = 0
  } else toggle('board')
}

function refreshBoard() {
  const live = game.live!
  const head = live.entries[0]?.id ?? 0
  const key = live.revision + '/' + head
  const toast = btn('new-post')
  if (key !== boardKey) {
    boardKey = key
    const events = live.visibleEvents
    const was = cards
    cards = cardsFrom(events)
    const latest = events.at(-1)
    if (
      pane === 'board' &&
      (was.length !== cards.length ||
        was.some((c, i) => c.lines.length !== cards[i]?.lines.length || c.notice !== cards[i]?.notice))
    ) {
      showBoard(contents, cards, game, portraits, gallery)
    }
    const finished = wasReplaying && !live.replaying && connection === '历史记录'
    if (finished || latest?.kind === 'notice' || latest?.kind === 'line') {
      const card = finished
        ? cards.find((c) => c.lines.length)
        : cards.find((c) => latest && 'notice_id' in latest && c.notice.notice_id === latest.notice_id)
      if (card) {
        toast.querySelector('span')!.textContent =
          (finished
            ? '查看共同创作'
            : latest!.kind === 'notice'
              ? latest!.name + ' 发起征集'
              : latest!.name + ' 寄回一笔') +
          ' · 《' +
          card.notice.title +
          '》'
        showUntil = finished ? Infinity : live.elapsed + 6
      }
    }
    wasReplaying = live.replaying
  }
  toast.hidden = pane !== '' || showUntil <= live.elapsed
  const newest = cards.reduce((last, c) => Math.max(last, c.lines.at(-1)?.id ?? c.notice.id), 0)
  if (pane === 'board') boardSeen = newest
  el('#board-unread').hidden = newest <= boardSeen
  const exhibits = cards.filter((c) => c.lines.length).length
  for (const [place, id, title, count] of [
    ['board', 'board-pin', '公告栏', cards.length],
    ['bridge', 'gallery-pin', '桥边展柜', exhibits],
  ] as const) {
    const marker = btn(id)
    const { x, y } = game.projectPlace(place)
    const offset = Math.max(28, Math.min(game.k * 42, 60))
    marker.hidden =
      (place === 'bridge' && !count) ||
      x < 0 ||
      x > innerWidth ||
      y + offset < 0 ||
      y + offset > innerHeight
    if (marker.hidden) continue
    const caption = marker.querySelector('span')!
    const text = count ? title + ' · ' + count : title
    if (caption.textContent !== text) caption.textContent = text
    marker.style.left = Math.round(x) + 'px'
    marker.style.top = Math.round(y + offset) + 'px'
  }
}
function refreshLive() {
  const live = game.live!
  if (revision !== live.revision) {
    revision = live.revision
    seen = lastEntry = boardSeen = showUntil = 0
    if (pane === 'events') contents.replaceChildren()
  }
  refreshBoard()
  const status = el('#live-status')
  const ended = !live.replaying && live.canReplay && !live.actors.length && connection === '直播'
  const label = live.replaying ? '回放中' : ended ? '已离镇' : connection
  const text =
    ended || label === '历史记录'
      ? label + ' · ' + live.entries.length + ' 条动态'
      : label + ' · ' + live.actors.length + ' 人' + (live.replaying ? '在场' : '在线')
  if (status.textContent !== text) status.textContent = text
  if (status.dataset.mode !== label) status.dataset.mode = label
  const replay = btn('replay')
  const action = live.replaying ? (connection === '历史记录' ? '结束回放' : '返回直播') : '回放这次互动'
  if (replay.textContent !== action) replay.textContent = action
  replay.disabled = !live.canReplay && !live.replaying
}
function refresh() {
  const { sim, tracked } = game
  if (game.live) refreshLive()
  const head = sim.entries[0]?.id ?? 0
  if (el('#time').textContent !== sim.clock) el('#time').textContent = sim.clock
  if (game.isDark !== night) {
    night = game.isDark
    el('#sky i').replaceChildren(pixel(night ? 'moon' : 'sun'))
    btn('sky').setAttribute('aria-label', night ? '切换到白天' : '切换到夜晚')
  }
  btn('minus').disabled = game.k < game.limits.low + 0.001
  btn('plus').disabled = game.k > game.limits.high - 0.001
  const target = sim.actors.find((a) => a.index === tracked)
  if (target) {
    const info = el('#selection span'),
      text = '跟随中 · ' + target.status
    if (info.textContent !== text) info.textContent = text
  }
  if (pane === 'people') {
    updateRoster()
    for (const node of contents.querySelectorAll<HTMLElement>('[data-status]')) {
      const text = sim.actors.find((a) => a.index === Number(node.dataset.status))!.status
      if (text !== node.textContent) node.textContent = text
    }
  }
  if (pane === 'events' && head !== lastEntry) {
    if (contents.firstChild?.nodeType === Node.TEXT_NODE) contents.firstChild.remove()
    const items = sim.entries.filter((e) => e.id > lastEntry)
    const oldHeight = contents.scrollHeight,
      scroll = contents.scrollTop
    for (const e of items.reverse()) {
      const row = document.createElement('button')
      row.className = 'row event'
      row.dataset.id = String(e.ids[0])
      row.innerHTML = '<time></time><div><strong></strong><small></small></div>'
      row.querySelector('time')!.textContent = e.time
      row.querySelector('strong')!.textContent = e.text
      row.querySelector('small')!.textContent = places[e.area] + ' · ' + e.at
      row.title = '跟随' + residentName(e.ids[0])
      contents.prepend(row)
    }
    if (scroll > 2) contents.scrollTop = scroll + contents.scrollHeight - oldHeight
    while (contents.children.length > 120) contents.lastElementChild!.remove()
    seen = lastEntry = head
  }
  if (pane === 'events' && game.live) {
    if (!head && !contents.firstChild) contents.textContent = '等待居民入镇'
    for (const row of contents.querySelectorAll<HTMLButtonElement>('button')) {
      const disabled = !sim.actors.some((a) => a.index === Number(row.dataset.id))
      if (row.disabled !== disabled) row.disabled = disabled
    }
  }
  el('#unread').hidden = head <= seen
}
function pause() {
  if (game.live) return
  game.stopped = !game.stopped
  const text = game.stopped ? '继续模拟' : '暂停模拟'
  btn('pause').classList.toggle('stopped', game.stopped)
  btn('pause').setAttribute('aria-label', text)
  btn('pause').innerHTML = icon(game.stopped ? 'play' : 'pause')
}
game.onReady = () => {
  controls.forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.pane === 'board') gallery = false
        toggle(b.dataset.pane)
      }),
  )
  btn('brand').onclick = () => toggle('map')
  btn('close').onclick = () => toggle()
  btn('unfollow').onclick = () => game.follow(-1)
  btn('pause').onclick = pause
  btn('speed').onclick = () => {
    game.speed = game.speed === 4 ? 1 : game.speed * 2
    btn('speed').textContent = game.speed + '×'
    btn('speed').classList.toggle('fast', game.speed > 1)
  }
  btn('sky').onclick = () => game.setTimeOfDay()
  btn('plus').onclick = () => game.zoom(1.25)
  btn('minus').onclick = () => game.zoom(1 / 1.25)
  btn('home').onclick = () => game.home()
  if (!document.fullscreenEnabled) btn('full').hidden = true
  btn('full').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }
  document.addEventListener('fullscreenchange', () => {
    btn('full').innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand')
    const text = document.fullscreenElement ? '退出全屏' : '全屏'
    btn('full').setAttribute('aria-label', text)
    btn('full').title = text
  })
  contents.onclick = (e) => {
    const row = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
    if (!row) return
    if (row.dataset.tab) return openBoard(row.dataset.tab === 'gallery')
    if (row.dataset.overview) game.overview()
    else if (row.dataset.place) game.focusPlace(row.dataset.place)
    else if (row.dataset.area) game.change(row.dataset.area as Area)
    else if (row.dataset.id != null) game.follow(Number(row.dataset.id))
    toggle()
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'Escape') pane ? toggle() : game.follow(-1)
    if (e.key === '+' || e.key === '=') game.zoom(1.25)
    if (e.key === '-') game.zoom(0.8)
    if (e.key === '0') game.home()
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) pause()
    }
  })
  seen = game.sim.entries[0]?.id ?? 0
  game.onUI = refresh
  game.onBackground = () => {
    if (pane) toggle()
    else if (game.tracked !== -1) game.follow(-1)
  }
  game.onSelection = () => {
    if (pane) toggle()
    const i = game.tracked
    selection.hidden = i === -1
    if (i !== -1) {
      el<HTMLImageElement>('#selection img').src = portraits[i]
      el('#selection b').textContent = displayName(i)
      el('#selection span').textContent = '跟随中 · ' + game.sim.actors.find((a) => a.index === i)!.status
    }
  }
  if (game.live) {
    const live = game.live
    document.body.classList.add('live')
    el('#live-controls').hidden = false
    el('.clock').hidden = true
    el('nav [data-pane="board"]').hidden = false
    el('.board-rule').hidden = false
    btn('board-pin').onclick = () => openBoard()
    btn('gallery-pin').onclick = () => openBoard(true)
    btn('new-post').onclick = () => openBoard()
    el('#mini').setAttribute('aria-label', '全镇缩略图，拖动可移动视角')
    btn('replay').onclick = () => {
      if (pane) toggle()
      game.home()
      if (live.replaying) live.resume()
      else live.replay()
      refresh()
    }
    const params = new URLSearchParams(location.search)
    let viewCard = params.get('view') === 'board'
    let autoReplay = !viewCard && params.get('replay') === '1'
    let follow = params.get('follow')
    let received = false
    let stream: EventSource | undefined
    const receive = (data: string) => {
      try {
        const snapshot = JSON.parse(data)
        live.receive(snapshot)
        if (snapshot.done) {
          if (!received && !viewCard) autoReplay = true
          stream?.close()
        }
        received = true
        connection = snapshot.archived || snapshot.done ? '历史记录' : '直播'
        if (viewCard) {
          viewCard = false
          refreshLive()
          game.focusPlace('bridge')
          openBoard()
        }
        if (autoReplay && live.canReplay) {
          autoReplay = false
          live.replay()
        }
        if (
          (follow === '0' || follow === '1' || follow === '2') &&
          live.actors.some((a) => a.index === Number(follow))
        ) {
          game.follow(Number(follow))
          follow = null
        }
      } catch {
        connection = '数据异常'
      }
    }
    if (game.recording) {
      autoReplay = !viewCard
      receive(game.recording)
      return
    }
    async function connect() {
      const invitation = new URLSearchParams(location.hash.slice(1)).get('watch')
      if (invitation) {
        const res = await fetch('/api/watch', {
          method: 'POST',
          redirect: 'error',
          headers: { Authorization: 'Bearer ' + invitation },
        })
        if (!res.ok) {
          connection = '邀请失效'
          return
        }
        history.replaceState(null, '', location.pathname + location.search)
      }
      stream = new EventSource('/api/live')
      stream.onmessage = ({ data }) => receive(data)
      stream.onerror = () => {
        connection = stream?.readyState === EventSource.CLOSED ? '请用观看链接打开' : '重连中'
      }
    }
    void connect().catch(() => {
      connection = '连接失败，请刷新'
    })
  }
}
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'world',
  backgroundColor: '#88b878',
  banner: false,
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  render: { antialias: true, roundPixels: false },
  audio: { noAudio: true },
  input: { keyboard: false, mouse: false, touch: false },
  scene: game,
})
