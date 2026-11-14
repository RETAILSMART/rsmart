/**
 * Sinh dữ liệu demo cho giao diện từ database/seed (nguồn sự thật, đã kiểm chứng bằng database/scripts/check_seed.py).
 * Hàm thuần: không ghi đĩa, không dấu thời gian → chạy lại luôn cho kết quả giống hệt.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fromEjson } from '../src/mocks/ejson.ts'
import { DEMO_CUSTOMER_COUNT, DEMO_CUSTOMER_VERSION, buildDemoCustomers } from './demo-customers.ts'

export const SEED_DIR = path.resolve(import.meta.dirname, '../../database/seed')
export const OUT_DIR = path.resolve(import.meta.dirname, '../src/mocks/fixtures')

/** Các collection giao diện cần ngay từ Phase 0–1. */
export const REQUIRED_COLLECTIONS = [
  'Cua_hang',
  'Cau_hinh',
  'Danh_muc',
  'Thuong_hieu',
  'Don_vi_tinh',
  'San_pham',
  'Ton_kho',
  'Lo_hang',
  'The_kho',
  'Lich_su_gia',
  'Vai_tro',
  'Nguoi_dung',
  'Nha_cung_cap',
  'Bo_dem',
  'Audit_log',
  'Su_kien_het_hang',
] as const

export interface FixtureManifest {
  nguon: string
  sha256Nguon: string
  /** Số bản ghi từng file seed (database/seed). */
  soBanGhi: Record<string, number>
  /** Dữ liệu mô phỏng sinh thêm chỉ cho giao diện (không có trong database/seed). */
  moPhongThem: Record<string, number>
}

export function buildFixtureFiles(seedDir: string = SEED_DIR): Map<string, string> {
  if (!existsSync(seedDir)) {
    throw new Error(`Không thấy thư mục seed: ${seedDir}. Chạy trước: python3 database/scripts/build_seed.py`)
  }
  const files = readdirSync(seedDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
  const out = new Map<string, string>()
  const counts: Record<string, number> = {}
  const hash = createHash('sha256')
  for (const file of files) {
    const raw = readFileSync(path.join(seedDir, file), 'utf8')
    hash.update(file).update('\0').update(raw)
    const name = file.replace(/\.json$/, '')
    const docs = fromEjson(JSON.parse(raw), name)
    if (!Array.isArray(docs)) throw new Error(`${file}: phải là mảng document`)
    counts[name] = docs.length
    out.set(`${name}.json`, `${JSON.stringify(docs)}\n`)
  }
  const missing = REQUIRED_COLLECTIONS.filter((c) => !(c in counts))
  if (missing.length) throw new Error(`Thiếu seed: ${missing.join(', ')} trong ${seedDir}`)

  // Khách hàng mô phỏng (database/seed có 0 khách — DATA_MODEL D12); bộ đếm KH tiếp nối sau khách cuối cùng
  if (!counts.Khach_hang) {
    const customers = buildDemoCustomers()
    out.set('Khach_hang.json', `${JSON.stringify(customers)}\n`)
    const boDem = JSON.parse(out.get('Bo_dem.json') ?? '[]') as Array<{ _id: string; giaTri: number }>
    const kh = boDem.find((b) => b._id === 'KH')
    if (!kh) throw new Error('Bo_dem thiếu bộ đếm KH')
    kh.giaTri = Math.max(kh.giaTri, customers.length)
    out.set('Bo_dem.json', `${JSON.stringify(boDem)}\n`)
    hash.update(DEMO_CUSTOMER_VERSION)
  }
  const manifest: FixtureManifest = {
    nguon: 'database/seed',
    sha256Nguon: hash.digest('hex'),
    soBanGhi: counts,
    moPhongThem: counts.Khach_hang ? {} : { Khach_hang: DEMO_CUSTOMER_COUNT },
  }
  out.set('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
  return out
}
