/**
 * Đặt hàng giữ hàng trên giao diện (DMC-26): tạo đơn ở Giao dịch › Đặt hàng (chọn khách, thêm hàng, giữ hàng) → xem chi
 * tiết → hủy (hoàn cọc); POS › "Lấy đơn đặt" mở đúng hàng + giá đã chốt (khóa sửa), khách trả phần còn lại sau cọc.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../../api/client.ts'
import type { ItemResponse, KhachHangChiTiet, ListResponse } from '../../api/types.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp } from '../../test/render.tsx'

/** Hộp thoại / ngăn kéo đang mở có chứa chữ `text` (antd không đặt tiêu đề làm tên truy cập). */
const dialogWith = (text: string | RegExp) =>
  waitFor(() => {
    const d = screen
      .getAllByRole('dialog')
      .find((x) =>
        typeof text === 'string' ? x.textContent?.includes(text) : text.test(x.textContent ?? ''),
      )
    if (!d) throw new Error(`chưa có hộp thoại "${String(text)}"`)
    return d
  })
import { resetOfflineQueues } from '../pos/offline.ts'
import { posCatalog } from '../pos/useOffline.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  resetOfflineQueues()
  posCatalog.reset()
})

const khachDau = async () =>
  (await apiGet<ListResponse<KhachHangChiTiet>>('/khach-hang', { pageSize: 1, dangHoatDong: true }))
    .data[0] as KhachHangChiTiet

describe('Giao dịch › Đặt hàng', () => {
  it('tạo đơn: chọn khách, thêm hàng, giữ hàng → chi tiết → hủy đơn', async () => {
    const k = await khachDau()
    const user = userEvent.setup()
    const { router } = renderApp('/giao-dich/dat-hang/tao-moi')
    const save = await screen.findByRole('button', { name: /Tạo đơn & giữ hàng/ })
    expect(save).toBeDisabled() // chưa có khách, chưa có hàng

    await user.click(screen.getByRole('button', { name: /Chọn khách/ }))
    const input = await screen.findByLabelText('Tìm khách hàng')
    await user.type(input, k.soDienThoai ?? k.tenKhachHang)
    await waitFor(() => expect(screen.getByText(k.tenKhachHang)).toBeInTheDocument())
    await user.type(input, '{Enter}')
    await waitFor(() => expect(screen.getByRole('button', { name: /Đổi khách/ })).toBeInTheDocument())

    await user.type(screen.getByRole('combobox', { name: 'Chọn hàng hóa' }), 'SP000001')
    const option = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.ant-select-item-option')
      if (!el) throw new Error('chưa có gợi ý')
      return el
    })
    await user.click(option)
    const qty = await screen.findByLabelText(/^Số lượng /)
    await user.clear(qty)
    await user.type(qty, '2')
    expect(await screen.findByText(/Có thể giữ/)).toBeInTheDocument()
    await waitFor(() => expect(save).toBeEnabled())
    await user.click(save)

    expect(await screen.findByText(/Đã tạo đơn DH000001/)).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/giao-dich/dat-hang'))
    const drawer = await dialogWith('Đơn đặt DH000001')
    await waitFor(() => expect(drawer).toHaveTextContent(k.tenKhachHang))
    expect(within(drawer).getByText('Đang giữ hàng')).toBeInTheDocument()
    expect((await collection('Ton_kho')).find((t) => t.maSKU === 'SP000001')?.soLuongDaGiuCho).toBe('2')

    await user.click(within(drawer).getByRole('button', { name: /Hủy đơn/ }))
    const modal = await dialogWith('Lý do hủy')
    await user.type(within(modal).getByLabelText('Lý do hủy'), 'Khách đổi ý')
    await user.click(within(modal).getByRole('button', { name: 'Hủy đơn' }))
    expect(await screen.findByText(/Đã hủy đơn DH000001/)).toBeInTheDocument()
    expect((await collection('Dat_hang'))[0]).toMatchObject({ trangThai: 'DA_HUY', lyDoHuy: 'Khách đổi ý' })
    expect((await collection('Ton_kho')).find((t) => t.maSKU === 'SP000001')?.soLuongDaGiuCho).toBe('0')
  })
})

describe('POS › Lấy đơn đặt', () => {
  it('mở đúng hàng + giá đã chốt (khóa sửa), trừ cọc, thanh toán phần còn lại → đơn hoàn thành', async () => {
    const k = await khachDau()
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await apiSend<ItemResponse<unknown>>('POST', '/dat-hang', {
      idempotencyKey: 'ui-dat-hang-0001',
      maKhachHang: k.maKhachHang,
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '3', giamGiaDong: 0 }],
      tienCoc: 30_000,
      phuongThucCoc: 'TIEN_MAT',
      ngayHenGiao: null,
      ghiChu: null,
    })
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.click(await screen.findByRole('button', { name: /Lấy đơn đặt/ }))
    const dialog = await dialogWith('khách đến lấy hàng')
    await user.click(await within(dialog).findByText('DH000001'))

    expect(await screen.findByRole('tab', { name: 'Đơn DH000001' })).toBeInTheDocument()
    expect(screen.getByText('Lấy hàng đơn đặt DH000001')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: new RegExp(`Khách hàng: ${k.tenKhachHang}`) })).toBeDisabled()
    expect(screen.getByLabelText(/^Số lượng /)).toBeDisabled()
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('36.000'))

    // Quét thêm hàng vào tab đơn đặt → nhắc mở hóa đơn mới
    const box = screen.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await user.type(box, 'SP000002{Enter}')
    expect(await screen.findByText(/hàng đã chốt. Bán thêm thì mở hóa đơn mới/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Thanh toán (F9)' }))
    await user.click(await screen.findByRole('button', { name: /Hoàn tất thanh toán/ }))
    await waitFor(async () => expect((await collection('Dat_hang'))[0]?.trangThai).toBe('HOAN_THANH'))
    const [hd] = await collection('Hoa_don')
    expect(hd).toMatchObject({
      kenhBan: 'DAT_HANG',
      maDatHang: 'DH000001',
      tienCocTru: 30_000,
      tongThanhToan: 66_000,
    })
    expect(hd?.thanhToan.reduce((s, t) => s + t.soTien, 0)).toBe(36_000)
  })
})
