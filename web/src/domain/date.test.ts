import { describe, expect, it } from 'vitest'
import {
  addDays,
  businessNow,
  endOfBusinessDay,
  isOlderThanHours,
  vnTimeOfDay,
  vnWeekday,
  businessDate,
  diffDays,
  formatInstant,
  formatLocalDate,
  isValidLocalDate,
  startOfBusinessDay,
  todayVN,
} from './date.ts'

describe('ngày nghiệp vụ theo giờ Việt Nam (UTC+7)', () => {
  it('ranh giới nửa đêm giờ VN', () => {
    expect(businessDate('2026-11-11T17:00:00.000Z')).toBe('2026-11-12') // 00:00 ngày 12 giờ VN
    expect(businessDate('2026-11-11T16:59:59.999Z')).toBe('2026-11-11') // 23:59:59 ngày 11 giờ VN
    expect(businessDate(new Date('2027-03-02T19:00:00Z'))).toBe('2027-03-03') // ca HSD bị đọc lệch ở DB cũ
  })
  it('00:00 giờ VN của một ngày', () => {
    expect(startOfBusinessDay('2026-11-12')).toBe('2026-11-11T17:00:00.000Z')
    expect(businessDate(startOfBusinessDay('2026-01-01'))).toBe('2026-01-01')
  })
  it('hôm nay: theo đồng hồ hoặc ngày demo cấu hình', () => {
    expect(todayVN(new Date('2026-11-12T20:00:00Z'))).toBe('2026-11-13')
    expect(todayVN(new Date('2026-11-12T20:00:00Z'), '2026-11-12')).toBe('2026-11-12')
    expect(todayVN(new Date('2026-11-12T20:00:00Z'), '')).toBe('2026-11-13')
    expect(() => todayVN(new Date(), '12/11/2026')).toThrow()
  })
  it('định dạng hiển thị', () => {
    expect(formatLocalDate('2027-03-03')).toBe('03/03/2027')
    expect(formatInstant('2026-11-11T17:00:00.000Z')).toBe('12/11/2026 00:00')
    expect(formatInstant('2026-11-12T08:05:00Z')).toBe('12/11/2026 15:05')
    expect(() => formatInstant('không phải ngày')).toThrow()
  })
  it('cộng/trừ ngày qua tháng, năm, năm nhuận', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2026-11-12', -12)).toBe('2026-10-31')
    expect(() => addDays('2026-11-12', 1.5)).toThrow()
    expect(diffDays('2026-11-19', '2026-11-12')).toBe(7)
    expect(diffDays('2026-11-01', '2026-11-12')).toBe(-11)
  })
  it('kiểm tra ngày có thật trên lịch', () => {
    expect(isValidLocalDate('2028-02-29')).toBe(true)
    expect(isValidLocalDate('2026-02-29')).toBe(false)
    expect(isValidLocalDate('2026-13-01')).toBe(false)
    expect(isValidLocalDate('2026-1-01')).toBe(false)
    expect(() => formatLocalDate('2026-02-30')).toThrow()
  })
})

describe('isOlderThanHours', () => {
  it('so với ngưỡng giờ (cảnh báo dữ liệu AI cũ hơn 36 giờ)', () => {
    const now = new Date('2026-11-13T12:00:00.000Z')
    expect(isOlderThanHours('2026-11-12T00:00:00.000Z', now, 36)).toBe(false) // đúng 36 giờ: chưa cũ
    expect(isOlderThanHours('2026-11-11T23:59:59.000Z', now, 36)).toBe(true)
    expect(() => isOlderThanHours('khong-phai-ngay', now, 36)).toThrow()
  })
})

describe('ranh giới ngày, thứ, giờ theo giờ VN (khuyến mại)', () => {
  it('KM "từ 15/01 đến 15/01" = 2025-01-14T17:00Z → 2025-01-15T16:59:59.999Z', () => {
    expect(startOfBusinessDay('2025-01-15')).toBe('2025-01-14T17:00:00.000Z')
    expect(endOfBusinessDay('2025-01-15')).toBe('2025-01-15T16:59:59.999Z')
  })
  it('thứ & giờ theo giờ VN, không theo UTC', () => {
    // 2026-11-15T17:30Z = 00:30 Thứ Hai 16/11 giờ VN (UTC vẫn là Chủ nhật)
    expect(vnWeekday('2026-11-15T17:30:00.000Z')).toBe(1)
    expect(vnWeekday('2026-11-15T16:30:00.000Z')).toBe(7)
    expect(vnTimeOfDay('2026-11-15T17:30:00.000Z')).toBe('00:30')
  })
  it('businessNow: dời sang ngày demo, giữ giờ trong ngày', () => {
    const real = new Date('2026-11-20T03:15:00.000Z') // 10:15 ngày 20/11 giờ VN
    expect(businessNow(real)).toBe(real.toISOString())
    expect(businessNow(real, '2026-11-12')).toBe('2026-11-12T03:15:00.000Z')
  })
})
