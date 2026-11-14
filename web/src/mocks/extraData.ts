/**
 * Dữ liệu chỉ đọc ngoài collection: đầu ra AI (envelope JSON — backend thật cũng chỉ ĐỌC file ai/outputs/*.json,
 * CLAUDE.md INV-02) và lịch sử bán mô phỏng (Tổng quan / Báo cáo / AI-01). Sinh bởi `npm run fixtures`;
 * thiếu file → trả null (giao diện báo "chưa có dữ liệu").
 */
const aiLoaders = import.meta.glob<unknown>('./fixtures/ai/*.json', { import: 'default' })
const extraLoaders = import.meta.glob<unknown>('./fixtures/extra/*.json', { import: 'default' })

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

const cache = new Map<string, Promise<unknown>>()
function load<T>(loaders: Record<string, () => Promise<unknown>>, key: string): Promise<T | null> {
  let p = cache.get(key)
  if (!p) {
    const loader = loaders[key]
    p = loader ? loader() : Promise.resolve(null)
    cache.set(key, p)
  }
  return p as Promise<T | null>
}

export const loadEnvelope = (m: AiModule) => load<RawEnvelope>(aiLoaders, `./fixtures/ai/${AI_FILES[m]}`)
export const loadSalesHistory = () =>
  load<SalesHistory>(extraLoaders, './fixtures/extra/Lich_su_ban_mo_phong.json')
export const loadAi01History = () => load<Ai01History>(extraLoaders, './fixtures/extra/Lich_su_ban_ai01.json')
