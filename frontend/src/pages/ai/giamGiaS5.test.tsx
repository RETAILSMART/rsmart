/**
 * Phase 6 · S5 — màn Đề xuất giảm giá hiện loại (cận hạn / giờ vàng / tồn chậm), bán / hủy dự kiến, độ co giãn và hiệu
 * quả; màn Hiệu quả KM hiện lãi ròng tăng thêm kèm khoảng tin cậy.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { useS5Envelopes } from '../../test/aiS5Envelopes.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

describe('AI-03 / AI-05 sau S5', () => {
  it('Đề xuất giảm giá: giờ vàng, tồn chậm, bán / hủy dự kiến, độ co giãn', async () => {
    await useS5Envelopes()
    renderApp('/ai/de-xuat-giam-gia')
    const gh = (await screen.findByText('giờ vàng 20:00–23:59')).closest('tr') as HTMLElement
    expect(within(gh).getByText('Giờ vàng')).toBeInTheDocument()
    expect(within(gh).getByText('bán 3 → 8')).toBeInTheDocument()
    expect(within(gh).getByText('hủy 9 → 4')).toBeInTheDocument()
    const slow = screen.getByText('cả mặt hàng').closest('tr') as HTMLElement
    expect(within(slow).getByText('Tồn chậm')).toBeInTheDocument()
    expect(within(slow).getByText('đủ bán 150 ngày')).toBeInTheDocument()
    expect(within(slow).getByText('đủ bán còn 58 ngày')).toBeInTheDocument()
    expect(within(slow).getByText(/giải phóng vốn/)).toBeInTheDocument()
    expect(screen.getAllByText(/số tham khảo theo nhóm hàng/).length).toBeGreaterThan(0)
  })

  it('Hiệu quả KM: lãi ròng tăng thêm và khoảng tin cậy', async () => {
    await useS5Envelopes()
    renderApp('/ai/hieu-qua-khuyen-mai')
    expect((await screen.findAllByText('Lãi ròng tăng thêm')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText(/-50\.000.*450\.000/)).length).toBeGreaterThan(0)
  })
})
