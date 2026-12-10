/**
 * Máy chủ THỬ: backend thật trên một MongoDB TẠM trong bộ nhớ (replica set 1 node, mongod đã cài trên máy), nạp
 * database/seed + 300 khách mô phỏng (giống dữ liệu demo của web), đặt mật khẩu thử cho 4 tài khoản. Tắt là mất hết — không đụng database `rsmart` thật.
 * Dùng để thử đăng nhập trên giao diện (`cd frontend && npm run dev:backend`) và cho e2e (`npm run e2e:backend`).
 *
 *   npm run thu                                   # cổng 3001
 *   RSMART_BACKEND_PORT=3011 npm run thu          # cổng khác
 *   RSMART_THU_BAT_BUOC_DOI=thu_ngan_1 npm run thu   # tài khoản phải đổi mật khẩu khi đăng nhập (cách nhau bởi dấu phẩy)
 *   RSMART_THU_CHO_KHOI_PHUC=true npm run thu        # bật POST /api/thu/khoi-phuc: dựng lại DB tạm từ seed (cho e2e)
 *   RSMART_THU_AI=frozen npm run thu                 # đọc bộ đầu ra AI cố định 12/11 (có đề xuất để thử duyệt)
 *   VITE_DEMO_TODAY=2026-11-13 npm run thu           # cố định "hôm nay" của máy chủ (khớp bộ AI cố định)
 *
 * Lệnh khôi phục CHỈ có ở máy chủ thử (database tạm trong RAM) — backend thật (src/server.ts) không có.
 */
import '../src/envDefaults.ts'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { buildApp } from '../src/app.ts'
import { resetLoginThrottleForTest } from '../src/auth/phien.ts'
import { type BackendConfig, ROOT_DIR } from '../src/config.ts'
import {
  TEST_PASSWORDS,
  createSchemaAndSeed,
  loadDemoCustomers,
  prepareFrozenAiOutputs,
  setTestPasswords,
} from '../src/devDatabase.ts'
import { connectMongo, installBackend } from '../src/install.ts'
import { taoSePay } from '../src/sepay/sePay.ts'

const systemBinary = process.env.MONGOMS_SYSTEM_BINARY ?? '/opt/homebrew/bin/mongod'
if (!existsSync(systemBinary)) {
  console.error(`Không thấy mongod tại ${systemBinary} — đặt MONGOMS_SYSTEM_BINARY trỏ tới mongod ≥ 8`)
  process.exit(1)
}

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
  binary: { systemBinary },
})
const cfg: BackendConfig = {
  host: '127.0.0.1',
  port: Number(process.env.RSMART_BACKEND_PORT ?? 3001),
  mongoUri: replSet.getUri(),
  dbName: 'rsmart_thu',
  // Khóa ký phiên ngẫu nhiên mỗi lần chạy (máy chủ thử — phiên mất khi tắt là đúng)
  sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
  cookieSecure: false,
  aiPython: 'python3',
  aiSchedule: null, // máy chủ thử / test: không hẹn giờ chạy AI
  backupDir: path.join(tmpdir(), 'rsmart-backup-thu'),
  backupCopyDir: null,
  backupKey: '0'.repeat(64),
  backupSchedule: null,
  webDir: process.env.RSMART_WEB_DIR ?? null, // e2e tải lại trang khi mất mạng: giao diện bản build cùng địa chỉ
  aiOutputDir:
    process.env.RSMART_THU_AI === 'frozen'
      ? mkdtempSync(path.join(tmpdir(), 'rsmart-thu-ai-'))
      : (process.env.RSMART_AI_OUTPUT_DIR ?? path.join(ROOT_DIR, 'ai', 'outputs')),
  aiNguon: 'file',
  sessionHours: 12,
}
if (process.env.RSMART_THU_AI === 'frozen') prepareFrozenAiOutputs(cfg.aiOutputDir)
const { client, db } = await connectMongo(cfg)
await createSchemaAndSeed(db)
await loadDemoCustomers(db) // giống dữ liệu demo của web: 300 khách mô phỏng
const mustChange = (process.env.RSMART_THU_BAT_BUOC_DOI ?? '').split(',').filter(Boolean)
await setTestPasswords(db, mustChange)
installBackend(client, db, cfg)
// SePay: máy chủ thử KHÔNG đọc khóa thật; e2e bật bằng RSMART_THU_SEPAY_URL (máy chủ SePay giả) + khóa thử
const sePayUrl = process.env.RSMART_THU_SEPAY_URL
const sePay = taoSePay({
  apiToken: sePayUrl ? 'khoa-sepay-thu-nghiem-0123456789' : null,
  webhookKey: sePayUrl ? 'khoa-webhook-thu-nghiem-0123456789' : null,
  tat: !sePayUrl,
  baseUrl: sePayUrl ?? 'http://127.0.0.1:9',
  chuKyGiay: 0,
})
const app = await buildApp(cfg, { logger: process.env.RSMART_THU_LOG === 'true', sePay })

if (process.env.RSMART_THU_CHO_KHOI_PHUC === 'true') {
  // Mỗi test e2e bắt đầu từ dữ liệu gốc như bản demo xóa localStorage
  app.post('/api/thu/khoi-phuc', async () => {
    await db.dropDatabase()
    await createSchemaAndSeed(db)
    await loadDemoCustomers(db)
    await setTestPasswords(db, mustChange)
    resetLoginThrottleForTest()
    return { data: { ok: true } }
  })
}

const stop = async () => {
  await app.close()
  await client.close()
  await replSet.stop()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

await app.listen({ host: cfg.host, port: cfg.port })
console.log(
  `Máy chủ THỬ RSMart: http://${cfg.host}:${cfg.port} (MongoDB tạm trong bộ nhớ — tắt là mất dữ liệu)`,
)
console.log('Tài khoản thử (chỉ có trên máy chủ thử này):')
for (const [ten, mk] of Object.entries(TEST_PASSWORDS))
  console.log(
    `  ${ten.padEnd(14)} ${mk}${mustChange.includes(ten) ? '   (phải đổi mật khẩu khi đăng nhập)' : ''}`,
  )
console.log(
  cfg.webDir
    ? `Giao diện (bản build ${cfg.webDir}): http://127.0.0.1:${cfg.port}`
    : 'Giao diện: cd frontend && npm run dev → http://127.0.0.1:5173 (hoặc chạy với RSMART_WEB_DIR=../frontend/dist-may-chu)',
)
