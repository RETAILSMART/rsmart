/**
 * Bất biến dữ liệu kiểm trên TOÀN BỘ dữ liệu demo hiện tại (dùng trong test sau mỗi thao tác ghi):
 * B-03 Ton_kho = Σ Lo_hang = Σ The_kho · B-04 0 ≤ tồn lô ≤ nhập · B-13 tonSauGiaoDich lũy kế, thuTu & idempotencyKey duy nhất ·
 * B-08 đúng 1 giá hiệu lực/đơn vị = giá hiện tại · B-09 ≤ 1 sự kiện hết hàng đang mở/SKU ·
 * B-12 số học hóa đơn, phân bổ giảm giá, Σ lô = SL quy đổi · sổ quỹ khớp thanh toán · tiền mặt trong ca khớp chứng từ.
 */
import { expect } from 'vitest'
import { addDecimal, compareDecimal, mulDecimal, sumDecimal } from '../domain/decimal.ts'
import { lineAmount } from '../domain/money.ts'
import { collection } from '../mocks/db.ts'

export async function assertInvariants() {
  const [ton, lots, ledger, sp, prices, events, hoaDon, traHang, soQuy, caList] = await Promise.all([
    collection('Ton_kho'),
    collection('Lo_hang'),
    collection('The_kho'),
    collection('San_pham'),
    collection('Lich_su_gia'),
    collection('Su_kien_het_hang'),
    collection('Hoa_don'),
    collection('Tra_hang'),
    collection('So_quy'),
    collection('Ca_lam_viec'),
  ])
  for (const t of ton) {
    const myLots = lots.filter((l) => l.maSKU === t.maSKU)
    expect(sumDecimal(myLots.map((l) => l.soLuongTon)), `Σ lô ${t.maSKU}`).toBe(t.soLuongTon)
    const entries = ledger.filter((e) => e.maSKU === t.maSKU).sort((a, b) => a.thuTu - b.thuTu)
    let running = '0'
    for (const e of entries) {
      running = addDecimal(running, e.soLuongThayDoi)
      expect(e.tonSauGiaoDich, `tonSauGiaoDich ${t.maSKU} #${e.thuTu}`).toBe(running)
    }
    expect(running, `Σ thẻ kho ${t.maSKU}`).toBe(t.soLuongTon)
  }
  for (const l of lots) {
    expect(
      compareDecimal(l.soLuongTon, '0') >= 0 && compareDecimal(l.soLuongTon, l.soLuongNhap) <= 0,
      l.maLoHang,
    ).toBe(true)
  }
  const thuTu = ledger.map((e) => e.thuTu)
  expect(new Set(thuTu).size).toBe(thuTu.length)
  expect(new Set(ledger.map((e) => e.idempotencyKey)).size).toBe(ledger.length)
  const uniq = ledger.map((e) => `${e.maChungTu}|${e.maSKU}|${e.maLoHang}|${e.loaiGiaoDich}`)
  expect(new Set(uniq).size, 'unique index The_kho').toBe(uniq.length)
  for (const s of sp) {
    const open = prices.filter((r) => r.maSKU === s.maSKU && r.hieuLucDen === null)
    const expected = new Map([
      [s.maDonVi, s.giaBan],
      ...s.donViQuyDoi.map((d) => [d.maDonVi, d.giaBan] as const),
    ])
    expect(new Map(open.map((r) => [r.maDonVi, r.giaBan])), `giá hiệu lực ${s.maSKU}`).toEqual(expected)
  }
  const openEvents = events.filter((e) => e.ketThuc === null).map((e) => e.maSKU)
  expect(new Set(openEvents).size).toBe(openEvents.length)

  // ---- Hóa đơn (B-12)
  for (const h of hoaDon) {
    let tong = 0
    for (const l of h.chiTiet) {
      const km = l.khuyenMai.reduce((s, k) => s + k.soTienGiam, 0)
      expect(l.thanhTien, `${h.maHoaDon} dòng ${l.dong}`).toBe(
        lineAmount(l.soLuong, l.donGia) - l.giamGiaDong - km,
      )
      expect(l.soLuongQuyDoi).toBe(mulDecimal(l.soLuong, l.heSoQuyDoi))
      expect(sumDecimal(l.lo.map((x) => x.soLuongQuyDoi)), `${h.maHoaDon} Σ lô dòng ${l.dong}`).toBe(
        l.soLuongQuyDoi,
      )
      tong += l.thanhTien
    }
    const kmHd = h.khuyenMaiHoaDon.reduce((s, k) => s + k.soTienGiam, 0)
    expect(h.tongTienHang).toBe(tong)
    expect(h.tongThanhToan).toBe(tong - h.giamGiaHoaDon - kmHd)
    expect(h.chiTiet.reduce((s, l) => s + l.giamGiaHoaDonPhanBo, 0)).toBe(h.giamGiaHoaDon + kmHd)
    expect(h.thanhToan.reduce((s, t) => s + t.soTien, 0)).toBe(h.tongThanhToan - h.ghiNo)
    const thu = soQuy.filter((q) => q.maChungTuLienQuan === h.maHoaDon && q.loaiPhieu === 'THU')
    expect(
      thu.reduce((s, q) => s + q.soTien, 0),
      `${h.maHoaDon} phiếu thu`,
    ).toBe(h.tongThanhToan)
    expect(thu.every((q) => q.trangThai === (h.trangThai === 'HOAN_THANH' ? 'HOAN_THANH' : 'DA_HUY'))).toBe(
      true,
    )
  }
  for (const t of traHang) {
    expect(t.tongTienHoan).toBe(t.chiTiet.reduce((s, l) => s + l.thanhTienHoan, 0))
    for (const l of t.chiTiet) expect(sumDecimal(l.lo.map((x) => x.soLuongQuyDoi))).toBe(l.soLuongQuyDoi)
  }
  // ---- Tiền mặt trong ca = Σ tiền mặt của hóa đơn hoàn thành − Σ hoàn tiền mặt
  for (const ca of caList) {
    const cashIn = hoaDon
      .filter((h) => h.maCa === ca.maCa && h.trangThai === 'HOAN_THANH')
      .flatMap((h) => h.thanhToan)
      .filter((t) => t.phuongThuc === 'TIEN_MAT')
      .reduce((s, t) => s + t.soTien, 0)
    const cashOut = traHang
      .filter((t) => t.maCa === ca.maCa && t.trangThai === 'HOAN_THANH' && t.phuongThucHoan === 'TIEN_MAT')
      .reduce((s, t) => s + t.tongTienHoan, 0)
    expect(ca.tienMatThuTrongCa, `${ca.maCa} tiền mặt thu`).toBe(cashIn)
    expect(ca.tienMatChiTrongCa, `${ca.maCa} tiền mặt chi`).toBe(cashOut)
  }
}
