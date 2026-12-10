/** Dựng backend thật trên một database MongoDB riêng cho từng file test (schema + seed + mật khẩu thử — src/devDatabase.ts). */
import '../src/envDefaults.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { Db, MongoClient } from 'mongodb'
import { inject } from 'vitest'
import { buildApp } from '../src/app.ts'
import { type BackendConfig, ROOT_DIR } from '../src/config.ts'
import {
  TEST_PASSWORDS,
  createSchemaAndSeed,
  loadDemoCustomers,
  prepareFrozenAiOutputs,
  setTestPasswords,
} from '../src/devDatabase.ts'
import { connectMongo, installBackend } from '../src/install.ts'
import { type SePay, taoSePay } from '../src/sepay/sePay.ts'
import type { TroLyClaude } from '../src/troLy/claude.ts'

export { TEST_PASSWORDS }

export interface TestBackend {
  app: FastifyInstance
  db: Db
  client: MongoClient
  cfg: BackendConfig
  close: () => Promise<void>
}

/** `demoCustomers`: nạp thêm 300 khách mô phỏng như dữ liệu demo của web (cho test đối chiếu khách hàng / POS). */
export async function startBackend(
  dbName: string,
  options: {
    aiOutputDir?: string
    /** Đọc kết quả AI từ collection AI_ket_qua (DMC-31) thay vì file. */
    aiNguon?: 'file' | 'db'
    demoCustomers?: boolean
    frozenAi?: boolean
    webDir?: string
    troLy?: TroLyClaude
    sePay?: SePay
  } = {},
): Promise<TestBackend> {
  // frozenAi: đọc bộ đầu ra AI cố định 12/11 (giống bộ test của web) thay cho ai/outputs
  let aiOutputDir = options.aiOutputDir
  if (options.frozenAi) {
    aiOutputDir = mkdtempSync(path.join(tmpdir(), 'rsmart-ai-'))
    prepareFrozenAiOutputs(aiOutputDir)
  }
  const base = inject('mongoUri')
  const cfg: BackendConfig = {
    host: '127.0.0.1',
    port: 0,
    mongoUri: base,
    dbName,
    sessionSecret: 'khoa-thu-nghiem-chi-dung-trong-test-0123456789abcdef',
    cookieSecure: false,
    aiPython: 'python3',
    aiSchedule: null, // máy chủ thử / test: không hẹn giờ chạy AI
    backupDir: path.join(tmpdir(), 'rsmart-backup-thu'),
    backupCopyDir: null,
    backupKey: '0'.repeat(64),
    backupSchedule: null,
    webDir: options.webDir ?? null,
    aiOutputDir: aiOutputDir ?? path.join(ROOT_DIR, 'ai', 'outputs'),
    aiNguon: options.aiNguon ?? 'file',
    sessionHours: 12,
  }
  const { client, db } = await connectMongo(cfg)
  await db.dropDatabase()
  await createSchemaAndSeed(db)
  if (options.demoCustomers) await loadDemoCustomers(db)
  await setTestPasswords(db)
  installBackend(client, db, cfg)
  // SePay mặc định TẮT trong test (không đọc khóa thật ở backend/.env.local)
  const sePay =
    options.sePay ??
    taoSePay({ apiToken: null, webhookKey: null, tat: true, baseUrl: 'http://127.0.0.1:9', chuKyGiay: 0 })
  const app = await buildApp(cfg, { troLy: options.troLy, sePay })
  return {
    app,
    db,
    client,
    cfg,
    close: async () => {
      await app.close()
      await client.close()
    },
  }
}

/** Đăng nhập → chuỗi Cookie để gửi kèm các request sau. */
export async function login(app: FastifyInstance, tenDangNhap: string, matKhau?: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/phien',
    payload: { tenDangNhap, matKhau: matKhau ?? TEST_PASSWORDS[tenDangNhap] },
  })
  if (res.statusCode !== 200)
    throw new Error(`Đăng nhập ${tenDangNhap} thất bại: ${res.statusCode} ${res.body}`)
  const raw = res.headers['set-cookie']
  const cookie = (Array.isArray(raw) ? raw[0] : raw) ?? ''
  return cookie.split(';')[0] as string
}
