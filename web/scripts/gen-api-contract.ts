/** npm run contract — sinh docs/api-contract.md từ mã nguồn (handler MSW, service, hooks, types). */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildApiContract } from './api-contract-lib.ts'

const webDir = path.resolve(import.meta.dirname, '..')
const out = path.resolve(webDir, '../docs/api-contract.md')
const md = buildApiContract(webDir)
writeFileSync(out, md)
console.log(
  `api-contract: ${(md.match(/^\| (GET|POST|PUT|PATCH|DELETE) /gm) ?? []).length} endpoint → ${path.relative(process.cwd(), out)}`,
)
