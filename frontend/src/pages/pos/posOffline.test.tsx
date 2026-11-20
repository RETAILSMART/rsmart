/**
 * POS khi mất mạng (Phase 5 · B6): thanh toán gặp lỗi mạng → hóa đơn lưu trên máy (mã tạm TAM0001) và in hóa đơn tạm;
 * banner "đang bán offline"; tìm hàng / quét mã trên danh mục đã tải về máy; chọn khách hàng bị khóa; có mạng lại →
 * tự gửi, máy chủ ghi hóa đơn bán offline theo lúc bán.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { server } from '../../nghiep-vu/server.ts'
import { renderApp } from '../../test/render.tsx'
import { resetOfflineQueues } from './offline.ts'
import { posCatalog } from './useOffline.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  resetOfflineQueues()
  posCatalog.reset()
})

const mangHong = () =>
  server.use(
    http.post('*/api/v1/hoa-don', () => HttpResponse.error()),
    http.get('*/api/v1/san-pham', () => HttpResponse.error()),
    http.get('*/api/v1/ca-lam-viec/hien-tai', () => HttpResponse.error()),
  )

async function scan(code: string) {
  const box = screen.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await userEvent.type(box, `${code}{Enter}`)
}

describe('POS bán khi mất mạng', () => {
  it('lưu hóa đơn trên máy, in hóa đơn tạm, tìm hàng trên máy; có mạng lại thì tự gửi', async () => {
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.type(await screen.findByLabelText('Tiền đầu ca'), '500000')
    await user.click(screen.getByRole('button', { name: 'Mở ca' }))
    await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    // Danh mục hàng tải về máy khi còn mạng
    await waitFor(() => expect(posCatalog.getSnapshot().items.length).toBeGreaterThan(600))

    mangHong()
    await scan('SP000001') // tra máy chủ lỗi mạng → tìm trên máy
    expect(await screen.findByText('Mất kết nối máy chủ — đang bán offline')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('22.000'))
    expect(screen.getByRole('button', { name: /Khách hàng: khách lẻ/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Thanh toán (F9)' }))
    expect(await screen.findByText('Đang mất mạng — bán offline')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Hoàn tất thanh toán/ }))
    expect(await screen.findByText('Đã lưu hóa đơn offline TAM0001')).toBeInTheDocument()
    const receipt = screen.getByLabelText('Hóa đơn TAM0001')
    expect(within(receipt).getByText(/Bán khi mất mạng — mã tạm/)).toBeInTheDocument()
    expect(within(receipt).getByText('Bánh La Gustosa nhân kem hương dừa')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Đóng \(Esc\)/ }))
    expect(screen.getByText(/1 hóa đơn chờ gửi/)).toBeInTheDocument()
    expect(await collection('Hoa_don')).toHaveLength(0)

    // Có mạng lại → tự gửi (sự kiện "online" của trình duyệt)
    server.resetHandlers()
    act(() => void window.dispatchEvent(new Event('online')))
    await screen.findByText('Đã ghi 1 hóa đơn bán offline vào hệ thống')
    await waitFor(() => expect(screen.queryByText(/hóa đơn chờ gửi/)).not.toBeInTheDocument())
    const [hd] = await collection('Hoa_don')
    expect(hd).toMatchObject({ maHoaDon: 'HD000001', banOffline: true, tongThanhToan: 22_000 })
  })
})
