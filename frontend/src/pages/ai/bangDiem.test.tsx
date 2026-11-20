/**
 * Phase 6 · S3: màn Dự báo AI-01 hiện bảng điểm phương pháp khi AI chạy trên hóa đơn thật; Thiết lập › Quy tắc kinh doanh
 * cho chọn phương pháp đạt điều kiện (phương pháp chưa đạt bị khóa) — chủ dự án chốt 17/11/2026.
 */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { type AiModule, type RawEnvelope, setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

async function useScoreboard() {
  const env: RawEnvelope = structuredClone((await fixtureExtraSource.envelope('AI-01')) as RawEnvelope)
  const m = (label: string, eligible: boolean, wape: number, reasons: string[] = []) => ({
    label,
    weeks: 9,
    wapeFastMedium: wape,
    biasPct: -1.5,
    coverageP90: 0.9,
    ratioToBaseline: Math.round((wape / 60) * 1000) / 1000,
    eligible,
    reasons,
  })
  env.summary = {
    ...env.summary,
    forecastMethod: 'BASELINE_MA14',
    methodLabels: { BASELINE_MA14: 'Trung bình 14 ngày' },
    methodScoreboard: {
      weeks: 9,
      gate: { minWeeks: 8, maxWapeRatio: 0.95, maxAbsBiasPct: 5, coverageP90: [0.85, 0.95] },
      methods: {
        BASELINE_MA14: m('Trung bình 14 ngày', false, 60),
        MA14_THEO_THU: m('Trung bình 14 ngày × hệ số thứ của cửa hàng', true, 54),
        TSB: m('TSB (hàng bán chậm, gián đoạn)', false, 61, [
          'sai số chưa thấp hơn 5% so với trung bình 14 ngày',
        ]),
      },
      eligibleMethods: ['MA14_THEO_THU'],
    },
  }
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (mod: AiModule) => (mod === 'AI-01' ? Promise.resolve(env) : fixtureExtraSource.envelope(mod)),
  })
}

describe('Bảng điểm phương pháp dự báo (S3)', () => {
  it('màn AI-01: bảng điểm, phương pháp đang dùng, phương pháp đạt điều kiện, lý do chưa đạt', async () => {
    await useScoreboard()
    renderApp('/ai/du-bao')
    const card = (await screen.findByText('Bảng điểm phương pháp dự báo — 9 tuần hóa đơn')).closest(
      '.ant-card',
    ) as HTMLElement
    expect(within(card).getByText('Đang dùng')).toBeInTheDocument()
    expect(within(card).getByText('Đạt điều kiện')).toBeInTheDocument()
    expect(within(card).getByText('sai số chưa thấp hơn 5% so với trung bình 14 ngày')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Đổi phương pháp trong Thiết lập' })).toHaveAttribute(
      'href',
      '/thiet-lap/quy-tac-kinh-doanh',
    )
  })

  it('Thiết lập: chỉ chọn được phương pháp đạt điều kiện; áp dụng → đang dùng', async () => {
    await useScoreboard()
    renderApp('/thiet-lap/quy-tac-kinh-doanh')
    expect(await screen.findByText('Phương pháp dự báo chính (AI-01)')).toBeInTheDocument()
    expect(
      await screen.findByText(/9 tuần đã chấm; đạt điều kiện: Trung bình 14 ngày × hệ số thứ/),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Phương pháp dự báo' }))
    const tsb = await screen.findByTitle('TSB (hàng bán chậm, gián đoạn) — chưa đạt điều kiện')
    expect(tsb.closest('.ant-select-item')).toHaveClass('ant-select-item-option-disabled')
    await userEvent.click(screen.getByTitle('Trung bình 14 ngày × hệ số thứ'))
    await userEvent.click(screen.getByRole('button', { name: 'Áp dụng phương pháp' }))
    expect(await screen.findByText(/Đang dùng: Trung bình 14 ngày × hệ số thứ · đổi lúc/)).toBeInTheDocument()
  })
})
