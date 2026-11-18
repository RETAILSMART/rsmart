import { describe, expect, it } from 'vitest'
import { crc16, docTlv, noiDungChuyenKhoan, tenChuTaiKhoanChuan, vietQrPayload } from './vietqr.ts'

describe('VietQR động', () => {
  it('CRC-16/CCITT-FALSE: giá trị kiểm chuẩn "123456789" = 29B1', () => {
    expect(crc16('123456789')).toBe('29B1')
  })

  it('chuỗi EMVCo: phiên bản, QR động, người nhận NAPAS, VND, số tiền, VN, nội dung, CRC đúng', () => {
    const p = vietQrPayload({
      maNganHang: '970436',
      soTaiKhoan: '0123456789',
      soTien: 288000,
      noiDung: 'RSM 3f2a9c1b',
    })
    const t = docTlv(p)
    expect(t['00']).toBe('01')
    expect(t['01']).toBe('12')
    const nhan = docTlv(t['38'] as string)
    expect(nhan['00']).toBe('A000000727')
    expect(nhan['02']).toBe('QRIBFTTA')
    expect(docTlv(nhan['01'] as string)).toEqual({ '00': '970436', '01': '0123456789' })
    expect([t['53'], t['54'], t['58']]).toEqual(['704', '288000', 'VN'])
    expect(docTlv(t['62'] as string)['08']).toBe('RSM 3F2A9C1B')
    expect(p.slice(-8, -4)).toBe('6304')
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)))
  })

  it('nội dung: bỏ dấu, ký tự lạ, tối đa 25; tên chủ tài khoản in hoa không dấu', () => {
    expect(noiDungChuyenKhoan('Thanh toán hóa đơn #HD000123 — cửa hàng RSMart')).toBe(
      'THANH TOAN HOA DON HD0001',
    )
    expect(tenChuTaiKhoanChuan('  Nguyễn Văn Đức ')).toBe('NGUYEN VAN DUC')
  })

  it('từ chối dữ liệu sai: BIN, số tài khoản, số tiền', () => {
    const ok = { maNganHang: '970436', soTaiKhoan: '0123456789', soTien: 1000, noiDung: '' }
    expect(() => vietQrPayload({ ...ok, maNganHang: '97043' })).toThrow('BIN')
    expect(() => vietQrPayload({ ...ok, soTaiKhoan: '12-34' })).toThrow('Số tài khoản')
    expect(() => vietQrPayload({ ...ok, soTien: 0 })).toThrow('Số tiền')
    expect(() => vietQrPayload({ ...ok, soTien: 10.5 })).toThrow('Số tiền')
    expect(docTlv(vietQrPayload(ok))['62']).toBeUndefined() // không nội dung → bỏ trường 62
  })
})
