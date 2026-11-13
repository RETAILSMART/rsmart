import { describe, expect, it } from 'vitest'
import type { SanPhamListItem } from '../../api/types.ts'
import { mulDecimal } from '../../domain/decimal.ts'
import {
  MAX_TABS,
  activeTab,
  addProduct,
  addTab,
  applyNewPrices,
  closeTab,
  completeTab,
  initialState,
  removeLine,
  setInvoice,
  setUnit,
  tabTotals,
  toHoaDonBody,
  unitForBarcode,
  updateLine,
} from './posStore.ts'

const coca = {
  maSKU: 'SP000580',
  tenSanPham: 'Coca-Cola lon 320ml',
  maDonVi: 'LON',
  donVi: { maDonVi: 'LON', tenDonVi: 'Lon', choPhepSoLe: false, soChuSoThapPhan: 0 },
  donViQuyDoi: [
    { maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 288000, maVach: '2010005800244', tenDonVi: 'Thùng' },
  ],
  giaBan: 12000,
  hanCheDoTuoi: null,
  soLuongCoTheBan: '100',
  hsdGanNhat: '2027-01-01',
  soNgayCanhBaoHSD: null,
} as unknown as SanPhamListItem
const bia = {
  ...coca,
  maSKU: 'SP000720',
  tenSanPham: 'Bia',
  donViQuyDoi: [],
  hanCheDoTuoi: 18,
} as unknown as SanPhamListItem

describe('POS — giỏ hàng', () => {
  it('quét lại cùng hàng cộng số lượng; quét mã vạch thùng vào dòng đơn vị thùng', () => {
    let s = addProduct(initialState(), coca)
    s = addProduct(s, coca)
    expect(activeTab(s).lines).toHaveLength(1)
    expect(activeTab(s).lines[0]?.soLuong).toBe('2')
    expect(unitForBarcode(coca, '2010005800244')).toBe('THUNG')
    expect(unitForBarcode(coca, '000')).toBe('LON')
    s = addProduct(s, coca, 'THUNG')
    expect(activeTab(s).lines.map((l) => [l.maDonVi, l.donGia])).toEqual([
      ['THUNG', 288000],
      ['LON', 12000],
    ])
  })

  it('đổi đơn vị đổi giá, bỏ giảm giá & lô thủ công; xóa dòng; tổng tiền dùng chung luật với máy chủ', () => {
    let s = addProduct(initialState(), coca)
    const key = activeTab(s).lines[0]!.key
    s = updateLine(s, key, { soLuong: '3', giamGiaDong: 1000, maLoThuCong: 'LH1' })
    expect(tabTotals(activeTab(s)).totals?.tongThanhToan).toBe(35000)
    s = setUnit(s, key, 'THUNG')
    expect(activeTab(s).lines[0]).toMatchObject({
      maDonVi: 'THUNG',
      donGia: 288000,
      giamGiaDong: 0,
      maLoThuCong: null,
    })
    s = setInvoice(s, { giamGiaHoaDon: 1_000_000 })
    expect(tabTotals(activeTab(s)).error).toMatch(/lớn hơn tổng tiền hàng/)
    s = removeLine(s, key)
    expect(tabTotals(activeTab(s))).toEqual({ totals: null, error: null })
  })

  it('nhiều tab: thêm tối đa 10, đóng tab đang mở chuyển sang tab cuối, đóng hết còn lại 1 tab trống', () => {
    let s = initialState()
    for (let i = 0; i < 15; i++) s = addTab(s)
    expect(s.tabs).toHaveLength(MAX_TABS)
    expect(activeTab(s).so).toBe(10)
    s = closeTab(s, s.activeId)
    expect(activeTab(s).so).toBe(9)
    for (const t of [...s.tabs]) s = closeTab(s, t.id)
    expect(s.tabs).toHaveLength(1)
  })

  it('thanh toán xong: tab trống với idempotencyKey MỚI; giá mới từ máy chủ cập nhật đúng dòng', () => {
    let s = addProduct(addProduct(initialState(), coca), bia)
    const before = activeTab(s)
    s = applyNewPrices(s, [{ dong: 2, donGiaMoi: 12500 }])
    expect(activeTab(s).lines[1]?.donGia).toBe(12500)
    s = completeTab(s)
    expect(activeTab(s).lines).toHaveLength(0)
    expect(activeTab(s).id).toBe(before.id)
    expect(activeTab(s).idempotencyKey).not.toBe(before.idempotencyKey)
  })

  it('body gửi máy chủ: lô thủ công tính số lượng quy đổi theo đơn vị', () => {
    let s = addProduct(initialState(), coca, 'THUNG')
    s = updateLine(s, activeTab(s).lines[0]!.key, { soLuong: '2', maLoThuCong: 'LH202610_0001' })
    s = setInvoice(s, { xacNhanDoTuoi: true, ghiChu: '  ' })
    const body = toHoaDonBody(
      activeTab(s),
      [{ phuongThuc: 'TIEN_MAT', soTien: 576000, maGiaoDich: null }],
      600000,
      mulDecimal,
    )
    expect(body.chiTiet[0]).toMatchObject({
      maDonVi: 'THUNG',
      soLuong: '2',
      lo: [{ maLoHang: 'LH202610_0001', soLuongQuyDoi: '48' }],
    })
    expect(body).toMatchObject({ xacNhanDoTuoi: true, ghiChu: null, tienKhachDua: 600000 })
  })
})
