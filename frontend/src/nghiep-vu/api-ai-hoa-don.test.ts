/**
 * Phase 6 · S2: khi AI-01 chạy trên HÓA ĐƠN THẬT (envelope summary.salesHistory.source = RSMART_HOA_DON), màn Dự báo và
 * tab AI của hàng hóa vẽ lịch sử 28 ngày từ hóa đơn trong DB (không phải dữ liệu huấn luyện mô phỏng), ghi rõ phương pháp
 * (trung bình 14 ngày) và kèm số của mô hình chạy song song để so.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../api/client.ts'
import type { AiDuBao, AiSanPham, ItemResponse } from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { type AiModule, type RawEnvelope, setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

/** AI-01 như khi chạy trên hóa đơn tới 13/11/2026 (dữ liệu khác giữ bộ đầu ra cố định 12/11). */
async function useRealHistoryEnvelope() {
  const base = (await fixtureExtraSource.envelope('AI-01')) as RawEnvelope
  const env: RawEnvelope = structuredClone(base)
  env.dataAsOf = '2026-11-13'
  env.isSynthetic = false
  env.summary = {
    ...env.summary,
    forecastMethod: 'BASELINE_MA14',
    salesHistory: { source: 'RSMART_HOA_DON', storeStart: '2026-10-01', dataEnd: '2026-11-13', realDays: 44 },
  }
  env.records = env.records.map((r) => ({ ...r, forecastMethod: 'BASELINE_MA14', modelExpectedUnits: 3.5 }))
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (m: AiModule) => (m === 'AI-01' ? Promise.resolve(env) : fixtureExtraSource.envelope(m)),
  })
}

async function sell(soLuong: string) {
  await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
  await apiSend('POST', '/hoa-don', {
    idempotencyKey: 'ai-hoa-don-test-0001',
    maKhachHang: null,
    chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong, donGia: 22_000, giamGiaDong: 0, lo: null }],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000 * Number(soLuong), maGiaoDich: null }],
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
  })
}

describe('AI-01 trên hóa đơn thật — màn Dự báo & tab AI của hàng hóa', () => {
  it('chưa có hóa đơn (bộ đầu ra cố định): lịch sử mô phỏng, phương pháp mô hình', async () => {
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU: 'SP000001' })).data
    expect([d.nguonLichSu, d.phuongPhap]).toEqual(['MO_PHONG', 'LGBM'])
    expect(d.sku?.duBao.every((p) => p.modelExpectedUnits === null)).toBe(true)
  })

  it('lịch sử 28 ngày từ hóa đơn hoàn thành tới ngày dữ liệu cuối; kèm số của mô hình để so', async () => {
    await sell('3')
    await useRealHistoryEnvelope()
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU: 'SP000001' })).data
    expect([d.nguonLichSu, d.phuongPhap]).toEqual(['HOA_DON', 'BASELINE_MA14'])
    expect(d.sku?.lichSu).toHaveLength(28)
    expect(d.sku?.lichSu[0]).toEqual({ ngay: '2026-10-17', soLuong: 0 })
    expect(d.sku?.lichSu.at(-1)).toEqual({ ngay: '2026-11-13', soLuong: 3 })
    expect(d.lichSuCuaHang.at(-1)).toEqual({ ngay: '2026-11-13', soLuong: 3 })
    expect(d.sku?.duBao.length).toBe(7)
    expect(d.sku?.duBao.every((p) => p.modelExpectedUnits === 3.5)).toBe(true)

    const tab = (await apiGet<ItemResponse<AiSanPham>>('/ai/san-pham/SP000001')).data
    expect([tab.duBaoNguonLichSu, tab.duBaoPhuongPhap]).toEqual(['HOA_DON', 'BASELINE_MA14'])
    expect(tab.duBao?.lichSu.at(-1)).toEqual({ ngay: '2026-11-13', soLuong: 3 })
  })

  it('S8 khởi động: lịch sử 28 ngày lấy từ AI-01 (summary.recentHistory), không cộng lại hóa đơn', async () => {
    await sell('3') // hóa đơn trong DB không được cộng thêm — AI-01 đã gộp phần thật vào lịch sử khởi động
    const base = (await fixtureExtraSource.envelope('AI-01')) as RawEnvelope
    const env: RawEnvelope = structuredClone(base)
    env.dataAsOf = '2026-11-13'
    const series = Array.from({ length: 28 }, (_, i) => (i < 18 ? 2 : 5))
    env.summary = {
      ...env.summary,
      forecastMethod: 'BASELINE_MA14',
      salesHistory: { source: 'MO_PHONG_KHOI_DONG+RSMART_HOA_DON', storeStart: '2026-11-04', realDays: 10 },
      recentHistory: {
        tuNgay: '2026-10-17',
        soNgay: 28,
        sku: { SP000001: series, SP000002: series.map(() => 1) },
      },
    }
    env.records = env.records.map((r) => ({ ...r, forecastMethod: 'BASELINE_MA14' }))
    setExtraDataSource({
      ...fixtureExtraSource,
      envelope: (m: AiModule) => (m === 'AI-01' ? Promise.resolve(env) : fixtureExtraSource.envelope(m)),
    })
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU: 'SP000001' })).data
    expect([d.nguonLichSu, d.phuongPhap]).toEqual(['KHOI_DONG', 'BASELINE_MA14'])
    expect(d.sku?.lichSu).toHaveLength(28)
    expect(d.sku?.lichSu[0]).toEqual({ ngay: '2026-10-17', soLuong: 2 })
    expect(d.sku?.lichSu.at(-1)).toEqual({ ngay: '2026-11-13', soLuong: 5 })
    expect(d.lichSuCuaHang.at(-1)).toEqual({ ngay: '2026-11-13', soLuong: 6 })
    const tab = (await apiGet<ItemResponse<AiSanPham>>('/ai/san-pham/SP000001')).data
    expect(tab.duBaoNguonLichSu).toBe('KHOI_DONG')
  })
})
