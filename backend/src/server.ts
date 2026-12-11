/** Khởi động backend: `npm run dev` (tự nạp lại khi sửa code) hoặc `npm start`. */
import './envDefaults.ts'
import { spawn } from 'node:child_process'
import { buildApp } from './app.ts'
import { createAiRunner } from './aiRunner.ts'
import { createBackupService, parseKey } from './backup.ts'
import { ROOT_DIR, loadConfig } from './config.ts'
import { connectMongoCho, installBackend } from './install.ts'

const cfg = loadConfig()
// Mở máy: MongoDB và máy chủ cùng khởi động → chờ MongoDB thay vì thoát lỗi (launchd chạy lại sau 15 giây)
const { client, db } = await connectMongoCho(cfg, { log: (m) => console.warn(m) })
// S6: máy chủ chạy lớp AI lúc cfg.aiSchedule (giờ VN) mỗi đêm + nút "Chạy AI ngay" (RSMART_AI_SCHEDULE=off để tắt hẹn giờ)
const aiRunner = createAiRunner({
  rootDir: ROOT_DIR,
  python: cfg.aiPython,
  aiOutputDir: cfg.aiOutputDir,
  schedule: cfg.aiSchedule,
  // RSMART_AI=off: máy chủ ít RAM (Render miễn phí 512 MB) — không hẹn giờ, nút "Chạy AI ngay" báo lý do thay vì chạy Python;
  // kết quả AI đọc từ collection AI_ket_qua do máy tại cửa hàng đẩy lên (DMC-31)
  tat:
    process.env.RSMART_AI === 'off'
      ? cfg.aiNguon === 'db'
        ? 'Lớp AI chạy trên máy tính tại cửa hàng lúc 02:00 hằng ngày và tự đẩy kết quả lên đây — máy chủ này không chạy AI. ' +
          'Muốn chạy ngay: trên máy cửa hàng gõ  cd backend && npm run ai-atlas'
        : 'Lớp AI đang tắt trên máy chủ này (không đủ bộ nhớ để chạy dự báo). Chạy AI cần máy chủ ≥ 2 GB RAM.'
      : undefined,
  ...(process.env.RSMART_AI === 'off' && cfg.aiNguon === 'db'
    ? { lichMayCuaHang: process.env.RSMART_AI_LICH_MAY_CUA_HANG ?? '02:00' }
    : {}),
  log: (m) => console.log(m),
})
// Sao lưu MongoDB lúc cfg.backupSchedule (mặc định 01:30 giờ VN), mã hóa, chép ra ngoài (RSMART_BACKUP_SCHEDULE=off để tắt)
const backup = createBackupService({
  mongoUri: cfg.mongoUri,
  dbName: cfg.dbName,
  key: parseKey(cfg.backupKey),
  dir: cfg.backupDir,
  copyDir: cfg.backupCopyDir,
  schedule: cfg.backupSchedule,
  log: (m) => console.log(m),
})
installBackend(client, db, cfg, aiRunner, backup)
const app = await buildApp(cfg, { logger: true, logLevel: process.env.RSMART_LOG_LEVEL || 'info' })

// Tự khởi động (npm run tu-khoi-dong -- bat): giữ Mac không ngủ khi đang cắm sạc, chừng nào máy chủ còn chạy
// (caffeinate -s chỉ có hiệu lực khi cắm điện; -w: tự thoát khi tiến trình này thoát)
if (process.env.RSMART_GIU_THUC === 'true' && process.platform === 'darwin') {
  try {
    spawn('/usr/bin/caffeinate', ['-s', '-w', String(process.pid)], { stdio: 'ignore' }).unref()
  } catch (e) {
    console.warn(`Không bật được chế độ giữ máy thức: ${String(e)}`)
  }
}

const stop = async () => {
  aiRunner.stop()
  backup.stop()
  await app.close()
  await client.close()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

await app.listen({ host: cfg.host, port: cfg.port })
app.log.info(`RSMart backend: http://${cfg.host}:${cfg.port} — DB ${cfg.dbName}`)
