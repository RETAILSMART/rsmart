/**
 * Dữ liệu chỉ đọc ngoài collection: đầu ra AI (envelope JSON — backend thật cũng chỉ ĐỌC file ai/outputs/*.json,
 * CLAUDE.md INV-02) và lịch sử bán mô phỏng (Tổng quan / Báo cáo / AI-01). Sinh bởi `npm run fixtures`;
 * thiếu file → trả null (giao diện báo "chưa có dữ liệu").
 */
import type { AiLuotChay, SaoLuuTrangThai } from '../api/types.ts'

export const AI_FILES = {
  'AI-01': 'ai01_demand_forecast.json',
  'AI-02': 'ai02_inventory_alerts.json',
  'AI-03': 'ai03_markdown_recommendations.json',
  'AI-04': 'ai04_replenishment_recommendations.json',
  'AI-05': 'ai05_promotion_effectiveness.json',
} as const
export type AiModule = keyof typeof AI_FILES

/** Envelope v1.0 (ai/src/ai_output_contract.py) — bản ghi để dạng thô, lớp dịch vụ AI tự đọc field. */
export interface RawEnvelope {
  contractVersion: string
  moduleId: AiModule
  moduleName: string
  generatedAt: string
  evaluationDate: string
  dataAsOf: string | null
  modelVersion: string
  datasetVersion: string | null
  provenance: string
  isSynthetic: boolean
  decisionPolicy: string
  warnings: string[]
  summary: Record<string, unknown>
  recordCount: number
  records: Array<Record<string, unknown>>
}

export interface SalesHistory {
  nguon: string
  doiNgay: number
  tuNgay: string
  denNgay: string
  /** [maSKU, số lượng (đơn vị cơ bản), doanh thu VND] cho từng ngày. */
  ngay: Array<{ ngay: string; dong: Array<[string, string, number]> }>
}

export interface Ai01History {
  tuNgay: string
  denNgay: string
  sku: Record<string, number[]>
}

/**
 * Nguồn dữ liệu ngoài collection. Bản demo/Vitest: file sinh bởi `npm run fixtures` (extraFixtures.ts, import.meta.glob).
 * Backend Node (Phase 5): đọc thẳng ai/outputs/*.json (CLAUDE.md INV-02 — backend chỉ ĐỌC envelope) và lịch sử mô phỏng.
 */
export interface ExtraDataSource {
  envelope(m: AiModule): Promise<RawEnvelope | null>
  salesHistory(): Promise<SalesHistory | null>
  ai01History(): Promise<Ai01History | null>
  /** S6: file vận hành do lớp AI ghi (export_status.json, ai_monitoring.json); bản demo không có → null. */
  aiFile?(name: 'export_status.json' | 'ai_monitoring.json'): Promise<Record<string, unknown> | null>
  /** S6: chạy lớp AI (chỉ máy chủ backend có Python); bản demo không có. */
  aiRunner?: AiRunner
  /** Sao lưu MongoDB (chỉ máy chủ backend); bản demo không có. */
  backup?: BackupService
}

export interface BackupService {
  status(): Promise<SaoLuuTrangThai>
  start(nguoiChay: string): { batDau: boolean; lyDo?: string }
  /** Nội dung một bản sao lưu (đã mã hóa) để tải về máy khác; tên không hợp lệ / không có → null. */
  readFile?(file: string): Promise<Uint8Array | null>
}

/** Bộ chạy lớp AI (backend): một lượt một lúc; HANG_NGAY = xuất AI-01…05 + theo dõi, HUAN_LUYEN = huấn luyện lại khi đến hạn. */
export interface AiRunner {
  start(loai: 'HANG_NGAY' | 'HUAN_LUYEN', nguoiChay: string): { batDau: boolean; lyDo?: string }
  status(): AiLuotChay
}

let source: ExtraDataSource | null = null
let pendingDefault: Promise<ExtraDataSource> | null = null

export function setExtraDataSource(s: ExtraDataSource): void {
  source = s
}

async function current(): Promise<ExtraDataSource> {
  if (source) return source
  pendingDefault ??= import('./extraFixtures.ts').then((m) => (source ??= m.fixtureExtraSource))
  return pendingDefault
}

export const loadEnvelope = async (m: AiModule) => (await current()).envelope(m)
export const loadSalesHistory = async () => (await current()).salesHistory()
export const loadAi01History = async () => (await current()).ai01History()
export const loadAiFile = async (name: 'export_status.json' | 'ai_monitoring.json') =>
  (await current()).aiFile?.(name) ?? null
export const currentAiRunner = async () => (await current()).aiRunner ?? null
export const currentBackup = async () => (await current()).backup ?? null
