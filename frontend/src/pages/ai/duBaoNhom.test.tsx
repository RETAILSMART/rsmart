/** Dự báo nhu cầu theo nhóm hàng (20/11/2026 — chủ dự án: dễ nắm bắt hơn từng mặt hàng). */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet } from '../../api/client.ts'
import type { AiDuBao, ItemResponse } from '../../api/types.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => resetDemoSession())

describe('Dự báo theo nhóm hàng', () => {
  it('API: nhóm cấp 1, xếp theo doanh thu dự kiến; tối đa 10 mặt hàng / nhóm; "có thể thiếu" khớp tồn', async () => {
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao')).data
    expect(d.nhom.length).toBeGreaterThan(5)
    const dt = d.nhom.map((g) => g.doanhThu7Ngay)
    expect([...dt].sort((a, b) => b - a)).toEqual(dt)
    for (const g of d.nhom) {
      expect(g.matHang.length).toBeLessThanOrEqual(10)
      expect(g.matHang.length).toBeLessThanOrEqual(g.soMatHang)
      for (const m of g.matHang)
        expect(m.coTheThieu).toBe(m.coTheBan !== null && Number(m.coTheBan) < m.duBao7Ngay)
    }
  })

  it('giao diện: mở một nhóm → mặt hàng; bấm mặt hàng → biểu đồ của mặt hàng đó', async () => {
    const d = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao')).data
    const g = d.nhom[0]!
    const sp = g.matHang[0]!
    renderApp('/ai/du-bao')
    await screen.findByText('7 ngày tới bán được bao nhiêu — theo nhóm hàng')
    await userEvent.click(screen.getByText(g.tenDanhMuc))
    const btn = await screen.findByRole('button', { name: sp.tenSanPham })
    await userEvent.click(btn)
    await waitFor(() =>
      expect(screen.queryByText('7 ngày tới bán được bao nhiêu — theo nhóm hàng')).toBeNull(),
    )
    expect(await screen.findByRole('link', { name: sp.tenSanPham })).toBeInTheDocument()
    const note = screen.getByRole('note', { name: 'Thông tin kết quả AI' })
    expect(within(note).getByRole('button', { name: /Lưu ý/ })).toBeInTheDocument()
  })
})
