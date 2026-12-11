/** Diễn giải cảnh báo AI thành câu dễ hiểu (20/11/2026) — mẫu cảnh báo lấy từ đầu ra thật của lớp AI ngày 20/11. */
import { describe, expect, it } from 'vitest'
import type { AiEnvelopeMeta } from '../../api/types.ts'
import { thongDiepAi } from './aiThongDiep.ts'

const meta = (m: Partial<AiEnvelopeMeta>): AiEnvelopeMeta => ({
  moduleId: 'AI-01',
  moduleName: '',
  contractVersion: '1.7',
  generatedAt: '2026-11-19T17:33:00.000Z',
  evaluationDate: '2026-11-20',
  dataAsOf: '2026-11-19',
  modelVersion: 'baseline_ma14+shadow:lgb_retailsmart_sku_21d_v5',
  datasetVersion: null,
  provenance: 'X',
  isSynthetic: true,
  decisionPolicy: 'ADVISORY_ONLY',
  warnings: [],
  summary: {},
  recordCount: 0,
  stale: false,
  soGioCanhBao: 36,
  ...m,
})

const texts = (m: AiEnvelopeMeta) => thongDiepAi(m).map((t) => t.noiDung)

describe('thongDiepAi', () => {
  it('AI-01 khởi động: số ngày bán thật, cách dự báo, mùa vụ, hàng chưa đủ ngày', () => {
    const t = texts(
      meta({
        summary: {
          salesHistory: { source: 'MO_PHONG_KHOI_DONG+RSMART_HOA_DON', warmStart: { realDays: 5 } },
          forecastMethod: 'BASELINE_MA14',
          seasonality: { apDung: true, lyDo: null },
          insufficientHistoryCount: 3,
        },
      }),
    )
    expect(t[0]).toMatch(/mới có 5 ngày bán thật/)
    expect(t).toContain('Cách dự báo: lấy trung bình bán mỗi ngày của 14 ngày gần nhất.')
    expect(t.some((x) => /mùa \(nóng \/ mưa \/ lạnh\), lễ tết/.test(x))).toBe(true)
    expect(t).toContain('3 mặt hàng mới bán chưa đủ 28 ngày nên AI chưa dự báo.')
    expect(t.join(' ')).not.toMatch(/P50|conformal|expectedUnits|MO_PHONG|F-0/)
  })

  it('AI-03 / AI-04 / AI-05: diễn giải cảnh báo gốc, có việc nên làm', () => {
    const a3 = thongDiepAi(
      meta({
        moduleId: 'AI-03',
        warnings: [
          'Trần giảm giá 30% (quản lý cấu hình, R10-11); biên gộp tối thiểu 5%; làm tròn bội 100đ, 0,5 lên (R10-10, F-16) — nguồn Cau_hinh@RSMART_MONGO:rsmart.',
        ],
      }),
    )
    expect(a3[0]?.noiDung).toMatch(/không đề xuất giảm quá 30% và luôn giữ lãi tối thiểu 5%/)
    expect(a3[0]?.viec?.den).toBe('/thiet-lap/quy-tac-kinh-doanh')
    const a4 = thongDiepAi(
      meta({
        moduleId: 'AI-04',
        warnings: [
          'Lead time theo nguồn: ESTIMATED 696 (MEASURED cần ≥ 3 lần nhập theo đơn đặt hàng).',
          'Điều kiện mua NCC (NCC_San_pham): quy cách biết 0/696, MOQ biết 0/696 mặt hàng — chưa biết thì đặt lẻ theo đơn vị cơ bản (F-09: cần cập nhật ở Đối tác › điều kiện mua).',
        ],
      }),
    )
    expect(a4.map((x) => x.loai)).toEqual(['warning', 'info'])
    expect(a4[0]?.viec?.den).toBe('/doi-tac/nha-cung-cap')
    const a5 = texts(
      meta({ moduleId: 'AI-05', warnings: ['Chưa có hóa đơn thật trong DB. Không dùng doanh số mô phỏng.'] }),
    )
    expect(a5[0]).toMatch(/chưa đánh giá được khuyến mại/)
  })

  it('số bán đã cũ → nói rõ vì sao không có đề xuất; không khớp mẫu thì không đoán', () => {
    const t = thongDiepAi(
      meta({
        moduleId: 'AI-04',
        dataAsOf: '2026-08-31',
        warnings: ['Dữ liệu bán hàng dừng ở 2026-08-31, cũ hơn ngày đánh giá 73 ngày (tối đa 2) (F-04).'],
      }),
    )
    expect(t[0]?.noiDung).toMatch(/Từ sau ngày 31\/08\/2026 chưa có hóa đơn bán nào/)
    expect(thongDiepAi(meta({ moduleId: 'AI-02', warnings: ['một câu lạ'] }))).toEqual([])
  })
})
