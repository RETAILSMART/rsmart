/**
 * Phase 6 · S3 — phương pháp dự báo chính của AI-01 (Cau_hinh.ai.phuongPhapDuBao, DMC-22; chủ dự án chốt 17/11/2026):
 * AI chấm điểm và chỉ báo; quản lý / chủ cửa hàng bật phương pháp ĐẠT ĐIỀU KIỆN trên bảng điểm AI-01 mới nhất; về trung
 * bình 14 ngày luôn được; có nhật ký; lưu quy tắc kinh doanh không làm mất lựa chọn.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { AiDuBao, CauHinh, ItemResponse } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { collection } from './db.ts'
import { type AiModule, type RawEnvelope, setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect(err).toMatchObject({ status, code })
}

const put = (phuongPhapDuBao: string) =>
  apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/phuong-phap-du-bao', { phuongPhapDuBao }).then(
    (r) => r.data,
  )

/** AI-01 chạy trên hóa đơn thật, 9 tuần đã chấm, "trung bình 14 ngày × hệ số thứ" đạt điều kiện. */
async function useScoreboard() {
  const base = (await fixtureExtraSource.envelope('AI-01')) as RawEnvelope
  const env: RawEnvelope = structuredClone(base)
  const m = (label: string, eligible: boolean, reasons: string[] = []) => ({
    label,
    weeks: 9,
    wapeFastMedium: eligible ? 52.1 : 60.3,
    biasPct: 1.2,
    coverageP90: 0.9,
    ratioToBaseline: eligible ? 0.93 : 1.02,
    eligible,
    reasons,
  })
  env.summary = {
    ...env.summary,
    forecastMethod: 'BASELINE_MA14',
    salesHistory: { source: 'RSMART_HOA_DON' },
    methodLabels: {
      BASELINE_MA14: 'Trung bình 14 ngày',
      MA14_THEO_THU: 'Trung bình 14 ngày × hệ số thứ của cửa hàng',
    },
    methodScoreboard: {
      weeks: 9,
      baseline: 'BASELINE_MA14',
      gate: { minWeeks: 8, maxWapeRatio: 0.95, maxAbsBiasPct: 5, coverageP90: [0.85, 0.95] },
      methods: {
        BASELINE_MA14: m('Trung bình 14 ngày', false),
        MA14_THEO_THU: m('Trung bình 14 ngày × hệ số thứ của cửa hàng', true),
        TSB: m('TSB', false, ['sai số chưa thấp hơn 5% so với trung bình 14 ngày']),
      },
      eligibleMethods: ['MA14_THEO_THU'],
    },
  }
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (mod: AiModule) => (mod === 'AI-01' ? Promise.resolve(env) : fixtureExtraSource.envelope(mod)),
  })
}

describe('Phương pháp dự báo chính AI-01 (DMC-22)', () => {
  it('chưa có bảng điểm: chỉ trung bình 14 ngày; phương pháp khác bị chặn; body sai → 400', async () => {
    await expectError(put('TSB'), 409, 'PHUONG_PHAP_CHUA_DAT_DIEU_KIEN')
    await expectError(put('KHONG_CO'), 400, 'THAM_SO_KHONG_HOP_LE')
    const cfg = await put('BASELINE_MA14') // đang dùng → không đổi, không ghi nhật ký
    expect(cfg.ai.phuongPhapDuBao).toBe('BASELINE_MA14')
    expect(
      (await collection('Audit_log')).filter((a) => a.hanhDong === 'DOI_PHUONG_PHAP_DU_BAO'),
    ).toHaveLength(0)
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao')).data
    expect(d.bangDiem).toBeNull()
  })

  it('bảng điểm báo đạt → quản lý bật; lưu quy tắc giữ lựa chọn; về trung bình 14 ngày; thu ngân không có quyền', async () => {
    await useScoreboard()
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao')).data
    expect(d.bangDiem).toMatchObject({ soTuan: 9, datDieuKien: ['MA14_THEO_THU'] })
    expect(d.bangDiem?.phuongPhap.find((p) => p.ma === 'TSB')?.lyDo).toEqual([
      'sai số chưa thấp hơn 5% so với trung bình 14 ngày',
    ])
    await expectError(put('TSB'), 409, 'PHUONG_PHAP_CHUA_DAT_DIEU_KIEN')

    setDemoVaiTro('THU_NGAN')
    await expectError(put('MA14_THEO_THU'), 403, 'KHONG_CO_QUYEN')
    setDemoVaiTro('QUAN_LY')
    const cfg = await put('MA14_THEO_THU')
    expect(cfg.ai).toMatchObject({ phuongPhapDuBao: 'MA14_THEO_THU', nguoiDoiPhuongPhap: 'ND002' })
    expect(cfg.ai.ngayDoiPhuongPhap).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    const log = (await collection('Audit_log')).filter((a) => a.hanhDong === 'DOI_PHUONG_PHAP_DU_BAO')
    expect(log.map((a) => [a.truoc, a.sau])).toEqual([
      [{ phuongPhapDuBao: 'BASELINE_MA14' }, { phuongPhapDuBao: 'MA14_THEO_THU' }],
    ])

    setDemoVaiTro('CHU_CUA_HANG')
    const rules = (await apiGet<ItemResponse<CauHinh>>('/cau-hinh')).data
    const saved = (
      await apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh', {
        quyTacGiamGia: rules.quyTacGiamGia,
        tonKho: { soNgayCanhBaoHetHan: 5, soNgayNgungBanTruocHSD: 0 },
        ai: { soGioCanhBaoDuLieuCu: 48 },
      })
    ).data
    expect(saved.ai).toMatchObject({ soGioCanhBaoDuLieuCu: 48, phuongPhapDuBao: 'MA14_THEO_THU' })

    expect((await put('BASELINE_MA14')).ai.phuongPhapDuBao).toBe('BASELINE_MA14')
  })
})
