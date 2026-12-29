import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const html = read('index.html')

test('首页默认提供 Agent 接入入口', () => {
  const button = html.match(/<button\b[^>]*\bdata-pane=["']agents["'][^>]*>/)?.[0]
  assert.ok(button, '缺少 Agent 接入按钮')
  assert.doesNotMatch(button, /\s(?:hidden|disabled)\b/)
})

test('接入指引中的启动命令、工具和客户端链接与本地说明一致', () => {
  const guide = html.match(/<template\b[^>]*\bid=["']agent-guide["'][^>]*>([\s\S]*?)<\/template>/)?.[1]
  assert.ok(guide, '缺少 Agent 接入指引')
  const { scripts } = JSON.parse(read('package.json'))
  const docs = read('docs/local.md')
  const commands = guide.match(/\bpnpm\s+town[\w:-]*(?:\s+--[\w-]+)*/g) ?? []
  for (const command of ['pnpm town:explore --solo', 'pnpm town']) {
    assert.ok(scripts[command.split(' ')[1]], command)
    assert.ok(docs.includes('`' + command + '`'), command)
    assert.ok(commands.includes(command), command)
  }
  for (const tool of ['enter_town', 'observe']) {
    assert.ok(guide.includes(tool) && docs.includes(tool), tool)
  }
  const link = guide.match(/href=["']https:\/\/github\.com\/neobinary997\/agent-town\/blob\/main\/docs\/local\.md#([^"']+)["']/)
  assert.ok(link, '缺少客户端配置链接')
  assert.equal(link[1], 'client')
  assert.ok(docs.includes('id="' + link[1] + '"'), link[1])
})

test('接入指引和管理处都能复制使用独立凭据变量的 MCP Server JSON', () => {
  for (const source of [html, read('public/admin/index.html')]) {
    assert.match(source, /data-copy="config"/)
    const block = source.match(/<pre id="config">([\s\S]+?)<\/pre>/)[1]
    const config = JSON.parse(block.replace(/<\/?span[^>]*>/g, ''))
    assert.deepEqual(config.mcpServers['agent-town'], {
      type: 'http', url: 'http://127.0.0.1:4177/mcp',
      headers: { Authorization: 'Bearer ${TOWN_RESIDENT_TOKEN}' },
    })
    assert.ok(source.includes('添加居民'))
  }
})
