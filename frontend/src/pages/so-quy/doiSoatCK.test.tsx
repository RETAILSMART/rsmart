/** Đối soát chuyển khoản trên giao diện (DMC-28): tải CSV sao kê → dòng có mã RSM tự khớp → ghi → tab Tình trạng "Đã khớp". */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiSend } from '../../api/client.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { serverToday } from '../../nghiep-vu/handlers/http.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => resetDemoSession())

describe('Sổ quỹ › Đối soát chuyển khoản', () => {
  it('tải CSV sao kê → khớp mã RSM → ghi → tình trạng đã khớp', async () => {
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await apiSend('POST', '/hoa-don', {
      idempotencyKey: '1a2b3c4d-0000-4000-8000-000000000009',
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien: 22_000, maGiaoDich: 'RSM 1A2B3C4D' }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      maKhachHang: null,
    })
    const [y, m, d] = serverToday().split('-')
    const csv = `SAO KE TAI KHOAN,,,\nNgày giao dịch,Số tham chiếu,Ghi có,Nội dung\n${d}/${m}/${y} 10:05,FT01,"22,000",NGUYEN VAN A RSM 1A2B3C4D\n`
    const user = userEvent.setup()
    renderApp('/so-quy/doi-soat-chuyen-khoan')
    await user.upload(
      await screen.findByLabelText('File sao kê'),
      new File([csv], 'saoke.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByText('Khớp (mã RSM)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ghi đối soát' }))
    expect(await screen.findByText(/Đã đối soát: 1 khớp/)).toBeInTheDocument()
    await waitFor(async () => expect(await collection('Doi_soat_chuyen_khoan')).toHaveLength(1))
    expect(await screen.findByText('Đã khớp')).toBeInTheDocument()
  })
})
