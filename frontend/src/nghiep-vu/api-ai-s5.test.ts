/**
 * Phase 6 · S5 — AI-03 giờ vàng (KM nháp theo lô + khung giờ) và tồn chậm (KM nháp cả mặt hàng, không theo lô); AI-05
 * lãi ròng tăng thêm + khoảng tin cậy. Chủ dự án chốt 17/11/2026: không bán dưới giá vốn (trần an toàn vẫn chặn).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { AiDeXuatGiamGia, AiHieuQuaKm, ItemResponse, KhuyenMai } from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { useS5Envelopes } from '../test/aiS5Envelopes.ts'
import { setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

const rows = async () => (await apiGet<ItemResponse<AiDeXuatGiamGia[]>>('/ai/de-xuat-giam-gia')).data
const approve = (generatedAt: string, maBanGhi: string, phanTramGiam: string) =>
  apiSend<ItemResponse<{ maKhuyenMai: string }>>('POST', '/ai/de-xuat/AI-03/duyet', {
    generatedAt,
    maBanGhi,
    phanTramGiam,
  })
const km = async (ma: string) => (await apiGet<ItemResponse<KhuyenMai>>(`/khuyen-mai/${ma}`)).data

describe('AI-03 sau S5', () => {
  it('đọc loại đề xuất, khóa (lô / mã hàng), khung giờ, số bán / hủy, độ co giãn, hiệu quả (người xem giá vốn)', async () => {
    await useS5Envelopes()
    const [lot, golden, slow] = await rows()
    expect(lot).toMatchObject({
      recordType: 'NEAR_EXPIRY',
      maBanGhi: 'LH202610_0609',
      method: 'EXPECTED_VALUE',
    })
    expect(golden).toMatchObject({
      recordType: 'GOLDEN_HOUR',
      maBanGhi: 'LH202610_0052',
      khungGio: { tu: '20:00', den: '23:59' },
      expectedWasteUnitsNoDiscount: 9,
      expectedWasteUnits: 4,
    })
    expect(slow).toMatchObject({
      recordType: 'SLOW_MOVING',
      maBanGhi: 'SP000001',
      maLoHang: null,
      hanSuDung: null,
      runwayDaysBefore: 150,
      runwayDaysAfter: 58,
      freedCapitalVnd: 525_000,
      elasticitySource: 'ELASTICITY_PRIOR_CONFIG',
    })
  })

  it('duyệt giờ vàng → KM nháp chỉ cho lô đó, khung 20:00–23:59 hôm nay', async () => {
    const { e3 } = await useS5Envelopes()
    const { data } = await approve(e3.generatedAt as string, 'LH202610_0052', '20')
    const k = await km(data.maKhuyenMai)
    expect(k.maLoHangApDung).toEqual(['LH202610_0052'])
    expect(k.lichApDung.khungGio).toEqual([{ tu: '20:00', den: '23:59' }])
    expect(k.tenKhuyenMai).toBe('Giờ vàng giảm 20% lô LH202610_0052')
    expect(k.trangThai).toBe('NHAP')
    expect(k.maDeXuatAI).toContain('#LH202610_0052')
  })

  it('duyệt tồn chậm → KM nháp cả mặt hàng (không theo lô) tới ngày AI đề xuất; trần an toàn vẫn chặn', async () => {
    const { e3 } = await useS5Envelopes()
    const gen = e3.generatedAt as string
    await expect(approve(gen, 'SP000001', '30')).rejects.toBeInstanceOf(ApiError)
    const { data } = await approve(gen, 'SP000001', '15')
    const k = await km(data.maKhuyenMai)
    expect(k.maLoHangApDung).toEqual([])
    expect(k.apDungCho.maSKU).toEqual(['SP000001'])
    expect(k.lichApDung.khungGio).toBeNull()
    expect(k.hieuLucDen).toBe('2026-12-12T16:59:59.999Z')
    expect(k.tenKhuyenMai).toBe('Giảm 15% xả tồn SP000001')
    const after = (await rows()).find((r) => r.maBanGhi === 'SP000001')
    expect(after?.phanHoi?.hanhDong).toBe('DUYET')
    await expect(approve(gen, 'SP000001', '15')).rejects.toMatchObject({ code: 'DE_XUAT_DA_XU_LY' })
  })

  it('từ chối đề xuất tồn chậm theo mã hàng', async () => {
    const { e3 } = await useS5Envelopes()
    await apiSend('POST', '/ai/de-xuat/AI-03/tu-choi', {
      generatedAt: e3.generatedAt,
      maBanGhi: ['SP000001'],
      lyDo: 'Hàng sắp có đợt KM của NCC',
    })
    const after = (await rows()).find((r) => r.maBanGhi === 'SP000001')
    expect(after?.phanHoi?.hanhDong).toBe('TU_CHOI')
  })

  it('envelope cũ (< 1.5): mọi đề xuất là lô cận hạn, khóa = mã lô', async () => {
    const [r] = await rows()
    expect(r).toMatchObject({ recordType: 'NEAR_EXPIRY', maBanGhi: 'LH202610_0609', method: 'HEURISTIC_IPR' })
    expect(r?.khungGio).toBeNull()
  })
})

describe('AI-05 sau S5', () => {
  it('lãi ròng tăng thêm, khoảng tin cậy, số cửa sổ placebo, phương pháp số liệu nền', async () => {
    const { e5 } = await useS5Envelopes()
    const list = (await apiGet<ItemResponse<AiHieuQuaKm[]>>('/ai/hieu-qua-khuyen-mai')).data
    const r = list.find((x) => x.promotionId === (e5.records[0] as { promotionId: string }).promotionId)
    expect(r).toMatchObject({
      outcomeStatus: 'INCONCLUSIVE',
      baselineMethod: 'BASELINE_MA14',
      netIncrementalGrossProfit: 200_000,
      netCiLow: -50_000,
      netCiHigh: 450_000,
      placeboWindows: 42,
      conclusionBasis: 'CI95_PLACEBO',
    })
  })
})
