import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { cloudOrigin } from './cloud-origin.mjs'

const repository = 'neobinary997/agent-town'

export function assertTarget(env, head, remote) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== repository ||
      env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REF !== 'refs/heads/main' ||
      !/^[0-9a-f]{40}$/.test(head) || env.GITHUB_SHA !== head || head !== remote)
    throw Error('仅允许发布当前 main 的最新推送')
  if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID)
    throw Error('缺少 production 发布凭据')
  return new URL(cloudOrigin(env.TOWN_ORIGIN)).hostname.split('.')[0]
}

export function liveVersion(deployment) {
  const [version] = deployment.versions
  if (deployment.versions.length !== 1 || version.percentage !== 100 ||
      !/^[a-f0-9-]{36}$/i.test(version.version_id))
    throw Error('Worker 未由单个版本承接全部流量')
  return version.version_id
}

export function assertBindings(version) {
  const bindings = new Map(version.resources.bindings.map(({ name, type }) => [name, type]))
  const secrets = ['TOWN_RUN', 'TOWN_TOKEN_A', 'TOWN_TOKEN_B', 'TOWN_TOKEN_C', 'TOWN_WATCH', 'TOWN_WATCH_UNTIL']
  if (bindings.get('SQUARE') !== 'durable_object_namespace' ||
      secrets.some(key => bindings.get(key) !== 'secret_text'))
    throw Error('小镇存储或场次凭据绑定不完整')
}

function release() {
  const { GH_TOKEN, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...env } = process.env
  const run = (command, args, extra = {}) => {
    try {
      return execFileSync(command, args, {
        env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8',
      }).trim()
    } catch (error) {
      // Wrangler error bodies can contain account data, host names and addresses.
      const code = stripVTControlCharacters(String(error.stderr)).match(/\[code: (\d+)\]/)?.[1]
      throw Error(command + ' ' + args[0] + ' 执行失败' + (code ? ' · Cloudflare ' + code : ''))
    }
  }
  const head = run('git', ['rev-parse', 'HEAD'])
  const gate = () => assertTarget(process.env, head, run('gh', [
    'api', 'repos/' + repository + '/git/ref/heads/main', '--jq', '.object.sha',
  ], { GH_TOKEN }))
  const name = gate()
  const wrangler = (...args) => run('node', [
    'node_modules/wrangler/bin/wrangler.js', ...args, '--name', name,
  ], { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID })
  const current = () => liveVersion(JSON.parse(wrangler('deployments', 'status', '--json')))
  const message = 'Git ' + head
  if (!readFileSync('dist/.assetsignore').equals(readFileSync('public/.assetsignore')) ||
      !existsSync('dist/index.html') || !existsSync('dist/_headers') || existsSync('dist/agent-town.html'))
    throw Error('静态资源包不符合发布条件')

  // Require an existing Worker. Retrying the same push only needs to repeat verification.
  console.log('核对现有 Worker 版本')
  const before = current()
  const version = JSON.parse(wrangler('versions', 'view', before, '--json'))
  if (version.id !== before) throw Error('Worker 版本信息不匹配')
  assertBindings(version)
  if (version.annotations?.['workers/message'] === message) {
    console.log('该提交已上线，跳过重复上传')
    return
  }
  gate()
  console.log('上传已验证的构建 · ' + head)
  const output = wrangler('deploy', '--no-autoconfig', '--keep-vars', '--message', message)
  const uploaded = stripVTControlCharacters(output).match(/Current Version ID:\s*([a-f0-9-]{36})/i)?.[1]
  if (!uploaded || current() !== uploaded) throw Error('新版本未承接 100% 流量，请核实 Cloudflare 部署记录')
  assertBindings(JSON.parse(wrangler('versions', 'view', uploaded, '--json')))
  console.log('Cloudflare 已将 100% 流量切至新版本 · ' + uploaded)
}

if (import.meta.main) release()
