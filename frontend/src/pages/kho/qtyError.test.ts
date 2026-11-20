import { describe, expect, it } from 'vitest'
import { qtyError } from './docRules.ts'

const LON = { choPhepSoLe: false, soChuSoThapPhan: 0, tenDonVi: 'Lon' }
const KG = { choPhepSoLe: true, soChuSoThapPhan: 3, tenDonVi: 'Kilogram' }

describe('lỗi số lượng trên dòng chứng từ', () => {
  it('bắt buộc nhập, ≥ 0 hoặc > 0, đúng quy tắc số lẻ, không vượt giới hạn', () => {
    expect(qtyError(undefined, LON, { allowZero: true })).toBe('Chưa nhập')
    expect(qtyError('abc', LON, { allowZero: true })).toBe('Không phải số')
    expect(qtyError('0', LON, { allowZero: true })).toBeNull()
    expect(qtyError('0', LON, { allowZero: false })).toBe('Phải > 0')
    expect(qtyError('-1', LON, { allowZero: true })).toBe('Phải ≥ 0')
    expect(qtyError('1.5', LON, { allowZero: true })).toBe('Lon không cho số lẻ')
    expect(qtyError('1.2345', KG, { allowZero: true })).toBe('Tối đa 3 chữ số thập phân')
    expect(qtyError('1.25', KG, { allowZero: false, max: '1.2', maxLabel: 'Lô chỉ còn' })).toBe(
      'Lô chỉ còn (1.2)',
    )
    expect(qtyError('1.2', KG, { allowZero: false, max: '1.2' })).toBeNull()
  })
})
