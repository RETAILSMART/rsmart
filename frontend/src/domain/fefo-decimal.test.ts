import { describe, expect, it } from 'vitest'
import {
  addDecimal,
  formatDecimal,
  isZeroDecimal,
  maxDecimal,
  minDecimal,
  mulDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from './decimal.ts'
import {
  type FefoLot,
  allocateFefo,
  availableQuantity,
  compareFefo,
  expiredQuantity,
  isLotExpired,
  isLotSellable,
  sellableLotsFefo,
  sellableQuantity,
} from './fefo.ts'
import { predictCartAllocation } from './fefo.ts'

describe('decimal — phép tính chính xác', () => {
  it('cộng/trừ không sai số dấu phẩy động', () => {
    expect(addDecimal('0.1', '0.2')).toBe('0.3') // 0.1 + 0.2 = 0.30000000000000004 với number
    expect(subDecimal('1.25', '0.250')).toBe('1')
    expect(subDecimal('2', '3.5')).toBe('-1.5')
    expect(sumDecimal(['1.333', '2.667', '10'])).toBe('14')
    expect(sumDecimal([])).toBe('0')
    expect(mulDecimal('1.25', '24')).toBe('30')
    expect(mulDecimal('0.375', '0.5')).toBe('0.1875')
    expect(mulDecimal('-2', '3.5')).toBe('-7')
  })

  it('chuẩn hóa, min/max, so sánh 0', () => {
    expect(normalizeDecimal('007.50')).toBe('7.5')
    expect(normalizeDecimal('-0.000')).toBe('0')
    expect(formatDecimal({ units: 5n, scale: 3 })).toBe('0.005')
    expect(formatDecimal({ units: -1250n, scale: 2 })).toBe('-12.5')
    expect(minDecimal('2.50', '10')).toBe('2.5')
    expect(maxDecimal('2.50', '10')).toBe('10')
    expect(isZeroDecimal('0.00')).toBe(true)
    expect(isZeroDecimal('0.01')).toBe(false)
  })
})

const RULES = { soNgayNgungBanTruocHSD: 0 }
const TODAY = '2026-11-12'
const lot = (
  maLoHang: string,
  hanSuDung: string | null,
  soLuongTon: string,
  extra: Partial<FefoLot> = {},
): FefoLot => ({
  maLoHang,
  hanSuDung,
  ngayNhap: '2026-10-01T03:00:00.000Z',
  soLuongTon,
  trangThai: 'HOAT_DONG',
  ...extra,
})

describe('FEFO — lô còn bán được', () => {
  it('lô hết hạn ngay trong ngày HSD (N = 0); N = 2 thì ngừng bán sớm 2 ngày', () => {
    expect(isLotExpired(lot('A', '2026-11-12', '5'), TODAY, RULES)).toBe(true)
    expect(isLotExpired(lot('A', '2026-11-13', '5'), TODAY, RULES)).toBe(false)
    expect(isLotExpired(lot('A', '2026-11-14', '5'), TODAY, { soNgayNgungBanTruocHSD: 2 })).toBe(true)
    expect(isLotExpired(lot('A', null, '5'), TODAY, RULES)).toBe(false)
  })

  it('loại lô hết hạn, lô hết hàng và lô tạm khóa', () => {
    expect(isLotSellable(lot('A', '2026-12-01', '5'), TODAY, RULES)).toBe(true)
    expect(isLotSellable(lot('A', '2026-11-12', '5'), TODAY, RULES)).toBe(false)
    expect(isLotSellable(lot('A', '2026-12-01', '0'), TODAY, RULES)).toBe(false)
    expect(isLotSellable(lot('A', '2026-12-01', '5', { trangThai: 'TAM_KHOA' }), TODAY, RULES)).toBe(false)
  })

  it('thứ tự: HSD tăng dần (không HSD xếp cuối) → ngày nhập → mã lô', () => {
    const lots = [
      lot('L5', null, '1'),
      lot('L4', '2027-01-01', '1', { ngayNhap: '2026-10-05T00:00:00.000Z' }),
      lot('L3', '2027-01-01', '1', { ngayNhap: '2026-10-02T00:00:00.000Z' }),
      lot('L2', '2026-12-01', '1'),
      lot('L1', '2027-01-01', '1', { ngayNhap: '2026-10-02T00:00:00.000Z' }),
      lot('L0', '2026-11-10', '9'), // đã hết hạn → bị loại
    ]
    expect(sellableLotsFefo(lots, TODAY, RULES).map((l) => l.maLoHang)).toEqual([
      'L2',
      'L1',
      'L3',
      'L4',
      'L5',
    ])
    expect(lots[0]?.maLoHang).toBe('L5') // không sửa mảng gốc
    expect(compareFefo(lot('X', null, '1'), lot('X', null, '1'))).toBe(0)
  })

  it('tồn bán được, tồn hết hạn, tồn khả dụng (trừ giữ chỗ, không âm)', () => {
    const lots = [lot('A', '2026-11-10', '4'), lot('B', '2026-12-01', '2.5'), lot('C', null, '1.25')]
    expect(sellableQuantity(lots, TODAY, RULES)).toBe('3.75')
    expect(expiredQuantity(lots, TODAY, RULES)).toBe('4')
    expect(availableQuantity(lots, '1', TODAY, RULES)).toBe('2.75')
    expect(availableQuantity(lots, '10', TODAY, RULES)).toBe('0')
  })
})

describe('FEFO — phân bổ số lượng xuất', () => {
  const lots = [lot('MOI', '2027-02-01', '10'), lot('CU', '2026-11-20', '3'), lot('HET', '2026-11-01', '50')]

  it('lấy lô HSD gần nhất trước, không bao giờ lấy lô hết hạn', () => {
    expect(allocateFefo(lots, '5', TODAY, RULES)).toEqual({
      phanBo: [
        { maLoHang: 'CU', soLuong: '3' },
        { maLoHang: 'MOI', soLuong: '2' },
      ],
      soLuongThieu: '0',
    })
  })

  it('đủ đúng một lô; số lẻ (KG) chính xác', () => {
    expect(allocateFefo(lots, '3', TODAY, RULES).phanBo).toEqual([{ maLoHang: 'CU', soLuong: '3' }])
    const kg = [lot('K1', '2026-11-14', '0.35'), lot('K2', '2026-11-15', '2')]
    expect(allocateFefo(kg, '1.2', TODAY, RULES)).toEqual({
      phanBo: [
        { maLoHang: 'K1', soLuong: '0.35' },
        { maLoHang: 'K2', soLuong: '0.85' },
      ],
      soLuongThieu: '0',
    })
  })

  it('thiếu hàng → báo phần thiếu (bán hàng phải từ chối, INV-09)', () => {
    expect(allocateFefo(lots, '20', TODAY, RULES).soLuongThieu).toBe('7')
    expect(allocateFefo(lots, '0', TODAY, RULES)).toEqual({ phanBo: [], soLuongThieu: '0' })
    expect(() => allocateFefo(lots, '-1', TODAY, RULES)).toThrow()
  })
})

describe('predictCartAllocation — dự đoán lô cho cả giỏ hàng (POS tính trước KM theo lô)', () => {
  const lots = [
    {
      maLoHang: 'A',
      hanSuDung: '2026-11-20',
      ngayNhap: '2026-10-01T00:00:00Z',
      soLuongTon: '3',
      trangThai: 'HOAT_DONG' as const,
    },
    {
      maLoHang: 'B',
      hanSuDung: '2026-12-20',
      ngayNhap: '2026-10-05T00:00:00Z',
      soLuongTon: '10',
      trangThai: 'HOAT_DONG' as const,
    },
  ]
  it('các dòng cùng SKU dùng chung tồn lô theo thứ tự; dòng chọn lô thủ công lấy đúng lô', () => {
    const r = predictCartAllocation(
      [
        { maSKU: 'S', soLuongQuyDoi: '2', maLoThuCong: null },
        { maSKU: 'S', soLuongQuyDoi: '4', maLoThuCong: null },
        { maSKU: 'S', soLuongQuyDoi: '1', maLoThuCong: 'B' },
        { maSKU: 'X', soLuongQuyDoi: '0', maLoThuCong: null },
      ],
      new Map([['S', lots]]),
      '2026-11-13',
      { soNgayNgungBanTruocHSD: 0 },
    )
    expect(r).toEqual([
      [{ maLoHang: 'A', soLuong: '2' }],
      [
        { maLoHang: 'A', soLuong: '1' },
        { maLoHang: 'B', soLuong: '3' },
      ],
      [{ maLoHang: 'B', soLuong: '1' }],
      [],
    ])
  })
})
