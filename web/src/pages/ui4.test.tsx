/** Test giao diện Sprint UI-4: Tổng quan, báo cáo, AI Center (duyệt → chứng từ nháp), thiết lập (dữ liệu & API giả lập thật). */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../api/client.ts'
import type { CaLamViec, ItemResponse, KhuyenMai } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { collection } from '../mocks/db.ts'
import { renderApp, tableRows } from '../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Tổng quan', () => {
  it('KPI hôm nay từ hóa đơn thật, biểu đồ 30 ngày phân biệt mô phỏng / thật, khối việc AI cần duyệt', async () => {
    await apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await apiSend('POST', '/hoa-don', {
      idempotencyKey: 'ui4-tq-1',
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '2', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 44_000, maGiaoDich: null }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      maKhachHang: null,
    })
    renderApp('/tong-quan')
    expect(await screen.findByTestId('kpi-doanhThu')).toHaveTextContent('44.000 ₫')
    expect(screen.getByTestId('kpi-soDon')).toHaveTextContent('1')
    expect(screen.getByTestId('kpi-laiGop')).toHaveTextContent('14.000 ₫')
    const legend = screen.getByRole('list', { name: 'Chú giải Doanh thu theo ngày' })
    expect(legend).toHaveTextContent('Hóa đơn thật')
    expect(legend).toHaveTextContent('Mô phỏng (chưa có hóa đơn)')
    expect(screen.getByText('Việc AI cần bạn duyệt')).toBeInTheDocument()
    expect(screen.getByText('Gồm số liệu mô phỏng')).toBeInTheDocument()
    // Chế độ bảng của biểu đồ (thay thế cho người không xem được biểu đồ)
    await userEvent.click(screen.getByText('Bảng'))
    // Bảng cuộn dọc: antd tách đầu bảng / thân bảng thành 2 <table>
    const tables = await screen.findAllByRole('table', { name: 'Doanh thu theo ngày' })
    expect(within(tables.at(-1) as HTMLElement).getByText('13/11/2026')).toBeInTheDocument()
  })

  it('thu ngân không có quyền báo cáo → không thấy Tổng quan; chuông thông báo tắt', async () => {
    setDemoVaiTro('THU_NGAN')
    renderApp('/hang-hoa')
    expect(await screen.findByRole('button', { name: 'Thông báo' })).toBeDisabled()
  })
})

describe('AI Center', () => {
  it('duyệt đề xuất nhập hàng AI-04 → tạo đơn đặt hàng nhập NHÁP (DoD)', async () => {
    renderApp('/ai/de-xuat-nhap-hang')
    expect(await screen.findByText(/Dữ liệu mô phỏng — AI được huấn luyện/)).toBeInTheDocument()
    const boxes = await screen.findAllByRole('checkbox', { name: /^Chọn / })
    const first = boxes.find((b) => !(b as HTMLInputElement).disabled)
    expect(first).toBeTruthy()
    await userEvent.click(first as HTMLElement)
    await userEvent.click(screen.getByRole('button', { name: /Duyệt & tạo đơn nháp/ }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: /Duyệt & tạo đơn nháp/ }))
    expect(await screen.findByText('Đã tạo đơn đặt hàng nhập nháp')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'DHN000001' }).length).toBeGreaterThan(0)
    const po =
      await apiGet<ItemResponse<{ trangThai: string; nguonDeXuat: string }>>('/dat-hang-nhap/DHN000001')
    expect(po.data).toMatchObject({ trangThai: 'NHAP', nguonDeXuat: 'AI-04' })
  }, 30_000)

  it('FB-08: lọc theo mức ưu tiên (giữ trên URL) + chọn nhanh mọi dòng "Nhập gấp" của một NCC', async () => {
    renderApp('/ai/de-xuat-nhap-hang?uuTien=URGENT_REORDER')
    const btns = await screen.findAllByRole('button', { name: /^Chọn \d+ dòng nhập gấp$/ })
    expect(screen.queryByText('Sắp cần nhập')).not.toBeInTheDocument()
    expect(screen.getAllByText('Nhập gấp').length).toBeGreaterThan(0)
    const n = Number(/\d+/.exec(btns[0]?.textContent ?? '')?.[0])
    await userEvent.click(btns[0] as HTMLElement)
    expect(await screen.findByRole('button', { name: `Đã chọn ${n} dòng nhập gấp` })).toBeDisabled()
    expect(screen.getByText(new RegExp(`^Đã chọn ${n} · 1 NCC`))).toBeInTheDocument()
  }, 30_000)

  it('duyệt đề xuất giảm giá AI-03 với mức sửa → KM nháp theo lô; vượt trần an toàn thì không duyệt được (DoD)', async () => {
    renderApp('/ai/de-xuat-giam-gia')
    const input = await screen.findByLabelText('Mức giảm lô LH202610_0609')
    expect(input).toHaveValue('10')
    await userEvent.clear(input)
    await userEvent.type(input, '30')
    expect(screen.getByRole('button', { name: /Duyệt/ })).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, '15')
    await userEvent.click(screen.getByRole('button', { name: /Duyệt/ }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: /Duyệt & tạo KM nháp/ }))
    expect((await screen.findAllByRole('link', { name: 'KM_CH001_035' })).length).toBeGreaterThan(0)
    const km = (await apiGet<ItemResponse<KhuyenMai>>('/khuyen-mai/KM_CH001_035')).data
    expect(km).toMatchObject({
      trangThai: 'NHAP',
      maLoHangApDung: ['LH202610_0609'],
      uuDai: { phanTramGiam: '15' },
    })
    expect((await collection('AI_phan_hoi')).map((f) => f.hanhDong)).toEqual(['SUA'])
  })

  it('dự báo AI-01 theo SKU: 7 ngày dự báo + chú giải lịch sử (mô phỏng) / dự báo', async () => {
    renderApp('/ai/du-bao?maSKU=SP000001')
    const legend = await screen.findByRole('list', { name: /^Chú giải Dự báo / })
    expect(legend).toHaveTextContent('Đã bán (mô phỏng)')
    expect(legend).toHaveTextContent('Dự báo AI-01 (kỳ vọng)')
    await waitFor(() => expect(tableRows()).toHaveLength(7))
  })

  it('cảnh báo tồn kho lọc theo mức, mỗi dòng có lối tắt tạo đề xuất nhập', async () => {
    renderApp('/ai/canh-bao-ton-kho?mucDo=OUT_OF_STOCK')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getAllByText('Hết hàng').length).toBeGreaterThan(10)
    expect(screen.getAllByRole('link', { name: 'Tạo đề xuất nhập' }).length).toBe(20)
  })

  it('tab AI trong chi tiết hàng hóa hiện đề xuất giảm giá theo lô', async () => {
    renderApp('/hang-hoa/SP000644')
    await userEvent.click(await screen.findByRole('tab', { name: 'AI' }))
    expect(await screen.findByText('Đề xuất giảm giá lô cận hạn (AI-03)')).toBeInTheDocument()
    expect(screen.getByText('LH202610_0609')).toBeInTheDocument()
  })
})

describe('Báo cáo', () => {
  it('xuất nhập tồn: bảng theo sổ kho, có tổng hợp giá trị', async () => {
    renderApp('/bao-cao/hang-hoa?tab=xuat-nhap-ton')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getByRole('status', { name: 'Tổng hợp' })).toHaveTextContent(/Mặt hàng: \d+/)
    expect(screen.getByRole('status', { name: 'Tổng hợp' })).toHaveTextContent('Giá trị cuối kỳ')
  })

  it('cuối ngày: chưa bán → trạng thái rỗng rõ ràng', async () => {
    renderApp('/bao-cao/cuoi-ngay')
    expect(await screen.findByText('Chưa bán hàng trong ngày')).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Tổng hợp' })).toHaveTextContent('Số đơn: 0')
  })
})

describe('Thiết lập', () => {
  it('quy tắc kinh doanh: nâng sàn biên khi còn giá vi phạm → không lưu, liệt kê hàng cần sửa', async () => {
    renderApp('/thiet-lap/quy-tac-kinh-doanh')
    const floor = await screen.findByRole('spinbutton', { name: /Biên lãi gộp tối thiểu/ })
    await waitFor(() => expect(floor).toHaveValue('5'))
    await userEvent.clear(floor)
    await userEvent.type(floor, '20')
    await userEvent.click(screen.getByRole('button', { name: /Lưu quy tắc/ }))
    expect(
      await screen.findByText(/Chưa lưu: \d+ giá bán \/ khuyến mại đang chạy vi phạm quy tắc mới/),
    ).toBeInTheDocument()
  })

  it('người dùng & ma trận quyền (4 vai trò hệ thống, chỉ xem)', async () => {
    renderApp('/thiet-lap/nguoi-dung')
    await waitFor(() => expect(tableRows()).toHaveLength(4))
    await userEvent.click(screen.getByRole('tab', { name: 'Vai trò & ma trận quyền' }))
    const matrix = await screen.findByRole('table', { name: 'Ma trận phân quyền' })
    expect(within(matrix).getByText('Duyệt/từ chối đề xuất AI')).toBeInTheDocument()
    expect(within(matrix).getAllByLabelText('Có').length).toBeGreaterThan(40)
  })

  it('mẫu in (DMC-18): chọn khổ 58 mm → xem trước đổi khổ, lưu cho cả cửa hàng (Cau_hinh.mauIn)', async () => {
    renderApp('/thiet-lap/mau-in')
    expect(await screen.findByLabelText('Hóa đơn HD000123')).toHaveClass('rs-receipt-80')
    await userEvent.click(screen.getByText('58 mm'))
    expect(screen.getByLabelText('Hóa đơn HD000123')).toHaveClass('rs-receipt-58')
    await userEvent.click(screen.getByRole('button', { name: /Lưu mẫu in/ }))
    expect(await screen.findByText('Đã lưu mẫu in cho cả cửa hàng')).toBeInTheDocument()
    const cfg = (await apiGet<ItemResponse<{ mauIn: { khoGiay: string } }>>('/cau-hinh')).data
    expect(cfg.mauIn.khoGiay).toBe('58')
    expect(window.localStorage.getItem('rsmart.mauIn.v1')).toBeNull()
  })
})
