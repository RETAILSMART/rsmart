/**
 * VietQR động (P2 — chủ dự án chọn 18/11/2026): chủ cửa hàng khai tài khoản nhận tiền (kiểm tra, chuẩn hóa tên, nhật ký);
 * POS thanh toán chuyển khoản hiện VietQR đúng số tiền + nội dung, lưu nội dung làm mã giao dịch để đối chiếu sao kê.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiSend } from '../../api/client.ts'
import type { CuaHang, CuaHangBody, ItemResponse } from '../../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { serverNow } from '../../nghiep-vu/handlers/http.ts'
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

const coBan = async (): Promise<CuaHangBody> => {
  const c = (await collection('Cua_hang'))[0] as CuaHang
  return {
    tenCuaHang: c.tenCuaHang,
    diaChi: c.diaChi,
    tinhThanh: c.tinhThanh,
    soDienThoai: c.soDienThoai,
    maSoThue: c.maSoThue,
    hoatDong24h: c.hoatDong24h,
    gioMoCua: c.gioMoCua,
    gioDongCua: c.gioDongCua,
  }
}
const luu = (body: CuaHangBody) =>
  apiSend<ItemResponse<CuaHang>>('PUT', '/cua-hang/hien-tai', body).then((r) => r.data)
const TK = { maNganHang: '970436', soTaiKhoan: '0123 456 789', tenChuTaiKhoan: 'Nguyễn Văn Đức' }

describe('VietQR — tài khoản nhận tiền', () => {
  it('lưu: chuẩn hóa số tài khoản + tên; vắng = giữ nguyên; null = bỏ; sai → lỗi theo ô; nhật ký trước/sau; thu ngân không sửa', async () => {
    const c = await luu({ ...(await coBan()), taiKhoanNhanTien: TK })
    expect(c.taiKhoanNhanTien).toEqual({
      maNganHang: '970436',
      soTaiKhoan: '0123456789',
      tenChuTaiKhoan: 'NGUYEN VAN DUC',
    })
    expect((await luu(await coBan())).taiKhoanNhanTien?.soTaiKhoan).toBe('0123456789') // vắng = giữ
    const e = await luu({
      ...(await coBan()),
      taiKhoanNhanTien: { ...TK, maNganHang: '97', soTaiKhoan: 'abc' },
    }).catch((x: unknown) => x as ApiError)
    expect(Object.keys((e as ApiError).fieldErrors).sort()).toEqual([
      'taiKhoanNhanTien.maNganHang',
      'taiKhoanNhanTien.soTaiKhoan',
    ])
    const log = (await collection('Audit_log')).filter((a) => a.hanhDong === 'SUA_CUA_HANG')
    expect(log[0]).toMatchObject({
      truoc: { taiKhoanNhanTien: null },
      sau: { taiKhoanNhanTien: { soTaiKhoan: '0123456789' } },
    })
    expect((await luu({ ...(await coBan()), taiKhoanNhanTien: null })).taiKhoanNhanTien).toBeNull()
    setDemoVaiTro('THU_NGAN')
    expect(((await luu(await coBan()).catch((x: unknown) => x)) as ApiError).status).toBe(403)
  })
})

describe('VietQR — POS thanh toán chuyển khoản', () => {
  it('có tài khoản → VietQR thật + nội dung; hoàn tất → mã giao dịch = nội dung chuyển khoản', async () => {
    await luu({ ...(await coBan()), taiKhoanNhanTien: TK })
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.type(await screen.findByLabelText('Tiền đầu ca'), '0')
    await user.click(screen.getByRole('button', { name: 'Mở ca' }))
    const box = await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await user.type(box, 'SP000001{Enter}')
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('22.000'))
    await user.keyboard('{F9}')
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByText('Chuyển khoản'))
    expect(await within(dialog).findByLabelText('Mã VietQR')).toBeInTheDocument()
    expect(within(dialog).getByText(/Vietcombank · 0123456789/)).toBeInTheDocument()
    const noiDung = within(dialog).getByText(/^RSM [0-9A-F]{8}$/i).textContent as string
    expect(within(dialog).queryByText(/QR minh họa/)).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Hoàn tất thanh toán/ }))
    await waitFor(async () => expect(await collection('Hoa_don')).toHaveLength(1))
    const hd = (await collection('Hoa_don'))[0]
    expect(hd?.thanhToan).toEqual([
      expect.objectContaining({ phuongThuc: 'CHUYEN_KHOAN', soTien: 22_000, maGiaoDich: noiDung }),
    ])
  })
})

describe('VietQR — POS khi máy chủ bật SePay (tự xác nhận tiền về)', () => {
  const batSePay = (tienVe: () => Record<string, unknown>, hoi: string[]) =>
    server.use(
      http.get('*/api/v1/sepay/trang-thai', () =>
        HttpResponse.json({
          data: {
            bat: true,
            hoiDinhKy: true,
            webhook: true,
            soTaiKhoan: '0123456789',
            lanDongBoCuoi: null,
            lanWebhookCuoi: null,
            giaoDichMoiNhat: null,
            loiCuoi: null,
            soGiaoDich: 0,
          },
        }),
      ),
      http.get('*/api/v1/sepay/tien-ve', ({ request }) => {
        hoi.push(new URL(request.url).search)
        return HttpResponse.json({
          data: { soTienDaNhan: 0, thoiDiem: null, nganHang: null, kiemLuc: serverNow(), ...tienVe() },
        })
      }),
    )

  const moThanhToanChuyenKhoan = async () => {
    await luu({ ...(await coBan()), taiKhoanNhanTien: TK })
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.type(await screen.findByLabelText('Tiền đầu ca'), '0')
    await user.click(screen.getByRole('button', { name: 'Mở ca' }))
    await user.type(
      await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' }),
      'SP000001{Enter}',
    )
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('22.000'))
    await user.keyboard('{F9}')
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByText('Chuyển khoản'))
    return { user, dialog }
  }

  it('tiền về đủ → báo xanh, con trỏ ở nút Hoàn tất, Enter = lưu hóa đơn; hỏi đúng mã RSM + số tiền', async () => {
    const hoi: string[] = []
    batSePay(
      () => ({ trangThai: 'DU', soTienDaNhan: 22_000, thoiDiem: serverNow(), nganHang: 'Vietcombank' }),
      hoi,
    )
    const { user, dialog } = await moThanhToanChuyenKhoan()
    expect(await within(dialog).findByText(/Đã nhận đủ 22\.000/)).toBeInTheDocument()
    const ma = (within(dialog).getByText(/^RSM [0-9A-F]{8}$/i).textContent as string).slice(4)
    expect(hoi.at(-1)).toBe(`?ma=${ma}&soTien=22000`)
    const nut = within(dialog).getByRole('button', { name: /Hoàn tất thanh toán/ })
    await waitFor(() => expect(nut).toHaveFocus())
    await user.keyboard('{Enter}')
    await waitFor(async () => expect(await collection('Hoa_don')).toHaveLength(1))
  })

  it('chưa thấy tiền → "Đang chờ"; bấm Hoàn tất phải xác nhận thêm "Đã thấy tiền"', async () => {
    batSePay(() => ({ trangThai: 'CHUA_THAY' }), [])
    const { user, dialog } = await moThanhToanChuyenKhoan()
    expect(await within(dialog).findByText('Đang chờ tiền về…')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Hoàn tất thanh toán/ }))
    expect((await screen.findAllByText('SePay chưa thấy đủ tiền về')).length).toBeGreaterThan(0)
    expect(await collection('Hoa_don')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Đã thấy tiền — hoàn tất' }))
    await waitFor(async () => expect(await collection('Hoa_don')).toHaveLength(1))
  })

  it('thiếu tiền → báo còn thiếu bao nhiêu', async () => {
    batSePay(() => ({ trangThai: 'THIEU', soTienDaNhan: 20_000, thoiDiem: serverNow() }), [])
    const { dialog } = await moThanhToanChuyenKhoan()
    expect(await within(dialog).findByText(/còn THIẾU 2\.000/)).toBeInTheDocument()
  })
})
