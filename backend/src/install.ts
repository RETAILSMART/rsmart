/**
 * Gắn backend vào tầng nghiệp vụ dùng chung (frontend/src/nghiep-vu): MongoDB thay bộ nhớ, phiên đăng nhập thật thay vai trò demo,
 * argon2id thay hash demo, envelope AI đọc từ ai/outputs. Gọi MỘT lần lúc khởi động (server.ts, test).
 */
import { type Db, MongoClient } from 'mongodb'
import { setDataDriver } from '../../frontend/src/nghiep-vu/db.ts'
import {
  type AiRunner,
  type BackupService,
  setExtraDataSource,
} from '../../frontend/src/nghiep-vu/extraData.ts'
import { setAuthConfig } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import { setPasswordHasher } from '../../frontend/src/nghiep-vu/services/password.ts'
import { argon2Hasher } from './auth/password.ts'
import { type AuthOptions, createSessionResolver } from './auth/phien.ts'
import type { BackendConfig } from './config.ts'
import { taoBoDocKetQua } from './aiKetQua.ts'
import { createExtraSource } from './extraSource.ts'
import { createMongoDriver } from './mongoDriver.ts'

export async function connectMongo(
  cfg: Pick<BackendConfig, 'mongoUri' | 'dbName'>,
): Promise<{ client: MongoClient; db: Db }> {
  const client = new MongoClient(cfg.mongoUri, { appName: 'rsmart-backend', serverSelectionTimeoutMS: 5000 })
  try {
    await client.connect()
    const db = client.db(cfg.dbName)
    const hello = (await db.command({ hello: 1 })) as { setName?: string }
    if (!hello.setName)
      throw new Error('MongoDB phải chạy replica set (giao dịch nhiều document — CLAUDE.md INV-07).')
    return { client, db }
  } catch (e) {
    await client.close().catch(() => undefined)
    // Không đưa thông điệp gốc ra ngoài: có thể chứa host/tham số kết nối (INV-14)
    const why = e instanceof Error && e.message.startsWith('MongoDB phải') ? e.message : (e as Error).name
    throw new Error(
      `Không kết nối được MongoDB của backend (${why}). Kiểm tra: ./database/local/rsmart-mongo.sh status`,
    )
  }
}

/**
 * Kết nối, chờ MongoDB sẵn sàng (máy chủ tự khởi động cùng lúc với MongoDB khi mở máy): thử lại mỗi `intervalMs`, tối đa
 * `timeoutMs`; ghi MỘT dòng "đang chờ" thay cho thoát lỗi + launchd chạy lại (nhật ký đỏ mỗi lần mở máy). Lỗi cấu hình
 * (không phải replica set) báo ngay, không chờ.
 */
export async function connectMongoCho(
  cfg: Pick<BackendConfig, 'mongoUri' | 'dbName'>,
  o: {
    timeoutMs?: number
    intervalMs?: number
    log?: (m: string) => void
    connect?: typeof connectMongo
    sleep?: (ms: number) => Promise<void>
  } = {},
): ReturnType<typeof connectMongo> {
  const timeoutMs = o.timeoutMs ?? 120_000
  const intervalMs = o.intervalMs ?? 3_000
  const connect = o.connect ?? connectMongo
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let waited = 0
  for (;;) {
    try {
      const conn = await connect(cfg)
      if (waited) o.log?.(`Đã kết nối MongoDB sau ${Math.round(waited / 1000)} giây chờ.`)
      return conn
    } catch (e) {
      if (e instanceof Error && e.message.includes('MongoDB phải chạy replica set')) throw e
      if (waited + intervalMs > timeoutMs) throw e
      if (!waited) o.log?.(`MongoDB chưa sẵn sàng — chờ tối đa ${Math.round(timeoutMs / 1000)} giây…`)
      await sleep(intervalMs)
      waited += intervalMs
    }
  }
}

export function authOptions(cfg: BackendConfig): AuthOptions {
  return { secret: cfg.sessionSecret, sessionHours: cfg.sessionHours, cookieSecure: cfg.cookieSecure }
}

export function installBackend(
  client: MongoClient,
  db: Db,
  cfg: BackendConfig,
  aiRunner?: AiRunner,
  backup?: BackupService,
): void {
  setDataDriver(createMongoDriver(client, db))
  setExtraDataSource(
    createExtraSource(
      cfg.aiOutputDir,
      process.env.RSMART_DEMO_HISTORY !== 'false',
      aiRunner,
      backup,
      cfg.aiNguon === 'db' ? taoBoDocKetQua(db) : undefined,
    ),
  )
  setAuthConfig({
    resolve: createSessionResolver(authOptions(cfg)),
    allowDemoErrorHeader: false,
    xacThucNguoiDuyet: true, // người duyệt kết ca lệch tiền nhập mật khẩu tại quầy
  })
  setPasswordHasher(argon2Hasher)
}
