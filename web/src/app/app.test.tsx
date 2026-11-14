import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { renderApp, tableRow, tableRows } from '../test/render.tsx'
import { NAV, NAV_LEAVES, findNavLeaf, firstAllowedPath, visibleNav } from './navigation.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('điều hướng', () => {
  it('mọi đường dẫn trong menu là duy nhất và tìm lại được', () => {
    const paths = NAV_LEAVES.map((l) => l.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(findNavLeaf('/hang-hoa/SP000001')?.path).toBe('/hang-hoa')
    expect(findNavLeaf('/hang-hoa/kiem-kho')?.path).toBe('/hang-hoa/kiem-kho')
    expect(findNavLeaf('/khong-co')).toBeUndefined()
  })

  it('menu theo quyền: bỏ mục & nhóm không có quyền; trang đầu tiên được mở', () => {
    const thuNgan = new Set([
      'HANG_HOA_XEM',
      'BAN_HANG',
      'GIAM_GIA_DONG',
      'TRA_HANG',
      'KHACH_HANG_QUAN_LY',
      'KET_CA',
    ])
    const nav = visibleNav((q) => thuNgan.has(q))
    expect(nav.map((i) => i.label)).toEqual(['Hàng hóa', 'Giao dịch', 'Đối tác', 'Thiết lập'])
    expect(firstAllowedPath((q) => thuNgan.has(q))).toBe('/hang-hoa')
    expect(firstAllowedPath(() => true)).toBe('/tong-quan')
    expect(visibleNav(() => true)).toHaveLength(NAV.length)
  })
})

describe('khung ứng dụng', () => {
  it('"/" chuyển tới Tổng quan; header có menu, cửa hàng (từ API), ô tìm nhanh và nút Bán hàng mở tab mới', async () => {
    const { router } = renderApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/tong-quan'))
    expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 3 })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Menu chính' })
    for (const item of NAV) expect(within(nav).getAllByText(item.label).length).toBeGreaterThan(0)
    const cta = within(nav).getByRole('link', { name: /Bán hàng/ })
    expect(cta).toHaveAttribute('href', '/ban-hang')
    expect(cta).toHaveAttribute('target', '_blank')
    expect(await screen.findByText('120 Tôn Đức Thắng, Đà Nẵng')).toBeInTheDocument()
    expect(screen.getByText('Mở cửa 24/7')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Tìm nhanh hàng hóa' })).toBeInTheDocument()
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
  })

  it('đường dẫn lạ → trang 404', async () => {
    renderApp('/khong-ton-tai')
    expect(await screen.findByText('Không tìm thấy trang')).toBeInTheDocument()
  })

  it('màn hình POS dùng bố cục riêng', async () => {
    renderApp('/ban-hang')
    expect(await screen.findByRole('button', { name: /Về trang quản lý/ })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Menu chính' })).not.toBeInTheDocument()
  })
})

describe('phân quyền theo vai trò', () => {
  it('Thu ngân: "/" → Hàng hóa; menu không có Tổng quan/Báo cáo/AI/Sổ quỹ; mở thẳng Tổng quan → 403', async () => {
    setDemoVaiTro('THU_NGAN')
    const { router } = renderApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/hang-hoa'))
    const nav = screen.getByRole('navigation', { name: 'Menu chính' })
    await waitFor(() => expect(within(nav).getByText('Hàng hóa')).toBeInTheDocument())
    for (const hidden of ['Tổng quan', 'Báo cáo', 'AI', 'Sổ quỹ', 'Khuyến mại']) {
      expect(within(nav).queryByText(hidden)).not.toBeInTheDocument()
    }
    expect(within(nav).getByRole('link', { name: /Bán hàng/ })).toBeInTheDocument()
    await router.navigate('/tong-quan')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
    expect(screen.getByText(/Vai trò Thu ngân không được mở màn hình này/)).toBeInTheDocument()
  })

  it('Thủ kho: không có nút Bán hàng (không có quyền BAN_HANG), trang POS → 403', async () => {
    setDemoVaiTro('THU_KHO')
    const { router } = renderApp('/hang-hoa')
    expect(await screen.findByText('Thủ kho · Thủ kho')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Menu chính' })
    expect(within(nav).queryByRole('link', { name: /Bán hàng/ })).not.toBeInTheDocument()
    await router.navigate('/ban-hang')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
  })
})

describe('trang Giao diện & màu sắc', () => {
  it('hiển thị 20 sản phẩm thật, phân trang 696, tìm kiếm không dấu', async () => {
    renderApp('/thiet-lap/giao-dien')
    expect(await screen.findByText('SP000001')).toBeInTheDocument()
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getByText('696 sản phẩm')).toBeInTheDocument()
    // Nhãn HSD theo từng trường hợp (chờ cấu hình tải xong)
    await waitFor(() => expect(within(tableRow('SP000001')!).getByText('Còn hạn')).toBeInTheDocument()) // có lô còn hạn
    expect(within(tableRow('SP000007')!).getByText('Không theo dõi HSD')).toBeInTheDocument() // bộ dao: không theo dõi HSD
    expect(within(tableRow('SP000003')!).getByText('Hết hạn')).toBeInTheDocument() // chỉ còn lô hết hạn, chờ xuất hủy

    await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm hàng hóa' }), 'bia lon{Enter}')
    await waitFor(() => expect(screen.getByText('6 sản phẩm')).toBeInTheDocument())
    expect(screen.getByText('Bia Tiger lon 330ml')).toBeInTheDocument()
    expect(tableRows()).toHaveLength(6)
    for (const r of tableRows()) {
      expect(within(r).getByText('Từ 18 tuổi')).toBeInTheDocument()
      // Bia có theo dõi HSD nhưng là hàng mới chưa nhập lô → "Chưa có lô", KHÔNG phải "Không theo dõi HSD"
      expect(within(r).getByText('Chưa có lô')).toBeInTheDocument()
      expect(within(r).queryByText('Không theo dõi HSD')).not.toBeInTheDocument()
      expect(within(r).getByText('Hết hàng')).toBeInTheDocument()
    }
  })
})
