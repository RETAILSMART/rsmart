/**
 * Phase 6 · S4 — envelope 1.4: AI-02 cảnh báo theo xác suất hết hàng + cảnh báo phụ; AI-04 nhập tới mức theo phân vị,
 * nhóm ABC-XYZ, hàng tươi (newsvendor), lãi gộp có thể mất (xếp hạng, không giới hạn ngân sách — chủ dự án chốt 17/11).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet } from '../api/client.ts'
import type {
  AiCanhBaoTonKho,
  AiDeXuatNhap,
  AiDeXuatNhapNhom,
  ItemResponse,
  ListMeta,
  ListResponse,
} from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { type R, useS4Envelopes } from '../test/aiS4Envelopes.ts'
import { type RawEnvelope, setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'
import { loadRef } from './handlers/ai.ts'
import { canhBaoRows, deXuatNhapRows } from './services/ai.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

type CanhBaoList = ListResponse<AiCanhBaoTonKho, ListMeta & { tongHopPhu: Record<string, number> }>

describe('AI-02 theo xác suất + cảnh báo phụ (S4)', () => {
  it('đọc xác suất, cửa sổ, cảnh báo phụ (bỏ loại không biết); lọc theo cảnh báo phụ kèm số đếm', async () => {
    const { e2 } = await useS4Envelopes()
    const all = await apiGet<CanhBaoList>('/ai/canh-bao-ton-kho', { pageSize: 100 })
    expect(all.meta.tongHopPhu).toEqual({ NEAR_EXPIRY: 1, DEAD_STOCK: 1 })
    const near = await apiGet<CanhBaoList>('/ai/canh-bao-ton-kho', { canhBaoPhu: 'NEAR_EXPIRY' })
    expect(near.meta.total).toBe(1)
    expect(near.data[0]).toMatchObject({
      maBanGhi: (e2.records[0] as R).sku,
      riskMethod: 'PROBABILISTIC_AI01',
      protectionDays: 3,
      stockoutProbability: 0.45,
      stockoutProbabilityCycle: 0.8,
      canhBaoPhu: [{ loai: 'NEAR_EXPIRY', chiTiet: expect.stringContaining('xem AI-03') }],
    })
    const dead = await apiGet<CanhBaoList>('/ai/canh-bao-ton-kho', { canhBaoPhu: 'DEAD_STOCK' })
    expect(dead.data.map((r) => r.canhBaoPhu[0]?.loai)).toEqual(['DEAD_STOCK'])
  })

  it('envelope cũ (< 1.4): mức đã đánh giá là theo trung bình, hết hàng / thiếu dữ liệu là không áp dụng', async () => {
    const env = (await fixtureExtraSource.envelope('AI-02')) as RawEnvelope
    const rows = canhBaoRows(env, await loadRef())
    for (const r of rows) {
      expect(r.riskMethod).toBe(
        ['STOCKOUT_RISK', 'LOW_STOCK', 'NORMAL'].includes(r.alertLevel)
          ? 'DETERMINISTIC_MEAN'
          : 'KHONG_AP_DUNG',
      )
      expect([r.stockoutProbability, r.canhBaoPhu]).toEqual([null, []])
    }
  })
})

describe('AI-04 theo phân vị / ABC-XYZ / newsvendor (S4)', () => {
  it('trường mới; đơn vị nhập chỉ khi khác đơn vị cơ bản; lãi có thể mất chỉ khi xem được giá vốn', async () => {
    const { e4, first, second } = await useS4Envelopes()
    const ref = await loadRef()
    const rows = deXuatNhapRows(e4, ref, true)
    const a = rows.find((r) => r.maBanGhi === first.sku) as AiDeXuatNhap
    expect(a).toMatchObject({
      policy: 'QUANTILE_ORDER_UP_TO',
      abcXyz: 'AX',
      abcXyzSource: 'RSMART_HOA_DON',
      serviceLevel: 0.98,
      stockoutProbabilityBeforeArrival: 0.42,
      priorityScoreVnd: 125_400,
      soLuongTheoDonViNhap: '2',
    })
    expect(a.donViNhap).toBeTruthy()
    const b = rows.find((r) => r.maBanGhi === second.sku) as AiDeXuatNhap
    expect(b).toMatchObject({
      policy: 'NEWSVENDOR',
      reviewPeriodDays: 1,
      donViNhap: null,
      soLuongTheoDonViNhap: null,
    })
    const noCost = deXuatNhapRows(e4, ref, false).find((r) => r.maBanGhi === first.sku) as AiDeXuatNhap
    expect(noCost.priorityScoreVnd).toBeUndefined()
  })

  it('nhóm NCC: tổng lãi có thể mất của dòng chờ duyệt; envelope cũ → chính sách số ngày tồn an toàn', async () => {
    const { first } = await useS4Envelopes()
    const groups = (await apiGet<ItemResponse<AiDeXuatNhapNhom[]>>('/ai/de-xuat-nhap-hang')).data
    const g = groups.find((x) => x.records.some((r) => r.maBanGhi === first.sku)) as AiDeXuatNhapNhom
    const expected = g.records
      .filter((r) => r.status === 'RECOMMENDED' || r.status === 'REQUIRES_MANAGER_REVIEW')
      .reduce((s, r) => s + (r.priorityScoreVnd ?? 0), 0)
    expect(g.tongLaiGopCoTheMat).toBe(expected)
    expect(g.tongLaiGopCoTheMat).toBeGreaterThanOrEqual(125_400)

    const old = (await fixtureExtraSource.envelope('AI-04')) as RawEnvelope
    for (const r of deXuatNhapRows(old, await loadRef(), true))
      expect(r.policy).toBe(r.priority === 'INSUFFICIENT_DATA' ? 'KHONG_AP_DUNG' : 'BUFFER_DAYS')
  })
})
