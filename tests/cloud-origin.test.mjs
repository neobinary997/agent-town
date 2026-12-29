import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudOrigin } from '../scripts/cloud-origin.mjs'

test('云端启动器没有默认收件方，只接受完整的 Workers HTTPS 源', () => {
  const target = 'https://test-town.example.workers.dev'
  assert.equal(cloudOrigin(target), target)
  assert.equal(cloudOrigin(target + '/'), target)
  for (const invalid of [
    undefined,
    '',
    target.replace('https:', 'http:'),
    target.replace('test-town', 'name@test-town'),
    target + '.example.org',
    target + ':8080',
    target + '/mcp',
    target + '?a=1',
    target + '#invitation',
    'https://example.workers.dev',
    'https://example.org',
  ]) {
    assert.throws(() => cloudOrigin(invalid), /TOWN_ORIGIN/)
  }
})
