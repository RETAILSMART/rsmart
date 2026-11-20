import { describe, expect, it } from 'vitest'
import {
  InvoiceError,
  allocateLargestRemainder,
  cashSuggestions,
  computeInvoice,
  discountBps,
  refundAmount,
} from './invoice.ts'

describe('phân bổ phần dư lớn nhất', () => {
  it('Σ = tổng tuyệt đối; phần dư lớn nhất được +1; hòa ưu tiên dòng trước', () => {
    expect(allocateLargestRemainder(10_000, [10_000, 20_000, 30_000])).toEqual([1667, 3333, 5000])
    expect(allocateLargestRemainder(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(allocateLargestRemainder(0, [5, 7])).toEqual([0, 0])
    expect(allocateLargestRemainder(7, [0, 3])).toEqual([0, 7])
    for (const total of [1, 99, 1001, 12345]) {
      const parts = allocateLargestRemainder(total, [3333, 6667, 1, 25000])
      expect(parts.reduce((s, x) => s + x, 0)).toBe(total)
    }
    expect(() => allocateLargestRemainder(5, [0, 0])).toThrow(InvoiceError)
    expect(() => allocateLargestRemainder(-1, [1])).toThrow(InvoiceError)
  })
})

describe('tính hóa đơn', () => {
  it('thành tiền dòng (0,5 lên, số lượng KG), giảm dòng, giảm hóa đơn phân bổ, tổng thanh toán', () => {
    const r = computeInvoice(
      [
        { soLuong: '2', donGia: 22_000, giamGiaDong: 2_000 }, // 44.000 − 2.000
        { soLuong: '0.375', donGia: 32_000, giamGiaDong: 0 }, // 12.000
        { soLuong: '1.333', donGia: 50_000, giamGiaDong: 0, khuyenMaiDong: 650 }, // 66.650 − 650
      ],
      10_000,
    )
    expect(r.dong.map((d) => d.thanhTien)).toEqual([42_000, 12_000, 66_000])
    expect(r.tongTienHang).toBe(120_000)
    expect(r.dong.map((d) => d.giamGiaHoaDonPhanBo)).toEqual([3_500, 1_000, 5_500])
    expect(r.dong.map((d) => d.thucTra)).toEqual([38_500, 11_000, 60_500])
    expect(r.tongThanhToan).toBe(110_000)
  })

  it('chặn: số lượng ≤ 0, giảm dòng > thành tiền, giảm hóa đơn > tổng tiền hàng, giảm âm', () => {
    expect(() => computeInvoice([{ soLuong: '0', donGia: 1000, giamGiaDong: 0 }], 0)).toThrow(InvoiceError)
    expect(() => computeInvoice([{ soLuong: '1', donGia: 1000, giamGiaDong: 1001 }], 0)).toThrow(InvoiceError)
    expect(() => computeInvoice([{ soLuong: '1', donGia: 1000, giamGiaDong: 0 }], 1001)).toThrow(InvoiceError)
    expect(() => computeInvoice([{ soLuong: '1', donGia: 1000, giamGiaDong: -1 }], 0)).toThrow(InvoiceError)
    expect(() => computeInvoice([{ soLuong: '1', donGia: 1000, giamGiaDong: 0 }], -1)).toThrow(InvoiceError)
    expect(computeInvoice([{ soLuong: '1', donGia: 1000, giamGiaDong: 0 }], 1000).tongThanhToan).toBe(0)
  })

  it('tỷ lệ giảm (bps) làm tròn lên', () => {
    expect(discountBps(3_000, 10_000)).toBe(3000)
    expect(discountBps(3_001, 10_000)).toBe(3001)
    expect(discountBps(1, 30_000)).toBe(1) // 0,33 bps → 1
    expect(discountBps(0, 0)).toBe(0)
    expect(discountBps(5, 0)).toBe(10_000)
  })
})

describe('hoàn tiền trả hàng theo giá thực trả', () => {
  const line = { thucTra: 59_999, soLuongMua: '3' }
  it('trả một phần chia theo tỷ lệ; trả nốt phần còn lại hoàn đúng phần dư ⇒ Σ hoàn = thực trả', () => {
    const r1 = refundAmount({ ...line, soLuongDaTra: '0', daHoan: 0, soLuongTra: '1' })
    expect(r1).toBe(20_000) // 19.999,67 → 20.000
    const r2 = refundAmount({ ...line, soLuongDaTra: '1', daHoan: r1, soLuongTra: '2' })
    expect(r2).toBe(39_999)
    expect(r1 + r2).toBe(59_999)
    expect(refundAmount({ ...line, soLuongDaTra: '0', daHoan: 0, soLuongTra: '3' })).toBe(59_999)
  })

  it('số lượng thập phân (KG) và chặn trả quá', () => {
    expect(
      refundAmount({ thucTra: 45_000, soLuongMua: '1.5', soLuongDaTra: '0', daHoan: 0, soLuongTra: '0.5' }),
    ).toBe(15_000)
    expect(() => refundAmount({ ...line, soLuongDaTra: '2', daHoan: 0, soLuongTra: '2' })).toThrow(
      /Chỉ còn 1/,
    )
    expect(() => refundAmount({ ...line, soLuongDaTra: '0', daHoan: 0, soLuongTra: '0' })).toThrow(
      InvoiceError,
    )
  })
})

describe('gợi ý tiền khách đưa', () => {
  it('số tiền đúng + làm tròn lên theo mệnh giá, không trùng, tăng dần', () => {
    expect(cashSuggestions(37_500)).toEqual([37_500, 38_000, 40_000, 50_000, 100_000, 200_000])
    expect(cashSuggestions(100_000)).toEqual([100_000, 200_000, 500_000])
    expect(cashSuggestions(0)).toEqual([])
  })
})

describe('computeInvoice — KM hóa đơn có phạm vi', () => {
  const lines = [
    { soLuong: '1', donGia: 300_000, giamGiaDong: 0 },
    { soLuong: '1', donGia: 100_000, giamGiaDong: 0 }, // bia — loại trừ khỏi KM hóa đơn
    { soLuong: '1', donGia: 100_000, giamGiaDong: 0, khuyenMaiDong: 100_000 }, // hàng tặng: thành tiền 0
  ]
  it('KM chỉ phân bổ trên dòng thuộc phạm vi; giảm tay phân bổ trên phần còn lại của mọi dòng', () => {
    const r = computeInvoice(lines, 40_000, [{ soTienGiam: 30_000, apDung: [true, false, true] }])
    expect(r.khuyenMaiHoaDon).toBe(30_000)
    expect(r.tongTienHang).toBe(400_000)
    expect(r.tongThanhToan).toBe(330_000)
    // KM 30.000 toàn bộ vào dòng 1 (dòng tặng thành tiền 0); giảm tay 40.000 theo phần còn lại 270.000 : 100.000
    expect(r.dong.map((d) => d.giamGiaHoaDonPhanBo)).toEqual([30_000 + 29_189, 10_811, 0])
    expect(r.dong.every((d) => d.thucTra >= 0)).toBe(true)
  })
  it('KM vượt tiền hàng thuộc phạm vi → lỗi; số tiền tổng (kiểu cũ) vẫn dùng được', () => {
    expect(() => computeInvoice(lines, 0, [{ soTienGiam: 300_001, apDung: [true, false, false] }])).toThrow(
      InvoiceError,
    )
    expect(() => computeInvoice(lines, 0, [{ soTienGiam: -1 }])).toThrow(InvoiceError)
    expect(computeInvoice(lines, 0, 50_000).dong.map((d) => d.giamGiaHoaDonPhanBo)).toEqual([
      37_500, 12_500, 0,
    ])
  })
})
