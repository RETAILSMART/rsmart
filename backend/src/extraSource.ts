/**
 * Dữ liệu ngoài collection cho backend (web/src/mocks/extraData.ts › ExtraDataSource):
 * - Envelope AI: ĐỌC file ai/outputs/*.json do lớp AI ghi nguyên tử (CLAUDE.md INV-02) — đọc lại khi file đổi.
 * - Lịch sử bán MÔ PHỎNG cho biểu đồ trước ngày khởi tạo (giống bản demo, có nhãn mô phỏng trên giao diện).
 *   Tắt bằng RSMART_DEMO_HISTORY=false khi chạy cửa hàng thật.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { collection } from '../../web/src/mocks/db.ts'
import {
  AI_FILES,
  type Ai01History,
  type AiModule,
  type AiRunner,
  type BackupService,
  type ExtraDataSource,
  type RawEnvelope,
  type SalesHistory,
} from '../../web/src/mocks/extraData.ts'
import { buildDemoHistory } from '../../web/scripts/demo-history.ts'

export function createExtraSource(
  aiOutputDir: string,
  demoHistory: boolean,
  aiRunner?: AiRunner,
  backup?: BackupService,
): ExtraDataSource {
  const envelopes = new Map<string, { mtimeMs: number; data: RawEnvelope }>()
  let history: Promise<{ moPhong: SalesHistory; ai01: Ai01History } | null> | null = null

  async function loadHistory() {
    if (!demoHistory) return null
    const [cauHinh, sanPham] = await Promise.all([collection('Cau_hinh'), collection('San_pham')])
    const ngayKhoiTao = cauHinh[0]?.ngayKhoiTao
    if (!ngayKhoiTao) return null
    const oldToNew = new Map(sanPham.flatMap((s) => (s.maSKUCu ?? []).map((c) => [c, s.maSKU] as const)))
    return buildDemoHistory(ngayKhoiTao, oldToNew) as { moPhong: SalesHistory; ai01: Ai01History }
  }

  return {
    async envelope(m: AiModule) {
      const file = path.join(aiOutputDir, AI_FILES[m])
      if (!existsSync(file)) return null
      const { mtimeMs } = statSync(file)
      const hit = envelopes.get(file)
      if (hit && hit.mtimeMs === mtimeMs) return hit.data
      const data = JSON.parse(readFileSync(file, 'utf8')) as RawEnvelope
      envelopes.set(file, { mtimeMs, data })
      return data
    },
    async salesHistory() {
      history ??= loadHistory()
      return (await history)?.moPhong ?? null
    },
    async ai01History() {
      history ??= loadHistory()
      return (await history)?.ai01 ?? null
    },
    // S6: file vận hành do lớp AI ghi nguyên tử (export_status.json, ai_monitoring.json)
    async aiFile(name) {
      const file = path.join(aiOutputDir, name)
      if (!existsSync(file)) return null
      try {
        return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      } catch {
        return null // đang ghi dở / hỏng → coi như chưa có
      }
    },
    ...(aiRunner ? { aiRunner } : {}),
    ...(backup ? { backup } : {}),
  }
}
