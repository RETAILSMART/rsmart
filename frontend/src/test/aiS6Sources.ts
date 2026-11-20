/** Phase 6 · S6 — nguồn dữ liệu AI cho test: AI-01 "chạy trên hóa đơn thật", file vận hành, bộ chạy AI giả. */
import type { AiLuotChay } from '../api/types.ts'
import { type AiModule, type AiRunner, type RawEnvelope, setExtraDataSource } from '../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../nghiep-vu/extraFixtures.ts'

export function fakeRunner(): AiRunner & { calls: string[] } {
  let state: AiLuotChay = {
    dangChay: false,
    loai: null,
    nguoiChay: null,
    batDauLuc: null,
    ketThucLuc: null,
    thanhCong: null,
    thongBao: null,
    lichHangNgay: '02:00',
    lanChayTiepTheo: '2026-11-13T19:00:00.000Z',
  }
  const calls: string[] = []
  return {
    calls,
    start(loai, nguoiChay) {
      if (state.dangChay) return { batDau: false, lyDo: 'Đang có một lượt chạy AI' }
      calls.push(`${loai}:${nguoiChay}`)
      state = { ...state, dangChay: true, loai, nguoiChay }
      return { batDau: true }
    },
    status: () => state,
  }
}

export async function useS6Sources(opts: {
  realData?: boolean
  /** S8: AI-01 đang chạy trên lịch sử khởi động (mô phỏng gần đây + < 28 ngày hóa đơn). */
  khoiDong?: boolean
  status?: Record<string, unknown> | null
  monitoring?: Record<string, unknown> | null
  runner?: AiRunner
}) {
  const e1 = structuredClone((await fixtureExtraSource.envelope('AI-01')) as RawEnvelope)
  if (opts.realData) e1.summary = { ...e1.summary, salesHistory: { source: 'RSMART_HOA_DON', realDays: 40 } }
  if (opts.khoiDong)
    e1.summary = {
      ...e1.summary,
      salesHistory: { source: 'MO_PHONG_KHOI_DONG+RSMART_HOA_DON', realDays: 10 },
    }
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (m: AiModule) => (m === 'AI-01' ? Promise.resolve(e1) : fixtureExtraSource.envelope(m)),
    aiFile: (name) =>
      Promise.resolve(name === 'export_status.json' ? (opts.status ?? null) : (opts.monitoring ?? null)),
    ...(opts.runner ? { aiRunner: opts.runner } : {}),
  })
}
