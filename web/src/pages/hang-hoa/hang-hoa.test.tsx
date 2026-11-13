import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { columnHeaders, renderApp, tableRow, tableRows } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

const summary = () => screen.getByRole('status', { name: 'Tổng hợp' })

describe('Danh sách hàng hóa', () => {
  it('hiển thị đủ 696 hàng hóa, nhãn dữ liệu mô phỏng, tổng hợp giá trị tồn', async () => {
    renderApp('/hang-hoa')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(within(summary()).getByText('696 hàng hóa')).toBeInTheDocument()
    expect(within(summary()).getByText(/Tồn theo giá vốn/)).toBeInTheDocument()
    expect(screen.getByText(/Dữ liệu demo — tồn kho, lô và giá vốn là số mô phỏng/)).toBeInTheDocument()
    expect(screen.getByText('1–20 / 696 hàng hóa')).toBeInTheDocument()
    // Nút chưa làm: có mặt nhưng bị khóa (Phase 2)
    expect(screen.getByRole('button', { name: /Thêm mới/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Import/ })).toBeDisabled()
  })

  it('lọc theo nhóm hàng từ URL: Bia → 6 dòng, đều giới hạn 18 tuổi', async () => {
    renderApp('/hang-hoa?maDanhMuc=DM_BIA')
    await waitFor(() => expect(within(summary()).getByText('6 hàng hóa')).toBeInTheDocument())
    expect(tableRows()).toHaveLength(6)
    for (const r of tableRows()) expect(within(r).getByText('Từ 18 tuổi')).toBeInTheDocument()
    // Cây nhóm hàng tự mở nhóm cha (Đồ uống) để thấy nhóm đang chọn
    const filters = screen.getByRole('group', { name: 'Nhóm hàng' })
    expect(await within(filters).findByText('Bia')).toBeInTheDocument()
    expect(within(summary()).getByText('Kết quả lọc:', { exact: false })).toBeInTheDocument()
  })

  it('tìm kiếm cập nhật URL và về trang 1', async () => {
    const { router } = renderApp('/hang-hoa?page=3')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm hàng hóa' }), 'tiger{Enter}')
    await waitFor(() => expect(router.state.location.search).toBe('?q=tiger'))
    await waitFor(() => expect(tableRows().length).toBeGreaterThan(0))
    for (const r of tableRows()) expect(r.textContent?.toLowerCase()).toContain('tiger')
  })

  it('đổi vai trò sang Thu ngân → cột giá vốn và tổng giá vốn biến mất; về Chủ cửa hàng → hiện lại', async () => {
    renderApp('/hang-hoa')
    await waitFor(() => expect(columnHeaders()).toContain('Giá vốn'))
    await userEvent.click(screen.getByRole('button', { name: 'Tài khoản' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Thu ngân/ }))
    expect(await screen.findByText('Thu ngân 1 · Thu ngân')).toBeInTheDocument()
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(columnHeaders()).not.toContain('Giá vốn')
    expect(within(summary()).queryByText(/Tồn theo giá vốn/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Tài khoản' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Chủ cửa hàng/ }))
    await waitFor(() => expect(columnHeaders()).toContain('Giá vốn'))
  })

  it('bấm vào dòng → mở chi tiết ngay dưới dòng; tab Tồn kho & lô đánh dấu lô bán trước', async () => {
    renderApp('/hang-hoa')
    await waitFor(() => expect(tableRow('SP000001')).not.toBeNull())
    await userEvent.click(within(tableRow('SP000001')!).getByText('SP000001'))
    const tab = await screen.findByRole('tab', { name: /Tồn kho & lô/ })
    expect(screen.getByRole('link', { name: /Mở trang chi tiết/ })).toHaveAttribute(
      'href',
      '/hang-hoa/SP000001',
    )
    await userEvent.click(tab)
    expect(await screen.findByText('Bán trước')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Thẻ kho' }))
    expect((await screen.findAllByText('Tồn đầu kỳ')).length).toBeGreaterThan(0)
  })

  it('xuất file CSV theo bộ lọc hiện tại (BOM, đủ dòng, có cột giá vốn với chủ cửa hàng)', async () => {
    const blobs: Blob[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob)
      return 'blob:test'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderApp('/hang-hoa?maDanhMuc=DM_BIA')
    await waitFor(() => expect(tableRows()).toHaveLength(6))
    await userEvent.click(screen.getByRole('button', { name: /Xuất file/ }))
    await waitFor(() => expect(blobs).toHaveLength(1))
    const text = await blobs[0]!.text()
    const lines = text
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n')
    expect(lines[0]).toContain('Giá vốn bình quân (VND)')
    expect(lines).toHaveLength(7)
    expect(lines.slice(1).every((l) => l.includes('Bia'))).toBe(true)
  })

  it('giả lập lỗi máy chủ → báo lỗi có mã lỗi và nút thử lại; tắt → tải lại bình thường', async () => {
    renderApp('/hang-hoa')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    await userEvent.click(screen.getByRole('button', { name: 'Tài khoản' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Giả lập lỗi máy chủ/ }))
    const alert = (await screen.findByText('Không tải được danh sách hàng hóa')).closest<HTMLElement>(
      '[role="alert"]',
    )!
    expect(within(alert).getByText(/LOI_MAY_CHU_GIA_LAP/)).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Thử lại' })).toBeInTheDocument()
    expect(screen.getByText(/Đang giả lập lỗi máy chủ/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tắt giả lập' }))
    await waitFor(() => expect(tableRows()).toHaveLength(20))
  })
})

describe('Chi tiết hàng hóa & tìm nhanh', () => {
  it('trang /hang-hoa/:maSKU; mã không tồn tại → báo không tìm thấy', async () => {
    const { router } = renderApp('/hang-hoa/SP000580')
    expect(await screen.findByRole('heading', { name: /Coca/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Đơn vị & mã vạch' }))
    expect(await screen.findByText('2010005800244')).toBeInTheDocument()
    await router.navigate('/hang-hoa/SP999999')
    expect(await screen.findByText('Không tìm thấy hàng hóa')).toBeInTheDocument()
  })

  it('ô tìm nhanh trên header: phím "/" để focus, chọn gợi ý → trang chi tiết', async () => {
    const { router } = renderApp('/tong-quan')
    const input = await screen.findByRole('combobox', { name: 'Tìm nhanh hàng hóa' })
    await userEvent.keyboard('/')
    expect(input).toHaveFocus()
    await userEvent.type(input, 'bia tiger')
    const option = await screen.findByText('Bia Tiger lon 330ml', {}, { timeout: 3000 })
    await userEvent.click(option)
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/hang-hoa\/SP\d{6}$/))
    expect(await screen.findByRole('heading', { name: 'Bia Tiger lon 330ml' })).toBeInTheDocument()
  })
})
