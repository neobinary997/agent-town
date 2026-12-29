import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assertBindings, assertTarget, liveVersion } from '../scripts/deploy.mjs'
import { entries, probe } from '../scripts/health.mjs'

const sha = 'a'.repeat(40)
const origin = 'https://test-town.example.workers.dev'
const push = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: 'neobinary997/agent-town',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: sha,
  CLOUDFLARE_ACCOUNT_ID: 'example',
  CLOUDFLARE_API_TOKEN: 'example',
  TOWN_ORIGIN: origin,
}

test('only the latest main push to the original repository can target production', () => {
  assert.equal(assertTarget(push, sha, sha), 'test-town')
  assert.throws(() => assertTarget(push, sha, 'b'.repeat(40)))
  assert.throws(() => assertTarget(push, 'b'.repeat(40), sha))
  for (const override of [
    { GITHUB_REPOSITORY: 'other/agent-town' },
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REF: 'refs/heads/preview' },
    { TOWN_ORIGIN: origin + '/private' },
    { CLOUDFLARE_API_TOKEN: '' },
  ]) assert.throws(() => assertTarget({ ...push, ...override }, sha, sha))
})

test('a partial rollout cannot be reported as the live version', () => {
  const v = { version_id: '39c11550-9bc4-4536-acec-8170c47d6285', percentage: 100 }
  assert.equal(liveVersion({ versions: [v] }), v.version_id)
  assert.throws(() => liveVersion({ versions: [{ ...v, percentage: 90 }] }))
  assert.throws(() => liveVersion({ versions: [v, v] }))
  assert.throws(() => liveVersion({ versions: [] }))
})

test('an expired round still needs all six secrets and the world binding', () => {
  const names = ['TOWN_RUN', 'TOWN_TOKEN_A', 'TOWN_TOKEN_B', 'TOWN_TOKEN_C', 'TOWN_WATCH', 'TOWN_WATCH_UNTIL']
  const bindings = [
    { name: 'SQUARE', type: 'durable_object_namespace' },
    ...names.map(name => ({ name, type: 'secret_text' })),
  ]
  assertBindings({ resources: { bindings } })
  for (const missing of bindings) {
    assert.throws(() => assertBindings({ resources: { bindings: bindings.filter(b => b !== missing) } }))
  }
})

const html = '<title>赛博小镇</title><script src="/assets/app.js"></script><link rel="stylesheet" href="/assets/app.css">'
function site(status, broken = '') {
  return async (url, options) => {
    assert.equal(new URL(url).origin, origin)
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers, undefined)
    const path = new URL(url).pathname
    const asset = (data, type) => new Response(data, { headers: { 'Content-Type': type } })
    if (path === broken) return asset(html, 'text/html')
    if (path === '/') return asset(html, 'text/html')
    if (path.endsWith('.js')) return asset('script', 'text/javascript')
    if (path.endsWith('.css')) return asset('style', 'text/css')
    if (path.endsWith('.tmj')) return asset('{"layers":[]}', 'application/json')
    if (path.endsWith('.webp')) return asset('RIFF....WEBP', 'image/webp')
    return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
  }
}

test('health checks allow closed rounds but reject anonymous access or a missing map', async () => {
  assert.equal(await probe(origin, { request: site(401) }), '本轮需要授权')
  assert.equal(await probe(origin, { request: site(410) }), '本轮已关闭')
  await assert.rejects(probe(origin, { request: site(200) }), /匿名/)
  await assert.rejects(probe(origin, { request: site(401, '/maps/bay.webp') }), /资源/)
  await assert.rejects(probe(origin, { request: site(401, '/maps/harbor-night.webp') }), /资源/)
  await assert.rejects(probe(origin, { request: site(401, '/maps/people-square.webp') }), /资源/)
  assert.throws(() => entries(html.replace('/assets/app.js', '//example.org/assets/app.js')))
})
