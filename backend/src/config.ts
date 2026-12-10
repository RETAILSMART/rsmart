/**
 * Cấu hình backend. Bí mật (chuỗi kết nối, khóa ký phiên) KHÔNG BAO GIỜ in ra log hay thông báo lỗi (CLAUDE.md INV-14).
 *
 * Thứ tự tìm:
 * - MongoDB: RSMART_BACKEND_MONGODB_URI → backend/.env.local → database/local/.env.local (MONGODB_URI_APP, user
 *   rsmart_app — role readWrite trên DB rsmart, tạo bởi ./database/local/rsmart-mongo.sh setup).
 * - Khóa ký phiên: RSMART_SESSION_SECRET → backend/.env.local (tự sinh ở lần chạy đầu, file chỉ chủ máy đọc được).
 */
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const BACKEND_DIR = path.resolve(import.meta.dirname, '..')
export const ROOT_DIR = path.resolve(BACKEND_DIR, '..')
const BACKEND_ENV_FILE = path.join(BACKEND_DIR, '.env.local')
const DB_ENV_FILE = path.join(ROOT_DIR, 'database', 'local', '.env.local')

export function readEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  const out: Record<string, string> = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#') || !t.includes('=')) continue
    const i = t.indexOf('=')
    out[t.slice(0, i).trim()] = t
      .slice(i + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
  }
  return out
}

export interface BackendConfig {
  host: string
  port: number
  mongoUri: string
  dbName: string
  sessionSecret: string
  /** Cookie phiên chỉ gửi qua HTTPS (bật khi chạy sau reverse proxy TLS). */
  cookieSecure: boolean
  /** Thư mục envelope AI (backend chỉ ĐỌC — CLAUDE.md INV-02). */
  aiOutputDir: string
  /** Đọc kết quả AI từ đâu: 'file' (ai/outputs) | 'db' (collection AI_ket_qua — DMC-31). Mặc định: RSMART_AI=off → db. */
  aiNguon: 'file' | 'db'
  /** Giờ của một phiên đăng nhập (1 ca làm việc). */
  sessionHours: number
  /** S6: Python của lớp AI và giờ chạy hằng đêm ("HH:mm" giờ VN; null = tắt hẹn giờ — RSMART_AI_SCHEDULE=off). */
  aiPython: string
  aiSchedule: string | null
  /** Sao lưu (§17): thư mục trên máy, thư mục chép ra ngoài (ổ ngoài / đồng bộ), khóa AES-256 (hex), giờ chạy VN. */
  backupDir: string
  backupCopyDir: string | null
  backupKey: string
  backupSchedule: string | null
  /** Thư mục giao diện bản build cho máy chủ (`cd frontend && npm run build:may-chu`); có thì phục vụ tại "/". */
  webDir: string | null
}

function dbNameFromUri(uri: string): string | null {
  try {
    const name = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.replace(/^\//, '')
    return name || null
  } catch {
    return null
  }
}

/** Khóa mã hóa sao lưu (32 byte hex): RSMART_BACKUP_KEY → backend/.env.local (tự sinh lần đầu, quyền 600). */
function ensureBackupKey(): string {
  if (process.env.RSMART_BACKUP_KEY) return process.env.RSMART_BACKUP_KEY
  const local = readEnvFile(BACKEND_ENV_FILE)
  if (local.RSMART_BACKUP_KEY) return local.RSMART_BACKUP_KEY
  const key = randomBytes(32).toString('hex')
  const lines = existsSync(BACKEND_ENV_FILE) ? readFileSync(BACKEND_ENV_FILE, 'utf8').trimEnd() + '\n' : ''
  writeFileSync(
    BACKEND_ENV_FILE,
    `${lines}# Khóa mã hóa bản sao lưu MongoDB — tự sinh. CHÉP RA NƠI AN TOÀN: mất khóa là KHÔNG khôi phục được. KHÔNG commit\nRSMART_BACKUP_KEY=${key}\n`,
  )
  chmodSync(BACKEND_ENV_FILE, 0o600)
  return key
}

function ensureSessionSecret(): string {
  if (process.env.RSMART_SESSION_SECRET) return process.env.RSMART_SESSION_SECRET
  const local = readEnvFile(BACKEND_ENV_FILE)
  if (local.RSMART_SESSION_SECRET) return local.RSMART_SESSION_SECRET
  const secret = randomBytes(32).toString('hex')
  const lines = existsSync(BACKEND_ENV_FILE) ? readFileSync(BACKEND_ENV_FILE, 'utf8').trimEnd() + '\n' : ''
  writeFileSync(
    BACKEND_ENV_FILE,
    `${lines}# Khóa ký cookie phiên đăng nhập — tự sinh, KHÔNG commit, KHÔNG chia sẻ\nRSMART_SESSION_SECRET=${secret}\n`,
  )
  chmodSync(BACKEND_ENV_FILE, 0o600)
  return secret
}

/** Chỉ phần kết nối MongoDB (công cụ dòng lệnh dùng — không cần/không tạo khóa ký phiên). */
export function loadMongoConfig(
  overrides: Partial<Pick<BackendConfig, 'mongoUri' | 'dbName'>> = {},
): Pick<BackendConfig, 'mongoUri' | 'dbName'> {
  const local = readEnvFile(BACKEND_ENV_FILE)
  const mongoUri =
    overrides.mongoUri ??
    process.env.RSMART_BACKEND_MONGODB_URI ??
    local.RSMART_BACKEND_MONGODB_URI ??
    readEnvFile(DB_ENV_FILE).MONGODB_URI_APP
  if (!mongoUri) {
    throw new Error(
      'Chưa cấu hình MongoDB cho backend: đặt RSMART_BACKEND_MONGODB_URI hoặc chạy ./database/local/rsmart-mongo.sh setup',
    )
  }
  return {
    mongoUri,
    dbName: overrides.dbName ?? process.env.RSMART_DB_NAME ?? dbNameFromUri(mongoUri) ?? 'rsmart',
  }
}

export function loadConfig(overrides: Partial<BackendConfig> = {}): BackendConfig {
  return {
    host: overrides.host ?? process.env.RSMART_BACKEND_HOST ?? '127.0.0.1',
    port: overrides.port ?? Number(process.env.RSMART_BACKEND_PORT ?? 3001),
    ...loadMongoConfig(overrides),
    sessionSecret: overrides.sessionSecret ?? ensureSessionSecret(),
    cookieSecure: overrides.cookieSecure ?? process.env.RSMART_COOKIE_SECURE === 'true',
    aiOutputDir:
      overrides.aiOutputDir ?? process.env.RSMART_AI_OUTPUT_DIR ?? path.join(ROOT_DIR, 'ai', 'outputs'),
    aiNguon:
      overrides.aiNguon ??
      (process.env.RSMART_AI_NGUON === 'db' || process.env.RSMART_AI_NGUON === 'file'
        ? process.env.RSMART_AI_NGUON
        : process.env.RSMART_AI === 'off'
          ? 'db'
          : 'file'),
    sessionHours: overrides.sessionHours ?? Number(process.env.RSMART_SESSION_HOURS ?? 12),
    aiPython:
      overrides.aiPython ??
      process.env.RSMART_AI_PYTHON ??
      path.join(ROOT_DIR, 'ai', '.venv', 'bin', 'python'),
    aiSchedule:
      overrides.aiSchedule !== undefined
        ? overrides.aiSchedule
        : process.env.RSMART_AI_SCHEDULE === 'off'
          ? null
          : (process.env.RSMART_AI_SCHEDULE ?? '02:00'),
    backupDir:
      overrides.backupDir ??
      process.env.RSMART_BACKUP_DIR ??
      path.join(ROOT_DIR, 'database', 'local', 'backups'),
    backupCopyDir:
      overrides.backupCopyDir !== undefined
        ? overrides.backupCopyDir
        : (process.env.RSMART_BACKUP_COPY_DIR ?? null),
    backupKey: overrides.backupKey ?? ensureBackupKey(),
    backupSchedule:
      overrides.backupSchedule !== undefined
        ? overrides.backupSchedule
        : process.env.RSMART_BACKUP_SCHEDULE === 'off'
          ? null
          : (process.env.RSMART_BACKUP_SCHEDULE ?? '01:30'),
    webDir:
      overrides.webDir !== undefined
        ? overrides.webDir
        : (process.env.RSMART_WEB_DIR ?? path.join(ROOT_DIR, 'frontend', 'dist-may-chu')),
  }
}
