/** Khởi động backend: `npm run dev` (tự nạp lại khi sửa code) hoặc `npm start`. */
import './envDefaults.ts'
import { buildApp } from './app.ts'
import { createAiRunner } from './aiRunner.ts'
import { ROOT_DIR, loadConfig } from './config.ts'
import { connectMongo, installBackend } from './install.ts'

const cfg = loadConfig()
const { client, db } = await connectMongo(cfg)
// S6: máy chủ chạy lớp AI lúc cfg.aiSchedule (giờ VN) mỗi đêm + nút "Chạy AI ngay" (RSMART_AI_SCHEDULE=off để tắt hẹn giờ)
const aiRunner = createAiRunner({
  rootDir: ROOT_DIR,
  python: cfg.aiPython,
  aiOutputDir: cfg.aiOutputDir,
  schedule: cfg.aiSchedule,
  log: (m) => console.log(m),
})
installBackend(client, db, cfg, aiRunner)
const app = await buildApp(cfg, { logger: true })

const stop = async () => {
  aiRunner.stop()
  await app.close()
  await client.close()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

await app.listen({ host: cfg.host, port: cfg.port })
app.log.info(`RSMart backend: http://${cfg.host}:${cfg.port} — DB ${cfg.dbName}`)
