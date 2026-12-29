import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'

const root = join(import.meta.dirname, '..')
const cwd = mkdtempSync(join(tmpdir(), 'town-ci-'))
const env = {
  PATH: process.env.PATH,
  CI: 'true',
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_LOG_PATH: join(cwd, 'wrangler.log'),
}
const controller = new AbortController()
const { signal } = controller
const stop = () => {
  stage = '收到中断信号'
  controller.abort()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
let worker
let stage = '准备独立的本地构建和测试凭据'

async function runSmoke(script, variables) {
  const smoke = spawn(process.execPath, [join(root, 'scripts', script)], {
    cwd,
    env: { ...env, ...variables },
    stdio: 'inherit',
    signal,
  })
  const code = await new Promise((resolve, reject) => {
    smoke.once('error', reject)
    smoke.once('exit', resolve)
  })
  if (code !== 0) throw Error(stage)
}

async function waitForWorker(watchToken) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    // A successful watch request verifies the process on this port knows our fresh credential.
    const response = await fetch('http://127.0.0.1:8797/api/watch', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + watchToken },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
    }).catch(() => null)
    if (response) {
      await response.body?.cancel()
      if (response.status === 204) return
      if (response.status === 401) {
        stage = '端口 8797 上的服务拒绝了本轮测试凭据'
        throw Error(stage)
      }
    }
    await delay(250, undefined, { signal })
  }
  stage = '本地 Worker 启动超时'
  throw Error(stage)
}

function terminateWorker(name) {
  if (!worker?.pid) return
  try {
    process.kill(-worker.pid, name)
  } catch (error) {
    if (error.code === 'ESRCH') return
    console.error('无法向 Wrangler 进程组发送信号，尝试直接终止 Wrangler')
    worker.kill(name)
  }
}

try {
  // Wrangler discovers .dev.vars and .env beside its config. Keep those files out of the checkout.
  for (const path of ['wrangler.jsonc', 'package.json', 'cloud', 'mcp', 'src']) {
    cpSync(join(root, path), join(cwd, path), { recursive: true })
  }
  for (const path of ['node_modules', 'public', 'dist']) {
    symlinkSync(join(root, path), join(cwd, path), 'dir')
  }
  const keys = spawnSync(process.execPath, [join(root, 'scripts/cloud-keys.mjs'), '--local'], {
    cwd,
    env,
    stdio: 'ignore',
  })
  if (keys.status !== 0) throw Error('生成本地凭据失败')
  const credentials = parseEnv(readFileSync(join(cwd, '.dev.vars'), 'utf8'))
  const adminKey = 'town_admin_' + randomBytes(32).toString('base64url')
  const adminHash = createHash('sha256').update(adminKey).digest('hex')
  appendFileSync(join(cwd, '.dev.vars'), '\nTOWN_ADMIN_HASH=' + adminHash)

  stage = '启动本地 Wrangler，检查端口 8797 和 pnpm cloud:build 产物'
  const args = [
    join(root, 'node_modules/wrangler/bin/wrangler.js'),
    'dev', '--local', '--ip', '127.0.0.1', '--port', '8797',
    '--inspector-port', '0', '--persist-to', join(cwd, 'state'),
    '--show-interactive-dev-session=false',
  ]
  worker = spawn(process.execPath, args, { cwd, env, stdio: 'ignore', detached: true })
  worker.once('error', () => controller.abort())
  worker.once('exit', () => controller.abort())
  await waitForWorker(credentials.TOWN_WATCH)
  stage = '执行 MCP 联调'
  await runSmoke('cloud-smoke.mjs', credentials)
  stage = '执行管理端联调'
  await runSmoke('admin-smoke.mjs', {
    TOWN_ADMIN_KEY: adminKey,
    TOWN_TOKEN_A: credentials.TOWN_TOKEN_A,
    TOWN_WATCH: credentials.TOWN_WATCH,
  })
} catch {
  // Do not relay Wrangler output or SDK errors, which can contain bindings and headers.
  console.error('本机联调失败 · ' + stage)
  process.exitCode = 1
} finally {
  try {
    controller.abort()
    terminateWorker('SIGTERM')
    await delay(500)
    terminateWorker('SIGKILL')
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}
