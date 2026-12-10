/**
 * Dữ liệu ngoài collection cho backend (frontend/src/nghiep-vu/extraData.ts › ExtraDataSource):
 * - Envelope AI: ĐỌC file ai/outputs/*.json do lớp AI ghi nguyên tử (CLAUDE.md INV-02) — đọc lại khi file đổi;
 *   hoặc (máy chủ không có ổ đĩa / không chạy AI — RSMART_AI_NGUON=db) đọc collection AI_ket_qua do máy tại cửa hàng
 *   đẩy lên (DMC-31, backend/src/aiKetQua.ts) — cùng nội dung envelope.
 * - Lịch sử bán MÔ PHỎNG cho biểu đồ trước ngày khởi tạo (giống bản demo, có nhãn mô phỏng trên giao diện).
 *   Tự tắt khi database ở chế độ bán thật (không còn mặt hàng MO_PHONG); tắt hẳn bằng RSMART_DEMO_HISTORY=false.
 *   Dựng lỗi → bỏ qua (biểu đồ không có phần mô phỏng), không làm hỏng API.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { collection, find } from '../../frontend/src/nghiep-vu/db.ts'
import {
  AI_FILES,
  type Ai01History,
  type AiModule,
  type AiRunner,
  type BackupService,
  type ExtraDataSource,
  type RawEnvelope,
  type SalesHistory,
} from '../../frontend/src/nghiep-vu/extraData.ts'
import { buildDemoHistory } from '../../frontend/scripts/demo-history.ts'

export function createExtraSource(
  aiOutputDir: string,
  demoHistory: boolean,
  aiRunner?: AiRunner,
  backup?: BackupService,
  /** Đọc kết quả AI từ DB thay vì file (taoBoDocKetQua). */
  docKetQua?: (tenFile: string) => Promise<Record<string, unknown> | null>,
): ExtraDataSource {
  const envelopes = new Map<string, { mtimeMs: number; data: RawEnvelope }>()
  type History = { moPhong: SalesHistory; ai01: Ai01History } | null
  // Dựng lại khi ngày khởi tạo / danh mục mô phỏng đổi (chuyển sang bán thật) — không cần khởi động lại máy chủ
  let history: { key: string; value: Promise<History> } | null = null

  function buildHistory(ngayKhoiTao: string, oldToNew: ReadonlyMap<string, string>): Promise<History> {
    try {
      return Promise.resolve(buildDemoHistory(ngayKhoiTao, oldToNew) as NonNullable<History>)
    } catch (e) {
      // Lịch sử mô phỏng chỉ để vẽ biểu đồ — lỗi (VD file nguồn không phủ khoảng ngày) không được làm hỏng Tổng quan / báo cáo
      console.warn(`Bỏ qua lịch sử bán mô phỏng: ${e instanceof Error ? e.message : String(e)}`)
      return Promise.resolve(null)
    }
  }

  async function loadHistory(): Promise<History> {
    if (!demoHistory) return null
    const [cauHinh, moPhong] = await Promise.all([
      collection('Cau_hinh'),
      find('San_pham', { loaiDuLieu: 'MO_PHONG' }),
    ])
    const ngayKhoiTao = cauHinh[0]?.ngayKhoiTao
    // Chế độ bán thật (init-db --ban-that): danh mục đã đổi nhãn THAT → không trình bày doanh số mô phỏng (CLAUDE.md §0.8)
    if (!ngayKhoiTao || !moPhong.length) return null
    const key = `${ngayKhoiTao}|${moPhong.length}`
    if (history?.key !== key) {
      const oldToNew = new Map(moPhong.flatMap((s) => (s.maSKUCu ?? []).map((c) => [c, s.maSKU] as const)))
      history = { key, value: buildHistory(ngayKhoiTao, oldToNew) }
    }
    return history.value
  }

  return {
    async envelope(m: AiModule) {
      if (docKetQua) return (await docKetQua(AI_FILES[m])) as RawEnvelope | null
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
      return (await loadHistory())?.moPhong ?? null
    },
    async ai01History() {
      return (await loadHistory())?.ai01 ?? null
    },
    // S6: file vận hành do lớp AI ghi nguyên tử (export_status.json, ai_monitoring.json)
    async aiFile(name) {
      if (docKetQua) return docKetQua(name)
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
