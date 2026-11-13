import { describe, expect, it } from 'vitest'
import { daysUntilExpiry, expiryRulesForSku, expiryStatus } from './expiry.ts'
import { matchesQuery, normalizeVi } from './text.ts'
import { formatQuantity, isQuantityValidForUnit } from './uom.ts'

const RIENG = { choPhepSoLe: false, soChuSoThapPhan: 0 }
const KG = { choPhepSoLe: true, soChuSoThapPhan: 3 }

describe('số lượng theo đơn vị tính', () => {
  it('hiển thị kiểu Việt Nam, không dùng số thực', () => {
    expect(formatQuantity('49')).toBe('49')
    expect(formatQuantity('1250.500')).toBe('1.250,5')
    expect(formatQuantity('0.125')).toBe('0,125')
    expect(formatQuantity('1000000')).toBe('1.000.000')
    expect(formatQuantity('007')).toBe('7')
    expect(formatQuantity('-3')).toBe('-3')
    expect(formatQuantity('-0.000')).toBe('0')
  })
  it('đơn vị rời chỉ nhận số nguyên; KG tối đa 3 chữ số thập phân', () => {
    expect(isQuantityValidForUnit('2', RIENG)).toBe(true)
    expect(isQuantityValidForUnit('2.000', RIENG)).toBe(true)
    expect(isQuantityValidForUnit('1.5', RIENG)).toBe(false)
    expect(isQuantityValidForUnit('1.250', KG)).toBe(true)
    expect(isQuantityValidForUnit('1.2345', KG)).toBe(false)
    expect(() => isQuantityValidForUnit('1,5', KG)).toThrow()
  })
})

describe('trạng thái hạn sử dụng (DATA_MODEL §7)', () => {
  const rules = { soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 }
  const today = '2026-11-12'
  it('theo đúng ranh giới ngày', () => {
    expect(expiryStatus('2026-11-11', today, rules)).toBe('HET_HAN')
    expect(expiryStatus('2026-11-12', today, rules)).toBe('HET_HAN') // ngừng bán ngay trong ngày HSD
    expect(expiryStatus('2026-11-13', today, rules)).toBe('SAP_HET_HAN')
    expect(expiryStatus('2026-11-19', today, rules)).toBe('SAP_HET_HAN') // đúng hôm nay + 7
    expect(expiryStatus('2026-11-20', today, rules)).toBe('CON_HAN')
    expect(expiryStatus(null, today, rules)).toBe('KHONG_THEO_DOI')
  })
  it('ngừng bán trước HSD N ngày', () => {
    expect(expiryStatus('2026-11-13', today, { ...rules, soNgayNgungBanTruocHSD: 1 })).toBe('HET_HAN')
  })
  it('số ngày còn lại', () => {
    expect(daysUntilExpiry('2026-11-19', today)).toBe(7)
    expect(daysUntilExpiry('2026-11-10', today)).toBe(-2)
  })
})

describe('tìm kiếm tiếng Việt không dấu', () => {
  it('chuẩn hóa', () => {
    expect(normalizeVi('  Sữa Tươi   ĐÀ LẠT ')).toBe('sua tuoi da lat')
    expect(normalizeVi('Đậu hũ')).toBe('dau hu')
  })
  it('mọi từ khóa phải khớp', () => {
    expect(matchesQuery('Sữa tươi Vinamilk 100% có đường hộp 1L', 'sua tuoi')).toBe(true)
    expect(matchesQuery('Bia Tiger lon 330ml', 'tiger 330')).toBe(true)
    expect(matchesQuery('Bia Tiger lon 330ml', 'tiger chai')).toBe(false)
    expect(matchesQuery('bất kỳ', '   ')).toBe(true)
  })
})

describe('quy tắc HSD theo SKU', () => {
  it('số ngày cảnh báo riêng của SKU thay cấu hình chung; null → giữ cấu hình chung', () => {
    const chung = { soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 }
    expect(expiryRulesForSku(chung, null)).toBe(chung)
    expect(expiryRulesForSku(chung, 2)).toEqual({ soNgayCanhBaoHetHan: 2, soNgayNgungBanTruocHSD: 0 })
    expect(expiryStatus('2026-11-17', '2026-11-12', expiryRulesForSku(chung, 2))).toBe('CON_HAN')
    expect(expiryStatus('2026-11-17', '2026-11-12', chung)).toBe('SAP_HET_HAN')
  })
})
