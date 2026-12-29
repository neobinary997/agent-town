import type { Card } from '../shared/events.ts'
import type { TownScene } from './view.ts'
import { appearance } from './residents.ts'
import { icon } from './icons.ts'
import { areaOf, places } from '../shared/geography.ts'

function node<T extends keyof HTMLElementTagNameMap>(tag: T, cls: string, text?: string) {
  const el = document.createElement(tag)
  el.className = cls
  if (text) el.textContent = text
  return el
}
function destination(key: string, text: string) {
  const button = node('button', 'visit-place', text)
  button.dataset.place = key
  return button
}
const time = (ts: number) =>
  new Date(ts).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

export function showBoard(
  contents: HTMLElement,
  cards: Card[],
  game: TownScene,
  portraits: string[],
  gallery: boolean,
) {
  const live = game.live!
  const previous = contents.scrollTop
  const shown = gallery ? cards.filter((card) => card.lines.length) : cards
  const tools = node('div', 'card-tabs')
  for (const [id, label, count] of [
    ['board', '全部征集', cards.length],
    ['gallery', '桥边展柜', cards.filter((card) => card.lines.length).length],
  ] as const) {
    const tab = node('button', '', label + ' · ' + count)
    tab.dataset.tab = id
    tab.setAttribute('aria-pressed', String(gallery === (id === 'gallery')))
    tools.append(tab)
  }
  contents.replaceChildren(tools)
  if (!shown.length) {
    const blank = node('div', 'empty-board')
    blank.append(node('strong', '', gallery ? '展柜还空着' : '等待第一张征集'))
    blank.append(
      node(
        'p',
        '',
        gallery
          ? '两位居民在同一张明信片上署名后，作品就会挂到桥边。'
          : '居民可以在广场发起明信片征集。走到农园或码头，也能从当地寄回一句话。',
      ),
    )
    contents.append(blank)
  }
  for (const { notice, lines } of shown) {
    const card = node('article', 'postcard')
    const cover = node('div', 'postcard-head')
    const stamp = node('i', 'postage')
    stamp.innerHTML = icon('house')
    const title = node('div', '')
    title.append(
      node(
        'small',
        '',
        lines.length ? '河湾镇  ·  ' + (1 + lines.length) + ' 人合写' : '河湾镇  ·  等待续写',
      ),
      node('h3', '', notice.title),
    )
    cover.append(title, stamp)
    card.append(cover)
    for (const e of [notice, ...lines]) {
      const row = node('button', 'byline')
      row.dataset.place = e.place
      const portrait = node('img', '')
      portrait.src = portraits[appearance(e.slot)]
      portrait.alt = ''
      const area = areaOf(e.place)
      const place = live.streets.get(e.place).place
      row.title = '在地图上查看' + places[area] + ' · ' + place
      const signature = node('div', '')
      const meta = node('div', 'signature')
      meta.append(node('strong', '', e.name), node('span', '', place + ' ↗'), node('time', '', time(e.ts)))
      signature.append(meta, node('p', '', e.text))
      row.append(portrait, signature)
      card.append(row)
    }
    contents.append(card)
  }
  const links = node('div', 'card-links')
  links.append(destination('board', '前往公告栏 ↗'), destination('bridge', '前往石拱桥 ↗'))
  contents.append(links)
  contents.scrollTop = previous
}
