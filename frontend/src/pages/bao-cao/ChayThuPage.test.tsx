/** Màn Theo dõi chạy thử (DMC-25): thẻ chỉ tiêu + bảng tuần từ hóa đơn có đo thời gian; chủ cửa hàng sửa mục tiêu. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiSend } from '../../api/client.ts'
import type { CaLamViec, ItemResponse } from '../../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Theo dõi chạy thử', () => {
  it('chỉ tiêu thời gian bán từ hóa đơn đo được; chủ cửa hàng sửa mục tiêu → chỉ tiêu tính lại', async () => {
    await apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await apiSend('POST', '/hoa-don', {
      idempotencyKey: 'chay-thu-ui-1',
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000, maGiaoDich: null }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      maKhachHang: null,
      thoiGianBanGiay: 8,
    })
    renderApp('/bao-cao/chay-thu')
    const the = await screen.findByTestId('chi-tieu-THOI_GIAN_BAN')
    expect(the).toHaveTextContent('40 giây')
    expect(the).toHaveTextContent('Chưa đạt')
    expect(the).toHaveTextContent('Mục tiêu: ≤ 30 giây')
    expect(screen.getByText('Theo tuần (thứ Hai – Chủ nhật)')).toBeInTheDocument()
    expect(screen.getByTestId('chuan-bi-gia')).toHaveTextContent(/^Giá bán đã xác minh0 \//)
    expect(screen.getByRole('button', { name: /Danh sách còn thiếu/ })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Sửa mục tiêu/ }))
    const dialog = await screen.findByRole('dialog')
    const o = within(dialog).getByLabelText('Thời gian bán 5 món tối đa')
    await userEvent.clear(o)
    await userEvent.type(o, '45')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(screen.getByTestId('chi-tieu-THOI_GIAN_BAN')).toHaveTextContent('Đạt'))
    expect(screen.getByTestId('chi-tieu-THOI_GIAN_BAN')).toHaveTextContent('Mục tiêu: ≤ 45 giây')
    expect((await collection('Cau_hinh'))[0]?.chayThu?.giayBan5Mon).toBe(45)
  })

  it('quản lý xem được nhưng không có nút sửa mục tiêu (cần quyền sửa cấu hình)', async () => {
    setDemoVaiTro('QUAN_LY')
    renderApp('/bao-cao/chay-thu')
    expect(await screen.findByTestId('chi-tieu-SO_NGAY_BAN_THAT')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sửa mục tiêu/ })).not.toBeInTheDocument()
  })
})
