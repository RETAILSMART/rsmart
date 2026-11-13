import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { NAV, NAV_LEAVES, findNavLeaf } from './navigation.ts'
import { AppProviders } from './providers.tsx'
import { createQueryClient } from './queryClient.ts'
import { appRoutes } from './routes.tsx'

function renderAt(path: string) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] })
  render(
    <AppProviders queryClient={createQueryClient({ retry: false })}>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return router
}

describe('điều hướng', () => {
  it('mọi đường dẫn trong menu là duy nhất và tìm lại được', () => {
    const paths = NAV_LEAVES.map((l) => l.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(findNavLeaf('/hang-hoa/SP000001')?.path).toBe('/hang-hoa')
    expect(findNavLeaf('/hang-hoa/kiem-kho')?.path).toBe('/hang-hoa/kiem-kho')
    expect(findNavLeaf('/khong-co')).toBeUndefined()
  })
})

describe('khung ứng dụng', () => {
  it('"/" chuyển tới Tổng quan; header có menu, cửa hàng (từ API) và nút Bán hàng mở tab mới', async () => {
    const router = renderAt('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/tong-quan'))
    const nav = screen.getByRole('navigation', { name: 'Menu chính' })
    for (const item of NAV) expect(within(nav).getAllByText(item.label).length).toBeGreaterThan(0)
    const cta = within(nav).getByRole('link', { name: /Bán hàng/ })
    expect(cta).toHaveAttribute('href', '/ban-hang')
    expect(cta).toHaveAttribute('target', '_blank')
    expect(await screen.findByText('120 Tôn Đức Thắng, Đà Nẵng')).toBeInTheDocument()
    expect(screen.getByText('Mở cửa 24/7')).toBeInTheDocument()
    expect(screen.getByText(/sẽ được xây ở Phase 2 · Sprint UI-4/)).toBeInTheDocument()
  })

  it('đường dẫn lạ → trang 404', async () => {
    renderAt('/khong-ton-tai')
    expect(await screen.findByText('Không tìm thấy trang')).toBeInTheDocument()
  })

  it('màn hình POS dùng bố cục riêng', async () => {
    renderAt('/ban-hang')
    expect(await screen.findByRole('button', { name: /Về trang quản lý/ })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Menu chính' })).not.toBeInTheDocument()
  })
})

describe('trang Giao diện & màu sắc', () => {
  it('hiển thị 20 sản phẩm thật, phân trang 696, tìm kiếm không dấu', async () => {
    renderAt('/thiet-lap/giao-dien')
    expect(await screen.findByText('SP000001')).toBeInTheDocument()
    // Ant Design tách tiêu đề/thân bảng thành 2 <table> khi cuộn ngang → làm việc trên các dòng dữ liệu
    const rows = () => [...document.querySelectorAll<HTMLElement>('tr[data-row-key]')]
    const row = (sku: string) => document.querySelector<HTMLElement>(`tr[data-row-key="${sku}"]`)
    await waitFor(() => expect(rows()).toHaveLength(20))
    expect(screen.getByText('696 sản phẩm')).toBeInTheDocument()
    // Nhãn HSD theo từng trường hợp (chờ cấu hình tải xong)
    await waitFor(() => expect(within(row('SP000001')!).getByText('Còn hạn')).toBeInTheDocument()) // có lô còn hạn
    expect(within(row('SP000007')!).getByText('Không theo dõi HSD')).toBeInTheDocument() // bộ dao: không theo dõi HSD
    expect(within(row('SP000003')!).getByText('Hết hạn')).toBeInTheDocument() // lô đã hết hạn, chờ xuất hủy

    await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm hàng hóa' }), 'bia lon{Enter}')
    await waitFor(() => expect(screen.getByText('6 sản phẩm')).toBeInTheDocument())
    expect(screen.getByText('Bia Tiger lon 330ml')).toBeInTheDocument()
    expect(rows()).toHaveLength(6)
    for (const r of rows()) {
      expect(within(r).getByText('Từ 18 tuổi')).toBeInTheDocument()
      // Bia có theo dõi HSD nhưng là hàng mới chưa nhập lô → "Chưa có lô", KHÔNG phải "Không theo dõi HSD"
      expect(within(r).getByText('Chưa có lô')).toBeInTheDocument()
      expect(within(r).queryByText('Không theo dõi HSD')).not.toBeInTheDocument()
      expect(within(r).getByText('Hết hàng')).toBeInTheDocument()
    }
  })
})
