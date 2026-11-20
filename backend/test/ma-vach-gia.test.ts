/**
 * Mã vạch thật & giá bán từ file trên MongoDB: kiểm tra / ghi giống hệt bản demo, document qua validator thật
 * (maVachPhu, giaDaXacMinh, nguonGia, Lich_su_gia), POS tìm được mặt hàng theo mã vừa thêm.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gs1CheckDigit } from '../../frontend/src/domain/barcode.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_ma_vach_gia')
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const ma = '893456700021' + gs1CheckDigit('893456700021')
const d = (maHang: string, o: object = {}) => ({ maHang, maDonVi: null, maVach: null, giaBan: null, ...o })

describe('Mã vạch & giá từ file — backend như bản demo', () => {
  it('kiểm tra, ghi tất cả hoặc không, quyền, tìm theo mã mới', async () => {
    const loi = await t.same('POST', '/san-pham/ma-vach-gia/kiem-tra', 'CHU_CUA_HANG', {
      dong: [d('SP000001', { maVach: ma }), d('SP000002', { maVach: '123' })],
    })
    expect(loi.status).toBe(200)
    expect(
      (await t.same('POST', '/san-pham/ma-vach-gia', 'CHU_CUA_HANG', { dong: [d('SP999999')] })).status,
    ).toBe(400)
    expect(
      (await t.same('POST', '/san-pham/ma-vach-gia', 'THU_KHO', { dong: [d('SP000001', { maVach: ma })] }))
        .status,
    ).toBe(403)
    const ok = await t.same('POST', '/san-pham/ma-vach-gia', 'CHU_CUA_HANG', {
      dong: [d('SP000001', { maVach: ma, giaBan: 23_000 })],
    })
    expect(ok.status).toBe(200)
    const doc = await be.db.collection('San_pham').findOne({ maSKU: 'SP000001' })
    expect(doc).toMatchObject({ maVachPhu: [ma], giaBan: 23_000, giaDaXacMinh: true })
    expect(
      await be.db.collection('Lich_su_gia').countDocuments({ maSKU: 'SP000001', hieuLucDen: null }),
    ).toBe(1)
    await t.same('GET', `/san-pham?q=${ma}`, 'THU_NGAN')
  })
})
