import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { cloudOrigin } from './cloud-origin.mjs'

// Only follow known build paths on this Worker. Never pass credentials or follow a redirect.
export function entries(html) {
  const script = html.match(/<script\b[^>]*\bsrc="(\/assets\/[\w.-]+\.js)"/)?.[1]
  const style = html.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="(\/assets\/[\w.-]+\.css)"/)?.[1]
  if (!script || !style || !html.includes('赛博小镇')) throw Error('首页缺少小镇入口')
  return [script, style]
}

export async function probe(origin, { request = fetch, compare = false } = {}) {
  const get = async (path, type) => {
    const response = await request(origin + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    if (response.status !== 200 || !type.test(response.headers.get('content-type')) || !bytes.length)
      throw Error('资源访问失败或格式错误 ' + path)
    if (compare && !bytes.equals(readFileSync('dist' + (path === '/' ? '/index.html' : path))))
      throw Error('线上内容与本次构建不同 ' + path)
    return bytes
  }
  const html = await get('/', /^text\/html\b/i)
  const [script, style] = entries(html.toString())
  await Promise.all([get(script, /^(text|application)\/javascript\b/i), get(style, /^text\/css\b/i)])
  for (const id of ['square', 'coast']) {
    const atlas = await get('/maps/people-' + id + '.webp', /^image\/webp\b/i)
    if (atlas.toString('ascii', 8, 12) !== 'WEBP') throw Error('居民图集格式错误 ' + id)
  }
  for (const area of ['square', 'bay', 'farm', 'harbor']) {
    const base = '/maps/' + area
    const [data, image, night] = await Promise.all([
      get(base + '.tmj', /^application\/json\b/i),
      get(base + '.webp', /^image\/webp\b/i),
      get(base + '-night.webp', /^image\/webp\b/i),
    ])
    if (!Array.isArray(JSON.parse(data).layers) || [image, night].some((file) => file.toString('ascii', 8, 12) !== 'WEBP'))
      throw Error('地图数据格式错误 ' + area)
  }

  // The Worker denies requests before looking up the Durable Object. A closed round responds 410.
  const statuses = new Set()
  for (const [path, method] of [['/api/live', 'GET'], ['/api/state', 'GET'], ['/api/watch', 'POST'], ['/mcp', 'POST']]) {
    const response = await request(origin + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
    })
    await response.body?.cancel()
    if (![401, 410].includes(response.status) || !response.headers.get('cache-control')?.includes('no-store'))
      throw Error('匿名访问未按预期拒绝 ' + path)
    statuses.add(response.status)
  }
  if (statuses.size !== 1) throw Error('各接口的场次状态不一致')
  return statuses.has(410) ? '本轮已关闭' : '本轮需要授权'
}

if (import.meta.main) {
  const origin = cloudOrigin(process.env.TOWN_ORIGIN)
  const compare = process.argv.includes('--verify')
  for (let attempt = 1; ; attempt++) {
    try {
      const status = await probe(origin, { compare })
      console.log('首页、脚本、样式、四区地图及匿名访问检查通过 · ' + status)
      break
    } catch (error) {
      // Avoid logging DNS, redirects or full response bodies to a public Actions log.
      const reason = /^(首页|资源|线上|地图|匿名|各接口)/.test(error.message)
        ? error.message : '网络请求或资源解析失败'
      console.error('第 ' + attempt + ' 次检查失败 · ' + reason)
      if (attempt === 4) {
        process.exitCode = 1
        break
      }
      await delay(attempt * 4000)
    }
  }
}
