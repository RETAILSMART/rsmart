import { describe, expect, it } from 'vitest'
import { SCHEMAS, validateDoc } from './schemaValidator.ts'

describe('bộ kiểm $jsonSchema của MongoDB trong test', () => {
  it('nạp đủ schema của database/schema', () => {
    expect(SCHEMAS.size).toBeGreaterThanOrEqual(30)
    expect(SCHEMAS.has('Hoa_don')).toBe(true)
  })

  it('bắt đúng các vi phạm MongoDB sẽ từ chối', () => {
    const audit = SCHEMAS.get('Audit_log')
    if (!audit) throw new Error('thiếu schema')
    const ok = {
      _id: '6af6973437389cca1d6a9cfb',
      thoiDiem: '2026-11-13T04:51:00.436Z',
      maNguoiDung: 'ND001',
      hanhDong: 'DUYET_DE_XUAT_AI',
      doiTuong: { collection: 'AI_phan_hoi', ma: null },
      truoc: null,
      sau: { soDeXuat: 1 },
      diaChiIP: null,
      ghiChu: null,
    }
    expect(validateDoc(ok, audit)).toEqual([])
    expect(validateDoc({ ...ok, hanhDong: 'DUYET_DE_XUAT_AI04' }, audit)[0]).toMatch(/hanhDong.*không khớp/)
    expect(validateDoc({ ...ok, thoiDiem: '2026-11-13' }, audit)[0]).toMatch(/thoiDiem: cần date/)
    expect(validateDoc({ ...ok, la: 1 }, audit)[0]).toMatch(/\.la: field không có trong schema/)
    const { ghiChu: _g, ...thieu } = ok
    void _g
    expect(validateDoc(thieu, audit)[0]).toMatch(/ghiChu: thiếu field bắt buộc/)
  })
})
