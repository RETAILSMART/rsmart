import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../../api/client.ts'
import type {
  ItemResponse,
  ListResponse,
  PhieuKiemKho,
  SanPhamChiTiet,
  SanPhamListItem,
} from '../../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { renderApp, tableRows } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Sprint UI-1 — phân quyền', () => {
  it('Thủ kho: thấy Kiểm kho & Xuất hủy, không thấy Thiết lập giá; không có nút Thêm mới / Sửa hàng hóa', async () => {
    setDemoVaiTro('THU_KHO')
    const { router } = renderApp('/hang-hoa')
    await waitFor(() => expect(tableRows()).toHaveLength(20))
    expect(screen.queryByRole('button', { name: /Thêm mới/ })).not.toBeInTheDocument()
    await router.navigate('/hang-hoa/thiet-lap-gia')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
    await router.navigate('/hang-hoa/kiem-kho')
    expect(await screen.findByText('Chưa có phiếu kiểm kho nào.')).toBeInTheDocument()
    await router.navigate('/hang-hoa/SP000001')
    expect(await screen.findByRole('tab', { name: 'Thông tin' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sửa/ })).not.toBeInTheDocument()
  })

  it('Thu ngân: không vào được Kiểm kho, Xuất hủy', async () => {
    setDemoVaiTro('THU_NGAN')
    const { router } = renderApp('/hang-hoa/kiem-kho/tao-moi')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
    await router.navigate('/hang-hoa/xuat-huy')
    expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
  })
})

describe('Sửa hàng hóa', () => {
  it('giá phá sàn biên báo lỗi ngay dưới ô giá; giá hợp lệ lưu được và chi tiết cập nhật', async () => {
    renderApp('/hang-hoa/SP000001')
    await userEvent.click(await screen.findByRole('button', { name: /Sửa/ }))
    const drawer = await screen.findByRole('dialog')
    const price = within(drawer).getByLabelText('Giá bán')
    await waitFor(() => expect(price).toHaveValue('22.000'))
    await userEvent.clear(price)
    await userEvent.type(price, '15000')
    await userEvent.click(within(drawer).getByRole('button', { name: 'Lưu' }))
    expect(
      await within(drawer).findByText(/Biên lãi gộp dưới 5% — giá tối thiểu 15\.800/),
    ).toBeInTheDocument()

    await userEvent.clear(price)
    await userEvent.type(price, '23000')
    await userEvent.click(within(drawer).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText('Đã lưu SP000001')).toBeInTheDocument()
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data
    expect(sp.giaBan).toBe(23000)
  })
})

describe('Kiểm kho', () => {
  it('đã thêm dòng mà bấm quay lại → hỏi xác nhận rời trang; "Ở lại" giữ nguyên phiếu', async () => {
    const { router } = renderApp('/hang-hoa/kiem-kho/tao-moi')
    const picker = await screen.findByRole('combobox', { name: 'Chọn hàng hóa' })
    await userEvent.type(picker, 'SP000001')
    const option = await waitFor(
      () => {
        const el = document.querySelector<HTMLElement>('.ant-select-item-option')
        if (!el) throw new Error('chưa có gợi ý')
        return el
      },
      { timeout: 3000 },
    )
    expect(option).toHaveTextContent('Bánh La Gustosa nhân kem hương dừa')
    await userEvent.click(option)
    expect(await screen.findAllByLabelText(/Số đếm thực tế lô/)).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Quay lại' }))
    expect((await screen.findAllByText('Rời trang?')).length).toBeGreaterThan(0)
    expect(document.querySelectorAll('.ant-modal-confirm')).toHaveLength(1) // đúng MỘT hộp thoại
    await userEvent.click(screen.getByRole('button', { name: 'Ở lại' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/hang-hoa/kiem-kho/tao-moi'))
    expect(screen.getAllByLabelText(/Số đếm thực tế lô/)).toHaveLength(2)
  })
})

describe('Kiểm kho · bàn phím (FB-17)', () => {
  it('Enter / ↓ sang ô đếm của dòng kế tiếp, ↑ về dòng trước; phím mũi tên không đổi số đã nhập', async () => {
    renderApp('/hang-hoa/kiem-kho/tao-moi')
    const picker = await screen.findByRole('combobox', { name: 'Chọn hàng hóa' })
    await userEvent.type(picker, 'SP000001')
    const option = await waitFor(
      () => {
        const el = document.querySelector<HTMLElement>('.ant-select-item-option')
        if (!el) throw new Error('chưa có gợi ý')
        return el
      },
      { timeout: 3000 },
    )
    await userEvent.click(option)
    const [first, second] = await screen.findAllByLabelText(/Số đếm thực tế lô/)
    await userEvent.click(first as HTMLElement)
    await userEvent.keyboard('5{Enter}')
    expect(second).toHaveFocus()
    expect(first).toHaveValue('5')
    await userEvent.keyboard('{ArrowUp}')
    expect(first).toHaveFocus()
    expect(first).toHaveValue('5')
    await userEvent.keyboard('{ArrowDown}')
    expect(second).toHaveFocus()
  })
})

describe('Kiểm kho · schema v2 (DMC-01, DMC-02)', () => {
  it('lưu tạm khi còn dòng chưa đếm; đếm vượt số đã nhập của lô → báo phần thừa thành lô mới; cân bằng còn dòng trống bị chặn', async () => {
    const { router } = renderApp('/hang-hoa/kiem-kho/tao-moi')
    const picker = await screen.findByRole('combobox', { name: 'Chọn hàng hóa' })
    await userEvent.type(picker, 'SP000001')
    const option = await waitFor(
      () => {
        const el = document.querySelector<HTMLElement>('.ant-select-item-option')
        if (!el) throw new Error('chưa có gợi ý')
        return el
      },
      { timeout: 3000 },
    )
    await userEvent.click(option)
    const full = await screen.findByLabelText('Số đếm thực tế lô LH202610_0001') // lô 49/49
    await userEvent.type(full, '52')
    expect(await screen.findByText(/thừa 3\s+thành lô mới khi cân bằng/)).toBeInTheDocument()
    // còn lô LH202610_0692 chưa đếm → cân bằng bị chặn ngay ở giao diện
    await userEvent.click(screen.getByRole('button', { name: /Hoàn thành — cân bằng kho/ }))
    expect(await screen.findByText(/Còn 1 dòng chưa đếm/)).toBeInTheDocument()
    // lưu tạm được
    await userEvent.click(screen.getByRole('button', { name: /Lưu tạm/ }))
    expect(await screen.findByText('Đã lưu phiếu tạm KK000001')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/hang-hoa/kiem-kho/KK000001'))
    const doc = (await apiGet<ItemResponse<PhieuKiemKho>>('/phieu-kiem-kho/KK000001')).data
    expect(Object.fromEntries(doc.chiTiet.map((l) => [l.maLoHang, l.tonThucTe]))).toEqual({
      LH202610_0001: '52',
      LH202610_0692: null,
    })
  })
})

describe('Công cụ demo', () => {
  it('"Khôi phục dữ liệu demo gốc" xóa mọi thay đổi đã làm', async () => {
    const created = await apiSend<ItemResponse<SanPhamChiTiet>>('POST', '/san-pham', {
      tenSanPham: 'Hàng thử khôi phục',
      maVach: null,
      maVachPhu: [],
      maPLU: null,
      maDanhMuc: 'DM_NUOC_SUOI',
      maThuongHieu: null,
      maDonVi: 'CHAI',
      donViQuyDoi: [],
      giaBan: 5000,
      giaVonThamKhao: 3000,
      quyCach: null,
      theoDoiHanSuDung: false,
      deHong: false,
      dieuKienBaoQuan: 'THUONG',
      soNgayCanhBaoHSD: null,
      thueSuatGTGT: null,
      moTa: null,
      dangKinhDoanh: true,
      mucTonToiThieu: null,
      mucTonToiDa: null,
    })
    expect(created.data.maSKU).toBe('SP000741')
    renderApp('/hang-hoa')
    await userEvent.click(await screen.findByRole('button', { name: 'Tài khoản' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Khôi phục dữ liệu demo gốc/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Khôi phục' }))
    expect(await screen.findByText('Đã khôi phục dữ liệu demo gốc')).toBeInTheDocument()
    const list = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', { q: 'SP000741' })
    expect(list.meta.total).toBe(0)
  })
})
