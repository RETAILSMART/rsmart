/**
 * Khách hỏi mà hết hàng (chủ dự án chốt 18/11/2026) trên MongoDB: ghi từ POS, chống bấm lặp, kiểm dữ liệu, quyền, báo cáo,
 * ô Tổng quan — backend trả giống hệt bản demo. Document lưu đúng kiểu BSON (Decimal128, Date) và có index theo ngày (DMC-24).
 */
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, businessDate, businessNow } from '../../frontend/src/domain/date.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_khach_hoi')
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const body = (o: object) => ({ maSKU: null, moTaHangHoa: null, soLuongUocTinh: null, ...o })

describe('Khách hỏi mà hết hàng — backend như bản demo', () => {
  it('ghi, bấm lặp, kiểm dữ liệu, quyền', async () => {
    await t.same('POST', '/ca-lam-viec', 'THU_NGAN', { tienDauCa: 0, ghiChu: null })
    expect(
      (await t.same('POST', '/nhu-cau-bi-mat', 'THU_NGAN', body({ maSKU: 'SP000003', soLuongUocTinh: '2' })))
        .status,
    ).toBe(201)
    expect((await t.same('POST', '/nhu-cau-bi-mat', 'THU_NGAN', body({ maSKU: 'SP000003' }))).status).toBe(
      200,
    ) // bấm lặp
    expect(
      (await t.same('POST', '/nhu-cau-bi-mat', 'QUAN_LY', body({ moTaHangHoa: ' Pin  AAA ' }))).status,
    ).toBe(201)
    expect(
      (
        await t.same(
          'POST',
          '/nhu-cau-bi-mat',
          'THU_NGAN',
          body({ maSKU: 'SP000001', soLuongUocTinh: '1.5' }),
        )
      ).status,
    ).toBe(400)
    expect((await t.same('POST', '/nhu-cau-bi-mat', 'THU_NGAN', body({}))).status).toBe(400)
    expect((await t.same('POST', '/nhu-cau-bi-mat', 'THU_KHO', body({ maSKU: 'SP000001' }))).status).toBe(403)
    expect(t.history.filter((h) => h.includes('/nhu-cau-bi-mat'))).toHaveLength(6)
  })

  it('báo cáo theo khoảng ngày và ô Tổng quan', async () => {
    const today = businessDate(businessNow(new Date(), process.env.VITE_DEMO_TODAY))
    const r = await t.same(
      'GET',
      `/bao-cao/khach-hoi-het-hang?tuNgay=${addDays(today, -6)}&denNgay=${today}`,
      'QUAN_LY',
    )
    expect(r.body).toMatchObject({ data: { tongLan: 2, theoMatHang: [{ maSKU: 'SP000003', soLan: 1 }] } })
    await t.same('GET', '/bao-cao/khach-hoi-het-hang', 'THU_NGAN') // 403 như nhau
    const tq = await t.same('GET', '/bao-cao/tong-quan', 'CHU_CUA_HANG')
    expect((tq.body as { data: { khachHoiHetHang: { homNay: number } } }).data.khachHoiHetHang.homNay).toBe(2)
  })

  it('MongoDB: Decimal128 / Date, gắn ca, có index theo ngày (DMC-24)', async () => {
    const docs = await be.db.collection('Nhu_cau_bi_mat').find().sort({ thoiDiem: 1 }).toArray()
    expect(docs).toHaveLength(2)
    expect(docs[0]?.soLuongUocTinh).toBeInstanceOf(Decimal128)
    expect(docs[0]?.thoiDiem).toBeInstanceOf(Date)
    expect(docs[0]?.maCa).toMatch(/^CA\d{6}$/)
    expect(docs[1]).toMatchObject({ maSKU: null, moTaHangHoa: 'Pin AAA', maCa: null })
    const idx = await be.db.collection('Nhu_cau_bi_mat').indexes()
    expect(idx.some((i) => JSON.stringify(i.key) === JSON.stringify({ ngayNghiepVu: 1, thoiDiem: 1 }))).toBe(
      true,
    )
  })
})
