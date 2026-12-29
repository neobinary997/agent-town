// Keep the login secret outside the project. Only the verifier goes to Wrangler.
import { createHash, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) throw Error('请指定项目外的新文件路径，用于保存管理员密钥。')
const key = 'town_admin_' + randomBytes(32).toString('base64url')
writeFileSync(file, key, { mode: 0o600, flag: 'wx' })
process.stdout.write(createHash('sha256').update(key).digest('hex'))
