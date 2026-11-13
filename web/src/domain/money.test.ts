import { describe, expect, it } from 'vitest'
import {
  compareDecimal,
  fractionDigits,
  groupThousandsVi,
  isIntegerDecimal,
  isPositiveDecimal,
  parseDecimal,
} from './decimal.ts'
import { assertVnd, formatVnd, isVnd, lineAmount, roundHalfUpVnd } from './money.ts'

const NBSP = '\u00A0'

describe('decimal', () => {
  it('phân tích chuỗi thập phân thành BigInt + scale', () => {
    expect(parseDecimal('1.250')).toEqual({ units: 1250n, scale: 3 })
    expect(parseDecimal('-0.5')).toEqual({ units: -5n, scale: 1 })
    expect(parseDecimal('49')).toEqual({ units: 49n, scale: 0 })
  })
  it('từ chối chuỗi không phải số', () => {
    for (const bad of ['', '1,5', '1.', '.5', 'abc', '1e3', ' 1']) {
      expect(() => parseDecimal(bad)).toThrow()
    }
  })
  it('đếm chữ số thập phân có nghĩa & so sánh không sai số', () => {
    expect(fractionDigits('1.2500')).toBe(2)
    expect(isIntegerDecimal('49.000')).toBe(true)
    expect(compareDecimal('0.1', '0.10')).toBe(0)
    expect(compareDecimal('2.5', '10')).toBe(-1)
    expect(compareDecimal('-1', '-2')).toBe(1)
    expect(isPositiveDecimal('0.001')).toBe(true)
    expect(isPositiveDecimal('0')).toBe(false)
  })
  it('nhóm nghìn bằng dấu chấm', () => {
    expect(groupThousandsVi('1225000')).toBe('1.225.000')
    expect(groupThousandsVi('100')).toBe('100')
  })
})

describe('money', () => {
  it('định dạng VND kiểu Việt Nam', () => {
    expect(formatVnd(1225000)).toBe(`1.225.000${NBSP}₫`)
    expect(formatVnd(0)).toBe(`0${NBSP}₫`)
    expect(formatVnd(-50000)).toBe(`-50.000${NBSP}₫`)
    expect(formatVnd(12000, { symbol: false })).toBe('12.000')
  })
  it('chặn tiền không phải số nguyên', () => {
    expect(isVnd(12000.5)).toBe(false)
    expect(isVnd(Number.NaN)).toBe(false)
    expect(() => formatVnd(12000.5)).toThrow(/số nguyên VND/)
    expect(() => assertVnd(Number.MAX_SAFE_INTEGER + 2)).toThrow()
  })
  it('làm tròn 0,5 ra xa số 0', () => {
    expect(roundHalfUpVnd(2.5)).toBe(3)
    expect(roundHalfUpVnd(2.4999)).toBe(2)
    expect(roundHalfUpVnd(-2.5)).toBe(-3)
    expect(roundHalfUpVnd(-0.4)).toBe(0)
    expect(() => roundHalfUpVnd(Number.POSITIVE_INFINITY)).toThrow()
  })
  it('thành tiền = số lượng × đơn giá, chính xác tuyệt đối', () => {
    expect(lineAmount('2', 12000)).toBe(24000)
    expect(lineAmount('0.375', 32000)).toBe(12000)
    expect(lineAmount('1.333', 50000)).toBe(66650)
    expect(lineAmount('0.0005', 1000)).toBe(1) // 0,5 đ → làm tròn lên
    expect(lineAmount('0.0004', 1000)).toBe(0)
    expect(lineAmount('0.3333', 3)).toBe(1) // 0,9999 đ
    expect(lineAmount('-1.5', 1000)).toBe(-1500)
    expect(() => lineAmount('1', 10.5)).toThrow(/Đơn giá/)
  })
})
