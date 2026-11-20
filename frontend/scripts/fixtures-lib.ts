/**
 * Sinh dữ liệu demo cho giao diện từ database/seed (nguồn sự thật, đã kiểm chứng bằng database/scripts/check_seed.py).
 * Hàm thuần: không ghi đĩa, không dấu thời gian → chạy lại luôn cho kết quả giống hệt.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { fromEjson } from '../src/nghiep-vu/ejson.ts'
import { DEMO_CUSTOMER_COUNT, DEMO_CUSTOMER_VERSION, buildDemoCustomers } from './demo-customers.ts'
import { HISTORY_SOURCE, buildDemoHistory } from './demo-history.ts'

export const SEED_DIR = path.resolve(import.meta.dirname, '../../database/seed')
export const OUT_DIR = path.resolve(import.meta.dirname, '../src/nghiep-vu/fixtures')
/** Đầu ra AI (envelope JSON, CLAUDE.md §11.2) — không commit; thiếu thì AI Center báo "chưa có đầu ra AI". */
export const AI_OUTPUT_DIR = path.resolve(import.meta.dirname, '../../ai/outputs')
/**
 * Bộ đầu ra AI CỐ ĐỊNH cho test/e2e (envelope 1.0 sinh ngày 12/11/2026 — có đề xuất nhập/giảm giá để kiểm luồng duyệt).
 * Từ Phase 6 · S1, AI chạy theo luật nghiêm F-04: chưa có hóa đơn thật thì AI-03/AI-04 không có đề xuất, nên test giao
 * diện không thể dựa vào đầu ra AI hiện hành. `npm run dev` dùng ai/outputs (đầu ra thật); xem bộ cố định bằng
 * `RSMART_AI_FIXTURES=frozen npm run dev`.
 */
export const AI_FROZEN_DIR = path.resolve(import.meta.dirname, 'ai-frozen')
export type AiFixtureSource = 'outputs' | 'frozen'

/** RSMART_AI_FIXTURES=outputs|frozen; mặc định: ai/outputs nếu có, không thì bộ cố định. */
export function aiFixtureSource(): AiFixtureSource {
  const v = process.env.RSMART_AI_FIXTURES
  if (v === 'outputs' || v === 'frozen') return v
  return AI_OUTPUT_FILES.some((f) => existsSync(path.join(AI_OUTPUT_DIR, f))) ? 'outputs' : 'frozen'
}

function readAiOutput(source: AiFixtureSource, file: string): string | null {
  if (source === 'frozen') {
    const gz = path.join(AI_FROZEN_DIR, `${file}.gz`)
    return existsSync(gz) ? gunzipSync(readFileSync(gz)).toString('utf8') : null
  }
  const src = path.join(AI_OUTPUT_DIR, file)
  return existsSync(src) ? readFileSync(src, 'utf8') : null
}
export const AI_OUTPUT_FILES = [
  'ai01_demand_forecast.json',
  'ai02_inventory_alerts.json',
  'ai03_markdown_recommendations.json',
  'ai04_replenishment_recommendations.json',
  'ai05_promotion_effectiveness.json',
] as const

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
  /** Lịch sử bán mô phỏng (extra/) và đầu ra AI có trong fixtures (ai/). */
  lichSuBan: { tuNgay: string; denNgay: string; doiNgay: number } | null
  dauRaAI: string[]
  /** outputs = ai/outputs (đầu ra AI hiện hành) · frozen = bộ cố định cho test (scripts/ai-frozen). */
  nguonAI: AiFixtureSource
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
  // Lịch sử bán mô phỏng (Tổng quan, Báo cáo, AI-01) — từ dữ liệu bán tổng hợp mà AI đã học
  const ngayKhoiTao = (JSON.parse(out.get('Cau_hinh.json') ?? '[]') as Array<{ ngayKhoiTao: string }>)[0]
    ?.ngayKhoiTao
  let lichSuBan: FixtureManifest['lichSuBan'] = null
  if (ngayKhoiTao && existsSync(HISTORY_SOURCE)) {
    const sp = JSON.parse(out.get('San_pham.json') ?? '[]') as Array<{ maSKU: string; maSKUCu: string[] }>
    const oldToNew = new Map(sp.flatMap((s) => s.maSKUCu.map((c) => [c, s.maSKU] as const)))
    const h = buildDemoHistory(ngayKhoiTao, oldToNew)
    out.set('extra/Lich_su_ban_mo_phong.json', `${JSON.stringify(h.moPhong)}\n`)
    out.set('extra/Lich_su_ban_ai01.json', `${JSON.stringify(h.ai01)}\n`)
    lichSuBan = { tuNgay: h.moPhong.tuNgay, denNgay: h.moPhong.denNgay, doiNgay: h.moPhong.doiNgay }
    hash.update(`lich-su-ban:${lichSuBan.tuNgay}:${lichSuBan.doiNgay}`)
  }
  // Đầu ra AI: sao chép nguyên envelope (backend thật cũng chỉ đọc file này)
  const nguonAI = aiFixtureSource()
  hash.update(`nguon-ai:${nguonAI}`)
  const dauRaAI: string[] = []
  for (const f of AI_OUTPUT_FILES) {
    const raw = readAiOutput(nguonAI, f)
    if (raw === null) continue
    JSON.parse(raw) // hỏng thì báo lỗi ngay khi sinh dữ liệu
    out.set(`ai/${f}`, raw.endsWith('\n') ? raw : `${raw}\n`)
    hash.update(f).update('\0').update(raw)
    dauRaAI.push(f)
  }
  const manifest: FixtureManifest = {
    nguon: 'database/seed',
    sha256Nguon: hash.digest('hex'),
    soBanGhi: counts,
    moPhongThem: counts.Khach_hang ? {} : { Khach_hang: DEMO_CUSTOMER_COUNT },
    lichSuBan,
    dauRaAI,
    nguonAI,
  }
  out.set('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
  return out
}
