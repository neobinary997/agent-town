// Keep recordings out of the web root and source control. No Agent credentials are needed for playback.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const source = process.argv[2] ?? new URL('../.town/last-run.json', import.meta.url)
const events = JSON.parse(readFileSync(source, 'utf8'))
if (!Array.isArray(events) || !events.length || !Number.isSafeInteger(events[0].ts))
  throw Error('暂无可以回放的事件。')
const demo = readFileSync(new URL('../dist/agent-town.html', import.meta.url), 'utf8')
const recording = JSON.stringify({ archived: true, now: events.at(-1).ts, events }).replaceAll(
  '<',
  '\\u003c',
)
const path = new URL('../replays/agent-town-' + events[0].ts + '.html', import.meta.url)
mkdirSync(new URL('.', path), { recursive: true, mode: 0o700 })
const anchor = '<script type="application/json" id="offline">'
if (!demo.includes(anchor)) throw Error('未找到离线地图，请先运行 pnpm build。')
const html = demo.replace(
  anchor,
  () => '<script type="application/json" id="recording">' + recording + '</script>' + anchor,
)
writeFileSync(path, html, { mode: 0o600 })
console.log('离线回放 · ' + path.pathname)
