// Generate separate credentials for exactly one round, outside the project and the web root.
import { randomBytes } from 'node:crypto'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const local = process.argv[2] === '--local'
const random = () => randomBytes(32).toString('base64url')
const vars = {
  TOWN_TOKEN_A: random(),
  TOWN_TOKEN_B: random(),
  TOWN_TOKEN_C: random(),
  TOWN_WATCH: random(),
  TOWN_RUN: random(),
  TOWN_WATCH_UNTIL: String(Date.now() + 7 * 86400_000),
}
const file = local ? '.dev.vars' : join(mkdtempSync(join(tmpdir(), 'town-cloud-')), 'secrets.json')
const data = local
  ? Object.entries(vars)
      .map(([k, v]) => k + '=' + v)
      .join('\n')
  : JSON.stringify(vars)
writeFileSync(file, data, { mode: 0o600, flag: 'wx' })
console.log(file)
