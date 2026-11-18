/**
 * Khôi phục một bản sao lưu .rsmb (mã hóa bằng RSMART_BACKUP_KEY trong backend/.env.local hoặc biến môi trường).
 *
 *   npm run khoi-phuc -- <file.rsmb>                    # vào database MỚI rsmart_khoi_phuc_<ngày> — không đụng dữ liệu đang chạy
 *   npm run khoi-phuc -- <file.rsmb> --vao <tên_db>     # vào database chỉ định (phải chưa có dữ liệu)
 *   npm run khoi-phuc -- <file.rsmb> --kiem-tra         # chỉ kiểm file giải mã được (đúng khóa, không hỏng)
 *   npm run khoi-phuc -- <file.rsmb> --ghi-de           # GHI ĐÈ database đang chạy (hỏi gõ "GHI DE" để xác nhận)
 *
 * Cần tài khoản quản trị MongoDB: RSMART_RESTORE_MONGODB_URI hoặc MONGODB_URI_ADMIN trong database/local/.env.local.
 * Không in chuỗi kết nối hay khóa (INV-14). Luôn kiểm trọn vẹn file trước khi ghi.
 */
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { ROOT_DIR, loadConfig, readEnvFile } from '../src/config.ts'
import { createBackup, keyId, parseKey, restoreBackup, verifyBackup } from '../src/backup.ts'

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error('Cách dùng: npm run khoi-phuc -- <file.rsmb> [--vao <db> | --ghi-de | --kiem-tra]')
  process.exit(2)
}
const cfg = loadConfig()
const key = parseKey(cfg.backupKey)
try {
  const bytes = await verifyBackup(file, key)
  console.log(`File hợp lệ (mã khóa ${keyId(key)}, ${(bytes / 1_048_576).toFixed(2)} MB dữ liệu nén).`)
  if (args.includes('--kiem-tra')) process.exit(0)
  const adminUri =
    process.env.RSMART_RESTORE_MONGODB_URI ??
    readEnvFile(path.join(ROOT_DIR, 'database', 'local', '.env.local')).MONGODB_URI_ADMIN
  if (!adminUri)
    throw new Error('Thiếu tài khoản quản trị MongoDB (RSMART_RESTORE_MONGODB_URI / MONGODB_URI_ADMIN)')
  const overwrite = args.includes('--ghi-de')
  const i = args.indexOf('--vao')
  const day = /rsmart_(\d{8})T/.exec(path.basename(file))?.[1] ?? 'ban'
  const toDb = overwrite ? cfg.dbName : i >= 0 ? (args[i + 1] as string) : `rsmart_khoi_phuc_${day}`
  if (overwrite) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ok = (
      await rl.question(`Ghi đè TOÀN BỘ database "${toDb}" bằng bản sao lưu này? Gõ GHI DE để xác nhận: `)
    ).trim()
    rl.close()
    if (ok !== 'GHI DE') {
      console.log('Đã hủy.')
      process.exit(1)
    }
    // Sao lưu dữ liệu đang chạy trước khi ghi đè — giữ vĩnh viễn (khôi phục nhầm bản vẫn quay lại được)
    const truoc = await createBackup({
      mongoUri: cfg.mongoUri,
      dbName: cfg.dbName,
      key,
      dir: cfg.backupDir,
      copyDir: cfg.backupCopyDir,
      truoc: 'khoi-phuc-ghi-de',
    })
    console.log(`Đã sao lưu dữ liệu hiện tại trước khi ghi đè (giữ vĩnh viễn): ${truoc.file}`)
  }
  await restoreBackup({ file, key, mongoUri: adminUri, fromDb: cfg.dbName, toDb, drop: overwrite })
  console.log(`Đã khôi phục vào database "${toDb}".`)
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e))
  process.exit(1)
}
