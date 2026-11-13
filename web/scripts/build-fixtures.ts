/** npm run fixtures — ghi dữ liệu demo vào src/mocks/fixtures/ (thư mục sinh tự động, đã gitignore). */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { OUT_DIR, SEED_DIR, buildFixtureFiles } from './fixtures-lib.ts'

const files = buildFixtureFiles(SEED_DIR)
mkdirSync(OUT_DIR, { recursive: true })
for (const old of readdirSync(OUT_DIR)) {
  if (old.endsWith('.json') && !files.has(old)) rmSync(path.join(OUT_DIR, old))
}
let bytes = 0
for (const [name, content] of files) {
  writeFileSync(path.join(OUT_DIR, name), content)
  bytes += Buffer.byteLength(content)
}
console.log(
  `fixtures: ${files.size - 1} collection từ database/seed → src/mocks/fixtures (${(bytes / 1024 / 1024).toFixed(2)} MB)`,
)
