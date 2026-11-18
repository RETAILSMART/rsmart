/**
 * Sao lưu MongoDB ngay (ngoài lịch 01:30 của máy chủ) — mã hóa bằng RSMART_BACKUP_KEY, chép ra RSMART_BACKUP_COPY_DIR nếu có.
 *
 *   npm run sao-luu
 *   npm run sao-luu -- --truoc <thao-tac>     # bản trước thao tác xóa / ghi đè dữ liệu → giữ vĩnh viễn (vd. ban-that)
 *
 * Không in chuỗi kết nối hay khóa (CLAUDE.md INV-14) — chỉ in mã khóa (8 ký tự đầu SHA-256) để đối chiếu.
 */
import { loadConfig } from '../src/config.ts'
import { createBackup, keyId, parseKey } from '../src/backup.ts'

const cfg = loadConfig()
const key = parseKey(cfg.backupKey)
const i = process.argv.indexOf('--truoc')
const truoc = i >= 0 ? (process.argv[i + 1] ?? null) : null
try {
  const r = await createBackup({
    mongoUri: cfg.mongoUri,
    dbName: cfg.dbName,
    key,
    dir: cfg.backupDir,
    copyDir: cfg.backupCopyDir,
    truoc,
  })
  console.log(
    `Đã sao lưu ${r.file} (${(r.sizeBytes / 1_048_576).toFixed(2)} MB, mã khóa ${keyId(key)}) vào ${cfg.backupDir}`,
  )
  if (cfg.backupCopyDir)
    console.log(r.copied ? `Đã chép ra ${cfg.backupCopyDir}` : `CHƯA chép ra ngoài: ${r.copyError}`)
  if (truoc) console.log('Bản này được giữ vĩnh viễn (không tự xóa).')
  if (r.deleted.length)
    console.log(
      `Đã xóa ${r.deleted.length} bản cũ (giữ mọi bản 48 giờ + 14 ngày + 8 Chủ nhật + bản trước thao tác lớn)`,
    )
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e))
  process.exit(1)
}
