// Pack the production build into a local, double-clickable demo without file:// requests.
import { readFileSync, writeFileSync } from 'node:fs'
const read = (path) => readFileSync(new URL('../dist/' + path, import.meta.url))
const html = read('index.html').toString()
const script = html.match(/<script [^>]*src="\/([^"]+)"[^>]*><\/script>/)
const css = html.match(/<link rel="stylesheet" [^>]*href="\/([^"]+)"[^>]*>/)
if (!script || !css) throw new Error('Cannot identify the generated entry files')
const maps = {}
const image = (file) => 'data:image/webp;base64,' + read(file).toString('base64')
for (const area of ['square', 'farm', 'harbor', 'bay']) {
  const map = JSON.parse(read('maps/' + area + '.tmj'))
  maps[area] = { map, image: image('maps/' + area + '.webp'), night: image('maps/' + area + '-night.webp') }
}
const residents = { square: image('maps/people-square.webp'), coast: image('maps/people-coast.webp') }
const contents =
  '<script type="application/json" id="offline">' +
  JSON.stringify({ maps, residents }).replaceAll('<', '\\u003c') +
  '</script>'
const js = read(script[1])
  .toString()
  .replace(/<\/script/gi, '<\\/script')
const packed = html
  .replace(script[0], () => '<!--\n' + read('third-party-licenses.txt') + '\n-->')
  .replace(css[0], () => '<style>' + read(css[1]) + '</style>')
  .replace('</body>', () => contents + '<script type="module">' + js + '</script></body>')
writeFileSync(new URL('../dist/agent-town.html', import.meta.url), packed)
console.log('Offline demo · dist/agent-town.html')
