/** npm run fixtures — ghi dữ liệu demo vào src/nghiep-vu/fixtures/ (thư mục sinh tự động, đã gitignore). */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { OUT_DIR, SEED_DIR, buildFixtureFiles } from './fixtures-lib.ts'

const files = buildFixtureFiles(SEED_DIR)
mkdirSync(OUT_DIR, { recursive: true })
for (const sub of ['ai', 'extra']) mkdirSync(path.join(OUT_DIR, sub), { recursive: true })
const before = new Set(
  readdirSync(OUT_DIR, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => f.endsWith('.json')),
)
for (const old of before) {
  if (!files.has(old)) rmSync(path.join(OUT_DIR, old))
}
// import.meta.glob được Vitest cache theo module: thêm/bớt file dữ liệu thì phải bỏ cache, nếu không
// API giả lập trong test không thấy collection mới ("Chưa có dữ liệu demo …")
if ([...files.keys()].some((f) => !before.has(f)) || [...before].some((f) => !files.has(f))) {
  rmSync(path.resolve(import.meta.dirname, '../node_modules/.vitest-cache'), { recursive: true, force: true })
}
let bytes = 0
for (const [name, content] of files) {
  writeFileSync(path.join(OUT_DIR, name), content)
  bytes += Buffer.byteLength(content)
}
console.log(
  `fixtures: ${files.size - 1} file từ database/seed (+ lịch sử bán mô phỏng, đầu ra AI) → src/nghiep-vu/fixtures (${(bytes / 1024 / 1024).toFixed(2)} MB)`,
)
