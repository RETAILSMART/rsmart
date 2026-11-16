/** Khởi động backend: `npm run dev` (tự nạp lại khi sửa code) hoặc `npm start`. */
import './envDefaults.ts'
import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { connectMongo, installBackend } from './install.ts'

const cfg = loadConfig()
const { client, db } = await connectMongo(cfg)
installBackend(client, db, cfg)
const app = await buildApp(cfg, { logger: true })

const stop = async () => {
  await app.close()
  await client.close()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

await app.listen({ host: cfg.host, port: cfg.port })
app.log.info(`RSMart backend: http://${cfg.host}:${cfg.port} — DB ${cfg.dbName}`)
