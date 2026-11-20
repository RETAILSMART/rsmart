/** Phase 6 · S9 — màn Lịch mùa vụ: sự kiện sắp tới + nhóm hàng tăng / giảm; bảng hệ số sửa được, nhắc chạy lại AI. */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { useS9Seasonality } from '../../test/aiS9Sources.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

describe('Lịch mùa vụ (S9)', () => {
  it('sự kiện sắp tới với nhóm hàng tăng; sửa hệ số mùa mưa → lưu, nhắc chạy lại AI', async () => {
    await useS9Seasonality()
    renderApp('/ai/lich-mua-vu')
    const row = (await screen.findByText('Nhà giáo Việt Nam 20/11')).closest('tr') as HTMLElement
    expect(within(row).getByText('Kẹo & Socola +20%')).toBeInTheDocument()
    expect(screen.getByText(/chưa kiểm chứng trên hóa đơn RSMart/)).toBeInTheDocument()

    await userEvent.click(screen.getByText('Bảng hệ số'))
    const mua = (await screen.findByText('Mùa mưa')).closest('tr') as HTMLElement
    expect(within(mua).getByText('Tháng 9–12')).toBeInTheDocument()
    await userEvent.click(within(mua).getByRole('button', { name: 'Sửa' }))
    const pct = await screen.findByRole('spinbutton', { name: 'Phần trăm dòng 1' })
    await userEvent.clear(pct)
    await userEvent.type(pct, '25')
    await userEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText('Đã lưu — áp dụng từ lượt chạy AI sau')).toBeInTheDocument()
    expect(await screen.findByText(/Bảng hệ số đã sửa sau lượt chạy AI gần nhất/)).toBeInTheDocument()
    const cfg = (await collection('Cau_hinh'))[0]!
    expect(cfg.ai.muaVu?.[0]?.heSo?.[0]).toEqual({ maDanhMuc: 'DM_DO_UONG', phanTram: 25 })
  })

  it('nhân viên không có quyền duyệt AI: xem được, không sửa được', async () => {
    await useS9Seasonality()
    setDemoVaiTro('THU_KHO')
    renderApp('/ai/lich-mua-vu')
    await screen.findByText('Lễ tết & sự kiện sắp tới')
    await userEvent.click(screen.getByText('Bảng hệ số'))
    const mua = (await screen.findByText('Mùa mưa')).closest('tr') as HTMLElement
    expect(within(mua).queryByRole('button', { name: 'Sửa' })).not.toBeInTheDocument()
    expect(within(mua).getByRole('switch')).toBeDisabled()
  })
})
