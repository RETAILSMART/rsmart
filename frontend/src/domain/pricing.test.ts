import { describe, expect, it } from 'vitest'
import {
  type DiscountRules,
  adjustPrice,
  grossMarginBps,
  maxSafeDiscountBps,
  meetsMarginFloor,
  minListPrice,
  minSafePrice,
  safeDiscountedPrice,
} from './pricing.ts'

/** Cau_hinh mặc định của RSMart (database/seed/Cau_hinh.json). */
const RULES: DiscountRules = {
  tranGiamToiDaPhanTram: 30,
  bienLaiGopToiThieuPhanTram: 5,
  donViLamTronGia: 100,
}

/**
 * Kết quả CHUẨN sinh bằng chính code Python AI-03 (ai/src/pricing/discount_engine.py, 13/11/2026):
 *   calculate_max_safe_discount(P, C, 0.05, 0.30) và round_discounted_price_safely(P, C, d, 100, 0.05, 0.30).
 * `pyMaxSafe` là số thực Python (làm tròn 6 chữ số); bản TypeScript trả bps làm tròn xuống = ⌊pyMaxSafe × 10000⌋.
 */
const PYTHON_CASES: Array<{ P: number; C: number; d: number; pyMaxSafe: number; pyPrice: number }> = [
  { P: 22000, C: 15000, d: 0.1, pyMaxSafe: 0.282297, pyPrice: 19800 },
  { P: 35000, C: 25000, d: 0.15, pyMaxSafe: 0.24812, pyPrice: 29800 },
  { P: 45000, C: 32000, d: 0.2, pyMaxSafe: 0.251462, pyPrice: 36000 },
  { P: 12000, C: 10500, d: 0.12, pyMaxSafe: 0.078947, pyPrice: 11100 },
  { P: 19000, C: 16700, d: 0.3, pyMaxSafe: 0.074792, pyPrice: 17600 },
  { P: 138000, C: 95000, d: 0.25, pyMaxSafe: 0.275362, pyPrice: 103500 },
  { P: 15000, C: 10000, d: 0.33, pyMaxSafe: 0.298246, pyPrice: 10600 },
  { P: 9000, C: 6000, d: 0.05, pyMaxSafe: 0.298246, pyPrice: 8600 },
  { P: 175000, C: 120000, d: 0.22, pyMaxSafe: 0.278195, pyPrice: 136500 },
  { P: 7000, C: 4000, d: 0.4, pyMaxSafe: 0.3, pyPrice: 4900 },
  { P: 48000, C: 46000, d: 0.1, pyMaxSafe: 0, pyPrice: 48000 },
  { P: 22000, C: 19400, d: 0.02, pyMaxSafe: 0.07177, pyPrice: 21600 },
  { P: 21000, C: 14000, d: 0.05, pyMaxSafe: 0.298246, pyPrice: 20000 },
]

/**
 * Điểm giữa đúng 0,5 đơn vị làm tròn: trước F-16 Python round() làm tròn về số chẵn (`pyPrice`); từ Phase 6 · S5 Python
 * tính bằng số nguyên, 0,5 lên như hệ thống (`tsPrice`) — ai/tests/test_ai_s5.py kiểm cùng bộ ca.
 */
const BANKERS_ROUNDING_CASES = [
  { P: 25000, C: 15000, d: 0.15, raw: 21250, pyPrice: 21200, tsPrice: 21300 },
  { P: 13000, C: 8000, d: 0.15, raw: 11050, pyPrice: 11000, tsPrice: 11100 },
]

const bps = (rate: number) => Math.round(rate * 10_000)

describe('pricing — khớp Python AI-03 trên 13 ca mẫu', () => {
  it.each(PYTHON_CASES)('P=$P C=$C giảm $d → $pyPrice', ({ P, C, d, pyMaxSafe, pyPrice }) => {
    expect(maxSafeDiscountBps(P, C, RULES)).toBe(Math.floor(pyMaxSafe * 10_000 + 1e-6))
    expect(safeDiscountedPrice(P, C, bps(d), RULES).giaSauGiam).toBe(pyPrice)
  })

  it.each(BANKERS_ROUNDING_CASES)(
    'điểm giữa $raw: hệ thống $tsPrice (0,5 lên; Python cũ $pyPrice — F-16 đã sửa)',
    ({ P, C, d, tsPrice }) => {
      const r = safeDiscountedPrice(P, C, bps(d), RULES)
      expect(r.giaSauGiam).toBe(tsPrice)
      expect(r.lyDo).toBe('THEO_MUC_GIAM')
    },
  )
})

describe('pricing — rào chắn tài chính', () => {
  it('giá an toàn thấp nhất = ⌈C / 0,95⌉', () => {
    expect(minSafePrice(15000, RULES)).toBe(15790) // 15000 / 0,95 = 15789,47…
    expect(minSafePrice(9500, RULES)).toBe(10000) // chia hết → không cộng thêm
    expect(minSafePrice(0, RULES)).toBe(0)
  })

  it('biên lãi gộp làm tròn xuống, kể cả khi âm', () => {
    expect(grossMarginBps(22000, 15000)).toBe(3181) // 31,818…%
    expect(grossMarginBps(10000, 9500)).toBe(500)
    expect(grossMarginBps(10000, 10001)).toBe(-1) // −0,01% → −1 bps (không làm tròn về 0)
    expect(() => grossMarginBps(0, 1)).toThrow()
  })

  it('ghi rõ lý do khi giá bị nâng lên', () => {
    expect(safeDiscountedPrice(7000, 4000, 4000, RULES)).toMatchObject({
      giaSauGiam: 4900,
      lyDo: 'GIOI_HAN_TRAN',
    })
    expect(safeDiscountedPrice(19000, 16700, 3000, RULES)).toMatchObject({
      giaSauGiam: 17600,
      lyDo: 'GIOI_HAN_BIEN',
    })
    expect(safeDiscountedPrice(48000, 46000, 1000, RULES)).toMatchObject({
      giaSauGiam: 48000,
      tienGiam: 0,
      lyDo: 'GIA_GOC_DUOI_SAN_BIEN',
    })
    expect(safeDiscountedPrice(20000, 0, 1000, RULES)).toMatchObject({
      giaSauGiam: 20000,
      bienLaiGopBps: null,
      lyDo: 'KHONG_CO_GIA_VON',
    })
    expect(maxSafeDiscountBps(20000, 0, RULES)).toBe(0)
  })

  it('giảm 0% giữ nguyên giá; giá gốc lẻ không bị làm tròn vượt giá gốc', () => {
    expect(safeDiscountedPrice(22000, 15000, 0, RULES)).toMatchObject({ giaSauGiam: 22000, tienGiam: 0 })
    expect(safeDiscountedPrice(22050, 15000, 0, RULES).giaSauGiam).toBe(22050)
  })

  it('đơn vị làm tròn 500 và trần 40% do quản lý cấu hình', () => {
    const rules: DiscountRules = {
      tranGiamToiDaPhanTram: 40,
      bienLaiGopToiThieuPhanTram: 5,
      donViLamTronGia: 500,
    }
    expect(safeDiscountedPrice(30000, 15000, 3500, rules)).toMatchObject({
      giaSauGiam: 19500,
      lyDo: 'THEO_MUC_GIAM',
    })
    expect(maxSafeDiscountBps(30000, 15000, rules)).toBe(4000)
  })

  it('bất biến trên 1 lưới 5.000+ tổ hợp: bội số làm tròn, ≤ giá gốc, ≤ trần, biên ≥ sàn', () => {
    let checked = 0
    for (const unit of [100, 500, 1000]) {
      for (const cap of [10, 30, 50]) {
        const rules: DiscountRules = {
          tranGiamToiDaPhanTram: cap,
          bienLaiGopToiThieuPhanTram: 5,
          donViLamTronGia: unit,
        }
        for (let P = 3000; P <= 60000; P += 3700) {
          const giaBan = Math.ceil(P / unit) * unit
          for (const ratio of [0.4, 0.6, 0.8, 0.9, 0.95, 0.99]) {
            const giaVon = Math.round(giaBan * ratio)
            for (const d of [0, 500, 1000, 1500, 2500, 3300, 5000, 10000]) {
              const r = safeDiscountedPrice(giaBan, giaVon, d, rules)
              expect(r.giaSauGiam).toBeLessThanOrEqual(giaBan)
              if (r.giaSauGiam === giaBan) continue
              expect(r.giaSauGiam % unit).toBe(0)
              expect((giaBan - r.giaSauGiam) * 100).toBeLessThanOrEqual(giaBan * cap)
              expect((r.giaSauGiam - giaVon) * 100).toBeGreaterThanOrEqual(r.giaSauGiam * 5)
              checked++
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })

  it('từ chối tham số sai', () => {
    expect(() => safeDiscountedPrice(10000, 5000, 10001, RULES)).toThrow()
    expect(() => safeDiscountedPrice(10000, 5000, 12.5, RULES)).toThrow()
    expect(() => safeDiscountedPrice(0, 5000, 1000, RULES)).toThrow()
    expect(() => safeDiscountedPrice(10000.5, 5000, 1000, RULES)).toThrow()
    expect(() => maxSafeDiscountBps(10000, 5000, { ...RULES, bienLaiGopToiThieuPhanTram: 100 })).toThrow()
    expect(() => minSafePrice(5000, { ...RULES, tranGiamToiDaPhanTram: 101 })).toThrow()
    expect(() => minSafePrice(5000, { ...RULES, donViLamTronGia: 0 })).toThrow()
  })
})

describe('pricing — sàn biên giá niêm yết & điều chỉnh hàng loạt', () => {
  it('sàn biên chính xác, kể cả đơn vị quy đổi có hệ số thập phân', () => {
    expect(meetsMarginFloor(10000, 9500, 5)).toBe(true) // biên đúng 5%
    expect(meetsMarginFloor(10000, 9501, 5)).toBe(false)
    expect(meetsMarginFloor(288000, 11000, 5, '24')).toBe(true) // thùng 24 lon: vốn 264.000
    expect(meetsMarginFloor(276000, 11000, 5, '24')).toBe(false) // biên 4,35%
    expect(meetsMarginFloor(50000, 47500, 5, '1.0')).toBe(true)
    expect(meetsMarginFloor(16000, 30000, 5, '0.5')).toBe(true) // nửa kg: vốn 15.000, biên 6,25%
    expect(meetsMarginFloor(0, 0, 5)).toBe(false)
    expect(() => meetsMarginFloor(1000, 500, 5, 'abc')).toThrow()
  })

  it('giá niêm yết tối thiểu theo bội làm tròn', () => {
    expect(minListPrice(15000, 5, 100)).toBe(15800) // 15.789,47 → 15.800
    expect(minListPrice(9500, 5, 100)).toBe(10000)
    expect(minListPrice(11000, 5, 100, '24')).toBe(277900) // 264.000 / 0,95 = 277.894,7 → 277.900
    expect(minListPrice(0, 5, 100)).toBe(100)
    for (const [c, f] of [
      [15000, '1'],
      [11000, '24'],
      [7333, '2.5'],
    ] as const) {
      const p = minListPrice(c, 5, 100, f)
      expect(meetsMarginFloor(p, c, 5, f)).toBe(true)
      expect(meetsMarginFloor(p - 100, c, 5, f)).toBe(false)
    }
  })

  it('điều chỉnh % hoặc số tiền, làm tròn 0,5 lên, không về 0', () => {
    expect(adjustPrice(22000, { kieu: 'PHAN_TRAM', bps: 500 }, 100)).toBe(23100)
    expect(adjustPrice(25000, { kieu: 'PHAN_TRAM', bps: -1500 }, 100)).toBe(21300) // 21.250 → 21.300 (0,5 lên)
    expect(adjustPrice(22000, { kieu: 'PHAN_TRAM', bps: 333 }, 500)).toBe(22500) // 22.732,6 → 22.500
    expect(adjustPrice(22000, { kieu: 'SO_TIEN', vnd: 1050 }, 100)).toBe(23100) // 23.050 → 23.100
    expect(adjustPrice(22000, { kieu: 'SO_TIEN', vnd: -30000 }, 100)).toBe(100)
    expect(adjustPrice(300, { kieu: 'PHAN_TRAM', bps: -9000 }, 100)).toBe(100)
    expect(() => adjustPrice(22000, { kieu: 'PHAN_TRAM', bps: -10000 }, 100)).toThrow()
    expect(() => adjustPrice(22000, { kieu: 'PHAN_TRAM', bps: 1.5 }, 100)).toThrow()
    expect(() => adjustPrice(22000, { kieu: 'SO_TIEN', vnd: 10.5 }, 100)).toThrow()
    expect(() => adjustPrice(22000, { kieu: 'SO_TIEN', vnd: 100 }, 0)).toThrow()
  })
})
