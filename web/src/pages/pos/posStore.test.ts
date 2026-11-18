import { describe, expect, it } from 'vitest'
import type { KhuyenMai, SanPhamListItem } from '../../api/types.ts'
import { mulDecimal } from '../../domain/decimal.ts'
import {
  MAX_TABS,
  activeTab,
  addProduct,
  addTab,
  applyNewPrices,
  cartLotAllocation,
  closeTab,
  completeTab,
  initialState,
  priceTab,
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

describe('POS — khuyến mại theo lô cận hạn (AI-03)', () => {
  const lotKm = {
    maKhuyenMai: 'KM_CH001_035',
    tenKhuyenMai: 'Giảm 10% lô cận hạn',
    hinhThuc: 'GIAM_GIA_HANG',
    apDungCho: {
      loai: 'SAN_PHAM',
      maDanhMuc: [],
      baoGomDanhMucCon: false,
      maDanhMucLoaiTru: [],
      maSKU: ['SP000580'],
    },
    dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
    uuDai: {
      phanTramGiam: '10',
      soTienGiam: null,
      giamToiDaMoiDong: null,
      giamToiDaHoaDon: null,
      hangTang: null,
    },
    hieuLucTu: '2026-11-12T17:00:00.000Z',
    hieuLucDen: '2026-11-16T16:59:59.999Z',
    lichApDung: { thuTrongTuan: null, khungGio: null },
    nhomKhachHangApDung: null,
    choPhepCongDon: false,
    uuTien: 200,
    gioiHanLuotMoiKhach: null,
    tongLuotToiDa: null,
    soLuotDaDung: 0,
    maLoHangApDung: ['LH_CAN_HAN'],
    trangThai: 'KICH_HOAT',
    hangTangChiTiet: [],
  } as unknown as KhuyenMai
  const lots = new Map([
    [
      'SP000580',
      [
        {
          maLoHang: 'LH_MOI',
          hanSuDung: '2027-03-01',
          ngayNhap: '2026-11-01T00:00:00.000Z',
          soLuongTon: '100',
          trangThai: 'HOAT_DONG' as const,
        },
        {
          maLoHang: 'LH_CAN_HAN',
          hanSuDung: '2026-11-17',
          ngayNhap: '2026-10-01T00:00:00.000Z',
          soLuongTon: '5',
          trangThai: 'HOAT_DONG' as const,
        },
      ],
    ],
  ])
  const opts = { now: '2026-11-13T03:00:00.000Z', danhMucCha: () => null }

  it('FEFO dự đoán như máy chủ: 2 dòng cùng SKU dùng chung lô; KM chỉ giảm phần lấy từ lô cận hạn', () => {
    let s = addProduct(initialState(), coca)
    s = updateLine(s, activeTab(s).lines[0]?.key ?? '', { soLuong: '3' })
    s = addProduct(s, coca, 'THUNG')
    const t = activeTab(s)
    // Dòng thùng (24 lon) đứng trước: lấy 5 lon lô cận hạn + 19 lon lô mới; dòng 3 lon lấy hết từ lô mới
    const lo = cartLotAllocation(t, lots, '2026-11-13', { soNgayNgungBanTruocHSD: 0 })
    expect(lo).toEqual([
      [
        { maLoHang: 'LH_CAN_HAN', soLuongQuyDoi: '5' },
        { maLoHang: 'LH_MOI', soLuongQuyDoi: '19' },
      ],
      [{ maLoHang: 'LH_MOI', soLuongQuyDoi: '3' }],
    ])
    const priced = priceTab(t, [lotKm], { ...opts, loTheoDong: lo })
    // Thùng 288.000 × 5/24 = 60.000 → giảm 10% = 6.000; dòng lon không có lô cận hạn → không giảm
    expect(priced.khuyenMaiDong.map((d) => d.map((k) => k.soTienGiam))).toEqual([[6_000], []])
    // Thiếu dự đoán lô → KM theo lô không áp (máy chủ vẫn tính đúng khi thanh toán)
    expect(priceTab(t, [lotKm], opts).khuyenMaiDong.flat()).toHaveLength(0)
  })

  it('SKU không có trong danh sách lô → không dự đoán; số lượng gõ dở không làm hỏng giỏ', () => {
    let s = addProduct(initialState(), bia)
    expect(cartLotAllocation(activeTab(s), lots, '2026-11-13', { soNgayNgungBanTruocHSD: 0 })).toEqual([
      undefined,
    ])
    s = addProduct(s, coca)
    s = updateLine(s, activeTab(s).lines[1]?.key ?? '', { soLuong: 'abc' })
    expect(cartLotAllocation(activeTab(s), lots, '2026-11-13', { soNgayNgungBanTruocHSD: 0 })).toEqual([
      undefined,
      undefined,
    ])
  })
})

describe('POS — đo thời gian bán (DMC-25)', () => {
  it('bắt đầu đo ở món đầu tiên (thêm món sau không đổi mốc); gửi số giây khi thanh toán; giỏ xóa hết rồi thêm lại → đo lại', () => {
    const pay = [{ phuongThuc: 'TIEN_MAT' as const, soTien: 24000, maGiaoDich: null }]
    expect(toHoaDonBody(activeTab(initialState()), pay, null, mulDecimal)).not.toHaveProperty(
      'thoiGianBanGiay',
    )
    let s = addProduct(initialState(), coca, 'LON', '1', 1_000_000)
    s = addProduct(s, coca, 'LON', '1', 1_005_000)
    expect(activeTab(s).batDauLuc).toBe(1_000_000)
    expect(toHoaDonBody(activeTab(s), pay, null, mulDecimal, 1_018_400).thoiGianBanGiay).toBe(18)
    s = removeLine(s, activeTab(s).lines[0]!.key)
    s = addProduct(s, coca, 'LON', '1', 2_000_000)
    expect(activeTab(s).batDauLuc).toBe(2_000_000)
    // đồng hồ máy lùi → không gửi số âm
    expect(toHoaDonBody(activeTab(s), pay, null, mulDecimal, 1_999_000).thoiGianBanGiay).toBe(0)
  })
})
