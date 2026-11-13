import { describe, expect, it } from 'vitest'
import {
  gs1CheckDigit,
  internalBarcode,
  internalUnitBarcode,
  isValidEan13,
  isValidSecondaryBarcode,
} from './barcode.ts'

describe('mã vạch', () => {
  it('số kiểm tra GS1 khớp mã thật và mã nội bộ trong seed', () => {
    expect(gs1CheckDigit('893460500105')).toBe(1) // 8934605001051 — đối chiếu hàm ean13() của build_seed.py
    expect(isValidEan13('8934605001051')).toBe(true)
    expect(isValidEan13('8934605001054')).toBe(false)
    expect(isValidEan13('893460500105')).toBe(false)
    expect(internalBarcode('SP000720')).toBe('2000000007205') // Bia Tiger trong seed
    expect(internalBarcode('SP000001')).toBe('2000000000015')
    expect(internalUnitBarcode('SP000580', 24)).toBe('2010005800244') // thùng Coca trong seed
  })

  it('mã phụ: 8–14 số; EAN-8/EAN-13/GTIN-14 phải đúng số kiểm tra', () => {
    expect(isValidSecondaryBarcode('96385074')).toBe(true) // EAN-8 hợp lệ
    expect(isValidSecondaryBarcode('96385075')).toBe(false)
    expect(isValidSecondaryBarcode('8934605001051')).toBe(true)
    expect(isValidSecondaryBarcode('123456789')).toBe(true) // 9 số: không có chuẩn số kiểm tra
    expect(isValidSecondaryBarcode('1234567')).toBe(false)
    expect(isValidSecondaryBarcode('12345678901234a')).toBe(false)
  })

  it('từ chối đầu vào sai', () => {
    expect(() => gs1CheckDigit('12a')).toThrow()
    expect(() => internalBarcode('SP_201')).toThrow()
    expect(() => internalUnitBarcode('SP000580', 1)).toThrow()
    expect(() => internalUnitBarcode('SP000580', 1000)).toThrow()
    expect(() => internalUnitBarcode('SP000580', 2.5)).toThrow()
  })
})
