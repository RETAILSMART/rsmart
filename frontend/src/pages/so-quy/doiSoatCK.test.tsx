/** Đối soát chuyển khoản trên giao diện (DMC-28): tải CSV sao kê → dòng có mã RSM tự khớp → ghi → tab Tình trạng "Đã khớp". */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { apiSend } from '../../api/client.ts'
import { businessDate } from '../../domain/date.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection, transaction } from '../../nghiep-vu/db.ts'
import { serverNow, serverToday } from '../../nghiep-vu/handlers/http.ts'
import { server } from '../../nghiep-vu/server.ts'
import { HE_THONG } from '../../nghiep-vu/services/core.ts'
import { doiSoatTuDong, phamViDoiSoat } from '../../nghiep-vu/services/doiSoatChuyenKhoan.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => resetDemoSession())

const banChuyenKhoan = (key: string, ma: string) =>
  apiSend('POST', '/hoa-don', {
    idempotencyKey: key,
    chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null }],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien: 22_000, maGiaoDich: `RSM ${ma}` }],
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
  })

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

  it('SePay: đối soát tự động chỉ ghi dòng khớp chắc chắn (hệ thống, nguon SEPAY — đúng schema); chạy lại không trùng', async () => {
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await banChuyenKhoan('2b3c4d5e-0000-4000-8000-000000000010', '2B3C4D5E')
    const today = serverToday()
    const dong = [
      {
        hang: 1,
        ngay: today,
        thoiDiem: serverNow(),
        soTien: 22_000,
        noiDung: 'RSM 2B3C4D5E',
        maThamChieu: 'FT9',
      },
      { hang: 2, ngay: today, thoiDiem: serverNow(), soTien: 50_000, noiDung: 'tra no', maThamChieu: 'FT8' },
    ]
    const now = serverNow()
    const ctx = { maCuaHang: 'CH001', maNguoiDung: HE_THONG, can: () => true, now, today: businessDate(now) }
    const chay = () => transaction(phamViDoiSoat(today, today, []), (tx) => doiSoatTuDong(tx, ctx, dong))
    const r = await chay()
    expect(r.soKhop).toBe(1)
    expect(r.khoaXong).toHaveLength(1)
    expect((await chay()).soKhop).toBe(0)
    const docs = await collection('Doi_soat_chuyen_khoan')
    expect(docs).toEqual([
      expect.objectContaining({ ketQua: 'KHOP', nguon: 'SEPAY', nguoiTao: null, maThamChieuNganHang: 'FT9' }),
    ])
    const log = (await collection('Audit_log')).filter((a) => a.hanhDong === 'DOI_SOAT_CHUYEN_KHOAN')
    expect(log.map((a) => a.maNguoiDung)).toEqual([null])
  })

  it('SePay bật: nút "Lấy từ SePay" đưa tiền vào luồng xem trước; ghi với nguồn SePay', async () => {
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await banChuyenKhoan('3c4d5e6f-0000-4000-8000-000000000011', '3C4D5E6F')
    const guiGhi: unknown[] = []
    server.use(
      http.get('*/api/v1/sepay/trang-thai', () =>
        HttpResponse.json({
          data: {
            bat: true,
            hoiDinhKy: true,
            webhook: false,
            soTaiKhoan: '0123456789',
            lanDongBoCuoi: serverNow(),
            lanWebhookCuoi: null,
            giaoDichMoiNhat: null,
            loiCuoi: null,
            soGiaoDich: 1,
          },
        }),
      ),
      http.get('*/api/v1/sepay/giao-dich', () =>
        HttpResponse.json({
          data: [
            {
              hang: 1,
              ngay: serverToday(),
              thoiDiem: serverNow(),
              soTien: 22_000,
              noiDung: 'RSM 3C4D5E6F',
              maThamChieu: 'FT77',
            },
          ],
        }),
      ),
      http.post('*/api/v1/doi-soat-chuyen-khoan', async ({ request }) => {
        guiGhi.push(await request.clone().json())
        return undefined
      }),
    )
    const user = userEvent.setup()
    renderApp('/so-quy/doi-soat-chuyen-khoan')
    expect(await screen.findByText(/SePay đang bật/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Lấy từ SePay/ }))
    expect(await screen.findByText('Khớp (mã RSM)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ghi đối soát' }))
    expect(await screen.findByText(/Đã đối soát: 1 khớp/)).toBeInTheDocument()
    expect(guiGhi[0]).toMatchObject({ tenFile: 'SePay', nguon: 'SEPAY' })
    await waitFor(async () =>
      expect(await collection('Doi_soat_chuyen_khoan')).toEqual([
        expect.objectContaining({ nguon: 'SEPAY' }),
      ]),
    )
    expect(await screen.findByText('Đã khớp · SePay')).toBeInTheDocument()
  })
})
