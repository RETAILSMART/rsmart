/** Test giao diện Sprint UI-3: render từng màn hình + luồng chính (dữ liệu & API giả lập thật). */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../api/client.ts'
import type { ItemResponse, KhuyenMai, ListResponse, PhieuNhap, SanPhamChiTiet } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { renderApp, tableRows } from '../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Nhà cung cấp', () => {
  it('danh sách 26 NCC mô phỏng; mở chi tiết → tab sản phẩm cung cấp & công nợ', async () => {
    renderApp('/doi-tac/nha-cung-cap')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getByText(/Nhà cung cấp mô phỏng/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Tổng hợp' })).toHaveTextContent('Số NCC: 26')
    await userEvent.click(await screen.findByText('NCC021'))
    await userEvent.click(await screen.findByRole('tab', { name: /Sản phẩm cung cấp/ }))
    expect(await screen.findByText('Sữa tươi nguyên kem tiệt trùng Úc')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Công nợ' }))
    expect(await screen.findByText(/Chưa phát sinh công nợ/)).toBeInTheDocument()
  })
})

describe('Khách hàng', () => {
  it('300 khách mô phỏng có nhãn; thêm khách mới', async () => {
    renderApp('/doi-tac/khach-hang')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getByText(/khách hàng mô phỏng/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Khách hàng$/ }))
    const drawer = await screen.findByRole('dialog')
    await userEvent.type(within(drawer).getByLabelText('Tên khách hàng'), 'Khách Thử UI')
    await userEvent.type(within(drawer).getByLabelText(/Số điện thoại/), '0000000002')
    await userEvent.click(within(drawer).getByRole('button', { name: /Lưu/ }))
    expect(await screen.findByText('Đã thêm khách KH000301')).toBeInTheDocument()
  })
})

describe('Nhập hàng', () => {
  it('nhập theo đơn đặt hàng: dòng điền sẵn phần chưa nhận → nhập HSD → hoàn thành nhập kho, đơn hoàn thành', async () => {
    await apiSend('POST', '/dat-hang-nhap', {
      maNhaCungCap: 'NCC021',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000013', maDonVi: 'HOP', soLuong: '24', donGiaDuKien: 35_000 }],
      ghiChu: null,
      trangThai: 'DA_GUI',
    })
    renderApp('/giao-dich/nhap-hang/tao-moi?tuDon=DHN000001')
    expect(await screen.findByText(/Nhập theo đơn/)).toBeInTheDocument()
    const qty = await screen.findByLabelText('Số lượng Sữa tươi nguyên kem tiệt trùng Úc')
    await waitFor(() => expect(qty).toHaveValue('24'))
    expect(screen.getByLabelText('Đơn giá Sữa tươi nguyên kem tiệt trùng Úc')).toHaveValue('35.000')
    // HSD bắt buộc với hàng theo dõi HSD
    expect(screen.getByText('HSD: Bắt buộc')).toBeInTheDocument()
    const hsd = screen.getByLabelText('Hạn sử dụng Sữa tươi nguyên kem tiệt trùng Úc')
    await userEvent.click(hsd)
    await userEvent.type(hsd, '31/12/2027{Enter}')
    // 79 × 35.000 + 24 × 35.000 → BQ không đổi 35.000
    await waitFor(() => expect(screen.getByLabelText('Tiền trả nhà cung cấp')).toHaveValue('840.000'))
    await userEvent.click(screen.getByRole('button', { name: 'Hoàn thành — nhập kho' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Nhập kho' }))
    expect(await screen.findByText('Đã nhập kho — phiếu PN000027')).toBeInTheDocument()
    expect(await screen.findByText(/Đã nhập kho 1 lô/)).toBeInTheDocument()
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000013')).data
    expect(sp.tonKho.soLuongTon).toBe('103')
    const pn = (await apiGet<ItemResponse<PhieuNhap>>('/phieu-nhap/PN000027')).data
    expect(pn).toMatchObject({
      maDatHangNhap: 'DHN000001',
      chiTiet: [{ hanSuDung: '2027-12-31', maLoHang: 'LH202611_0001' }],
    })
    expect(
      (await apiGet<ItemResponse<{ trangThai: string }>>('/dat-hang-nhap/DHN000001')).data.trangThai,
    ).toBe('HOAN_THANH')
  })

  it('FB-14: đơn nhiều dòng có HSD → chọn HSD một lần cho mọi dòng chưa có HSD', async () => {
    await apiSend('POST', '/dat-hang-nhap', {
      maNhaCungCap: 'NCC021',
      ngayDuKienGiao: null,
      chiTiet: [
        { maSKU: 'SP000013', maDonVi: 'HOP', soLuong: '24', donGiaDuKien: 35_000 },
        { maSKU: 'SP000644', maDonVi: 'CHAI', soLuong: '12', donGiaDuKien: 7_000 },
      ],
      ghiChu: null,
      trangThai: 'DA_GUI',
    })
    renderApp('/giao-dich/nhap-hang/tao-moi?tuDon=DHN000001')
    const bulk = await screen.findByLabelText('Áp cùng HSD cho các dòng chưa có HSD')
    expect(screen.getByText('Áp cùng HSD cho 2 dòng chưa có HSD:')).toBeInTheDocument()
    await userEvent.click(bulk)
    await userEvent.type(bulk, '31/01/2027{Enter}')
    await waitFor(() =>
      expect(screen.getByLabelText('Hạn sử dụng Sữa tươi nguyên kem tiệt trùng Úc')).toHaveValue(
        '31/01/2027',
      ),
    )
    expect(screen.getByLabelText('Hạn sử dụng Sữa chua uống Betagen hương cam chai 300ml')).toHaveValue(
      '31/01/2027',
    )
    expect(screen.queryByText('HSD: Bắt buộc')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Áp cùng HSD cho các dòng chưa có HSD')).not.toBeInTheDocument()
  })

  it('thu ngân không vào được nhập hàng', async () => {
    setDemoVaiTro('THU_NGAN')
    renderApp('/giao-dich/nhap-hang')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
  })
})

describe('Khuyến mại', () => {
  it('danh sách 34 KM mô phỏng đã kết thúc; tạo "giảm 10% bánh kẹo" → xem trước đạt sàn → kích hoạt', async () => {
    const { router } = renderApp('/khuyen-mai')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.getByText(/34 khuyến mại mô phỏng/)).toBeInTheDocument()
    await router.navigate('/khuyen-mai/tao-moi')
    await userEvent.type(await screen.findByLabelText('Tên khuyến mại'), 'Giảm 10% bánh kẹo')
    await userEvent.type(screen.getByLabelText('Phần trăm giảm'), '10')
    const tree = screen.getByRole('combobox', { name: 'Nhóm hàng áp dụng' })
    await userEvent.click(tree)
    await userEvent.type(tree, 'Bánh kẹo')
    await userEvent.click(await screen.findByTitle(/^Bánh kẹo & Đồ ăn vặt/))
    expect(
      await screen.findByText(/Mọi mặt hàng giữ biên ≥ 5%/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Lưu & kích hoạt/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Kích hoạt' }))
    expect(await screen.findByText(/Đã kích hoạt KM_CH001_035/)).toBeInTheDocument()
    const km = (await apiGet<ItemResponse<KhuyenMai>>('/khuyen-mai/KM_CH001_035')).data
    expect(km).toMatchObject({ trangThai: 'KICH_HOAT', apDungCho: { maDanhMuc: ['DM_BANH_KEO'] } })
  })
})

describe('Sổ quỹ', () => {
  it('lập phiếu chi khác → hiện trong sổ, tồn quỹ cập nhật', async () => {
    renderApp('/so-quy')
    expect(await screen.findByText('Chưa có phiếu thu/chi trong kỳ này.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Lập phiếu chi/ }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Số tiền'), '50000')
    await userEvent.type(within(dialog).getByLabelText('Nội dung thu chi'), 'Mua bóng đèn')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lập phiếu chi' }))
    expect(await screen.findByText('Đã lập PC000001')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Tổng hợp' })).toHaveTextContent('Tổng chi: 50.000 ₫'),
    )
  })
})

describe('POS — khách hàng & khuyến mại', () => {
  it('F4 chọn khách; KM bánh kẹo tự áp dụng trên dòng và vào tổng tiền', async () => {
    await apiSend('POST', '/khuyen-mai', {
      tenKhuyenMai: 'Giảm 10% bánh kẹo',
      moTa: null,
      hinhThuc: 'GIAM_GIA_HANG',
      apDungCho: {
        loai: 'DANH_MUC',
        maDanhMuc: ['DM_BANH_KEO'],
        baoGomDanhMucCon: true,
        maDanhMucLoaiTru: [],
        maSKU: [],
      },
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
      uuDai: {
        phanTramGiam: '10',
        soTienGiam: null,
        giamToiDaMoiDong: null,
        giamToiDaHoaDon: null,
        hangTang: null,
      },
      tuNgay: '2026-11-13',
      denNgay: '2026-11-30',
      lichApDung: { thuTrongTuan: null, khungGio: null },
      nhomKhachHangApDung: null,
      choPhepCongDon: false,
      uuTien: 100,
      gioiHanLuotMoiKhach: null,
      tongLuotToiDa: null,
      kichHoat: true,
    })
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    renderApp('/ban-hang')
    const search = await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await userEvent.type(search, 'SP000001{Enter}')
    expect(await screen.findByText(/Giảm 10% bánh kẹo −2\.200/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('19.800 ₫'))

    const k = (
      await apiGet<ListResponse<{ soDienThoai: string; tenKhachHang: string }>>('/khach-hang', {
        pageSize: 1,
      })
    ).data[0]
    await userEvent.keyboard('{F4}')
    const input = await screen.findByLabelText('Tìm khách hàng')
    await userEvent.type(input, k?.soDienThoai ?? '')
    await waitFor(() => expect(screen.getByText(k?.tenKhachHang ?? '?')).toBeInTheDocument())
    await userEvent.type(input, '{Enter}')
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: new RegExp(`Khách hàng: ${k?.tenKhachHang}`) }),
      ).toBeInTheDocument(),
    )
  })
})
