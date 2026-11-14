import { describe, expect, it } from 'vitest'
import { PurchaseError, computePhieuNhap, divideByQuantity, movingAverageCost } from './purchase.ts'

describe('computePhieuNhap — tiền phiếu nhập', () => {
  it('thành tiền dòng, phân bổ giảm giá phiếu & chi phí nhập theo tỷ lệ thành tiền (Σ đúng tuyệt đối)', () => {
    const r = computePhieuNhap(
      [
        { soLuong: '2', heSoQuyDoi: '24', donGia: 240_000, giamGia: 10_000 }, // 2 thùng × 24 lon
        { soLuong: '10', heSoQuyDoi: '1', donGia: 9_000, giamGia: 0 },
        { soLuong: '1', heSoQuyDoi: '1', donGia: 1, giamGia: 0 },
      ],
      10_000,
      30_001,
    )
    expect(r.dong.map((d) => d.thanhTien)).toEqual([470_000, 90_000, 1])
    expect(r.tongTienHang).toBe(560_001)
    expect(r.tongCong).toBe(560_001 - 10_000 + 30_001)
    expect(r.dong.reduce((s, d) => s + d.giamGiaPhieuPhanBo, 0)).toBe(10_000)
    expect(r.dong.reduce((s, d) => s + d.chiPhiNhapPhanBo, 0)).toBe(30_001)
    expect(r.dong[0]?.soLuongQuyDoi).toBe('48')
    // Giá trị vào kho của dòng 1 = 470.000 − phân bổ giảm + phân bổ chi phí; giá nhập / lon làm tròn 0,5 lên
    const d0 = r.dong[0]
    expect(d0?.giaTriNhap).toBe(470_000 - (d0?.giamGiaPhieuPhanBo ?? 0) + (d0?.chiPhiNhapPhanBo ?? 0))
    expect(d0?.giaNhapDonViCoBan).toBe(divideByQuantity(d0?.giaTriNhap ?? 0, '48'))
  })

  it('hàng 0 ₫ (NCC tặng) vẫn nhận chi phí nhập khi mọi dòng 0 ₫', () => {
    const r = computePhieuNhap([{ soLuong: '3', heSoQuyDoi: '1', donGia: 0, giamGia: 0 }], 0, 3_000)
    expect(r.dong[0]?.giaNhapDonViCoBan).toBe(1_000)
  })

  it('số lượng thập phân (KG): làm tròn 0,5 lên', () => {
    const r = computePhieuNhap([{ soLuong: '1.25', heSoQuyDoi: '1', donGia: 35_000, giamGia: 0 }], 0, 0)
    expect(r.dong[0]?.thanhTien).toBe(43_750)
    expect(r.dong[0]?.giaNhapDonViCoBan).toBe(35_000)
  })

  it('từ chối dữ liệu sai', () => {
    const ok = { soLuong: '1', heSoQuyDoi: '1', donGia: 1_000, giamGia: 0 }
    expect(() => computePhieuNhap([], 0, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([{ ...ok, soLuong: '0' }], 0, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([{ ...ok, heSoQuyDoi: '0' }], 0, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([{ ...ok, giamGia: 1_001 }], 0, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([{ ...ok, donGia: -1 }], 0, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([ok], 1_001, 0)).toThrow(PurchaseError)
    expect(() => computePhieuNhap([ok], -1, 0)).toThrow(PurchaseError)
  })
})

describe('movingAverageCost — giá vốn bình quân di động (DATA_MODEL §7)', () => {
  it('BQ = (tồn × BQ cũ + giá trị nhập) / (tồn + SL nhập), làm tròn 0,5 lên', () => {
    // 61 gói × 15.000 + 24 gói trị giá 384.000 → (915.000 + 384.000) / 85 = 15.282,35 → 15.282
    expect(movingAverageCost('61', 15_000, '24', 384_000)).toBe(15_282)
    // đúng điểm giữa: (1 × 1.000 + 1 × 2.001)/2 = 1.500,5 → 1.501
    expect(movingAverageCost('1', 1_000, '1', 2_001)).toBe(1_501)
  })

  it('tồn cũ ≤ 0 hoặc chưa có giá vốn → giá nhập thực', () => {
    expect(movingAverageCost('0', 15_000, '10', 120_000)).toBe(12_000)
    expect(movingAverageCost('-2', 15_000, '10', 120_000)).toBe(12_000)
    expect(movingAverageCost('5', null, '10', 120_000)).toBe(12_000)
  })

  it('số lượng thập phân khác số chữ số', () => {
    // (2,5 kg × 40.000 + 1,25 kg trị giá 43.750) / 3,75 = 38.333,33 → 38.333
    expect(movingAverageCost('2.5', 40_000, '1.25', 43_750)).toBe(38_333)
  })

  it('từ chối dữ liệu sai', () => {
    expect(() => movingAverageCost('1', 1_000, '0', 1_000)).toThrow(PurchaseError)
    expect(() => movingAverageCost('1', 1_000, '1', -1)).toThrow(PurchaseError)
    expect(() => divideByQuantity(1_000, '0')).toThrow(PurchaseError)
    expect(divideByQuantity(-3, '2')).toBe(-2)
  })
})
