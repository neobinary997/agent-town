import { places, type Area } from '../shared/geography.ts'
import { background, el, type TownScene } from './view.ts'
import { appearance, residents } from './residents.ts'
import { icon } from './icons.ts'
import { cardsFrom, type Card } from '../shared/events.ts'
import { showBoard } from './postcards.ts'
import { watchTown } from './watch.ts'
import type { Actor } from './simulation.ts'

function showAgentGuide(contents: HTMLElement) {
  contents.replaceChildren(el<HTMLTemplateElement>('#agent-guide').content.cloneNode(true))
  if (location.protocol === 'https:') {
    el('#endpoint-label').textContent = '本站地址如下。'
    el('#endpoint').textContent = location.origin + '/mcp'
    el('#config-url').textContent = el('#endpoint').textContent
    el('#admin-link').innerHTML = '<a href="/admin/" target="_blank" rel="noreferrer">管理处</a>'
  }
  const tabs = contents.querySelectorAll<HTMLButtonElement>('[aria-controls]')
  for (const tab of tabs) {
    tab.onclick = () => {
      for (const button of tabs) {
        button.setAttribute('aria-pressed', String(button === tab))
        el('#' + button.getAttribute('aria-controls')).hidden = button !== tab
      }
    }
  }
  for (const button of contents.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    const source = el('#' + button.dataset.copy)
    const label = button.textContent
    let reset: number
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(source.textContent!)
        button.textContent = '已复制'
      } catch {
        if (!source.checkVisibility()) return
        window.getSelection()?.selectAllChildren(source)
        button.textContent = '请手动复制'
      }
      clearTimeout(reset)
      reset = window.setTimeout(() => (button.textContent = label), 2200)
    }
  }
}

export function bindPanels(game: TownScene) {
  for (const node of document.querySelectorAll<HTMLElement>('[data-icon]'))
    node.innerHTML = icon(node.dataset.icon!)
  const names: Record<string, string> = {
    map: '小镇地图',
    people: '居民名册',
    events: '小镇动态',
    agents: '接入 Agent',
    board: '公告栏',
  }
  const portraits = game.portraits
  const residentName = (index: number) => game.residentName(index)
  const displayName = (index: number) =>
    residentName(index) + ' · ' + (game.live || index >= residents.length ? 'Agent' : residents[index].role)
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
              background(key, game.isDark) +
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
    if (pane === 'agents') showAgentGuide(contents)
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
      (a, b) => (game.plaza ? Number(b.index >= residents.length) - Number(a.index >= residents.length) : 0)
        || Number(b.area === game.area) - Number(a.area === game.area),
    )
    const key = JSON.stringify(order.map((a) => [a.index, a.area, residentName(a.index)]))
    if (key === roster) return
    roster = key
    if (game.plaza) el('#panel h2 small').textContent =
      residents.length + ' 位常住居民 · ' + (order.length - residents.length) + ' 位 Agent'
    contents.replaceChildren()
    if (!order.length) contents.textContent = '目前没有居民在场'
    for (const { index: i, area } of order) {
      const row = document.createElement('button')
      row.className = 'row'
      row.dataset.id = String(i)
      row.innerHTML =
        '<img alt=""><div><strong></strong><small><span></span></small></div>' +
        icon(game.tracked === i ? 'tick' : 'right')
      row.querySelector('img')!.src = portraits[appearance(i)]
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
        ? label + ' · ' + live.visibleCount + ' 条动态'
        : label + ' · ' + live.actors.length + ' 人' + (live.replaying ? '在场' : '在线')
    if (status.textContent !== text) status.textContent = text
    if (status.dataset.mode !== label) status.dataset.mode = label
    const replay = btn('replay')
    const action = live.replaying ? (connection === '历史记录' ? '结束回放' : '返回直播') : '回放这次互动'
    if (replay.textContent !== action) replay.textContent = action
    replay.disabled = !live.canReplay && !live.replaying
  }
  function showPosition(target: Actor) {
    const info = el('#selection span')
    const text = '跟随中 · ' + target.status
    if (info.textContent !== text) info.textContent = text
    const sighting = el('#selection .sighting')
    const detail = target.sighting ?? ''
    if (sighting.textContent !== detail) {
      sighting.hidden = !detail
      sighting.textContent = detail
    }
  }
  function refresh() {
    const { sim, tracked } = game
    if (game.live) refreshLive()
    if (game.plaza) btn('new-post').hidden = pane !== '' || showUntil <= sim.elapsed
    const head = sim.entries[0]?.id ?? 0
    if (el('#time').textContent !== sim.clock) el('#time').textContent = sim.clock
    if (game.isDark !== night) {
      night = game.isDark
      el('#sky i').innerHTML = icon(night ? 'moon' : 'sun')
      btn('sky').setAttribute('aria-label', night ? '切换到白天' : '切换到夜晚')
      for (const row of contents.querySelectorAll<HTMLElement>('[data-area]')) {
        row.querySelector('img')!.src = background(row.dataset.area as Area, night)
      }
    }
    btn('minus').disabled = game.k < game.limits.low + 0.001
    btn('plus').disabled = game.k > game.limits.high - 0.001
    const target = sim.actors.find((a) => a.index === tracked)
    if (target) showPosition(target)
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
        if (e.sighting) {
          const detail = document.createElement('p')
          detail.className = 'sighting'
          detail.textContent = e.sighting
          row.querySelector('small')!.before(detail)
        }
        row.querySelector('small')!.textContent = places[e.area] + ' · ' + e.at
        row.title = '跟随' + residentName(e.ids[0])
        contents.prepend(row)
      }
      if (scroll > 2) contents.scrollTop = scroll + contents.scrollHeight - oldHeight
      while (contents.children.length > 120) contents.lastElementChild!.remove()
      seen = lastEntry = head
    }
    if (pane === 'events' && (game.live || game.plaza)) {
      if (!head && !contents.firstChild) contents.textContent = '等待居民入镇'
      for (const row of contents.querySelectorAll<HTMLButtonElement>('button')) {
        const disabled = !sim.actors.some((a) => a.index === Number(row.dataset.id))
        if (row.disabled !== disabled) row.disabled = disabled
      }
    }
    el('#unread').hidden = head <= seen
  }
  function pause() {
    if (game.live || game.plaza) return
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
      else return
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
    let connected = false
    let announcement: number | undefined
    const toast = btn('new-post')
    game.onDisconnect = () => {
      btn('visitors').hidden = false
      btn('visitors').onclick = () => toggle('people')
      btn('visitors').textContent = '重连中'
    }
    game.onPresence = (reset, joined) => {
      if (!connected || reset) {
        connected = true
        roster = ''
        seen = lastEntry = showUntil = 0
        if (pane === 'events') contents.replaceChildren()
        btn('visitors').hidden = false
        btn('visitors').onclick = () => toggle('people')
        toast.onclick = () => {
          if (announcement !== undefined) game.follow(announcement)
          showUntil = 0
        }
      }
      const sim = game.plaza!
      btn('visitors').textContent = (sim.actors.length - residents.length) + ' 位 Agent'
      if (joined !== undefined) {
        announcement = joined
        toast.querySelector('span')!.textContent = residentName(joined) + ' 入镇了 · 点击跟随'
        showUntil = sim.elapsed + 8
      } else if (!sim.actors.some(a => a.index === announcement)) showUntil = 0
    }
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
        el<HTMLImageElement>('#selection img').src = portraits[appearance(i)]
        el('#selection b').textContent = displayName(i)
        showPosition(game.sim.actors.find((a) => a.index === i)!)
      }
    }
    if (game.live) {
      const live = game.live
      document.body.classList.add('live')
      el('#live-controls').hidden = false
      el('.clock').hidden = true
      el('nav [data-pane="board"]').hidden = false
      el('nav [data-pane="agents"]').hidden = true
      btn('board-pin').onclick = () => openBoard()
      btn('gallery-pin').onclick = () => openBoard(true)
      btn('new-post').onclick = () => openBoard()
      el('#mini').setAttribute('aria-label', '全镇缩略图，拖动可移动视角')
      btn('replay').onclick = () => {
        if (pane) toggle()
        game.home()
        live.toggleReplay()
        refresh()
      }
      watchTown(
        game,
        live,
        (status) => {
          connection = status
        },
        () => {
          refreshLive()
          game.focusPlace('bridge')
          openBoard()
        },
      )
    }
  }
}
