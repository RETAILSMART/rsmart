/**
 * Đặt hàng giữ hàng (DMC-26) trên MongoDB: tạo đơn + cọc, bán lẻ không bán vào hàng đang giữ, lấy hàng ở POS trừ cọc,
 * hủy đơn hoàn cọc, nhắc việc — backend trả giống hệt bản demo; đối soát kho + bán hàng khớp (giữ chỗ = Σ đơn đang giữ,
 * phiếu cọc = tiền cọc, tiền mặt ca gồm cọc); document đúng kiểu BSON, có index DMC-26.
 */
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { businessDate, businessNow } from '../../frontend/src/domain/date.ts'
import { doiSoatBanHang, doiSoatKho } from '../src/doiSoat.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_dat_hang', { demoCustomers: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const SKU = 'SP000001'
const don = (key: string, soLuong: string, coc = 0, ngayHenGiao: string | null = null) => ({
  idempotencyKey: key,
  maKhachHang: 'KH000001',
  chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong, giamGiaDong: 0 }],
  tienCoc: coc,
  phuongThucCoc: coc ? 'TIEN_MAT' : null,
  ngayHenGiao,
  ghiChu: null,
})
const hoaDon = (key: string, soLuong: string, extra: object = {}) => ({
  idempotencyKey: key,
  chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong, donGia: 22_000, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000 * Number(soLuong), maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang: null,
  ...extra,
})

describe('Đặt hàng giữ hàng — backend như bản demo', () => {
  it('tạo đơn, chặn bán vào hàng đang giữ, lấy hàng trừ cọc, hủy hoàn cọc, nhắc việc', async () => {
    const sp = await t.same('GET', `/san-pham/${SKU}`, 'QUAN_LY')
    const coThe = Number(
      (sp.body as { data: { tonKho: { soLuongCoTheBan: string } } }).data.tonKho.soLuongCoTheBan,
    )
    await t.same('POST', '/ca-lam-viec', 'QUAN_LY', { tienDauCa: 0, ghiChu: null })
    const today = businessDate(businessNow(new Date(), process.env.VITE_DEMO_TODAY))
    expect(
      (
        await t.same(
          'POST',
          '/dat-hang',
          'QUAN_LY',
          don('dh-be-0001', String(coThe - 2), 30_000, `${today}T00:00:00+07:00`),
        )
      ).status,
    ).toBe(201)
    expect(
      (await t.same('POST', '/dat-hang', 'QUAN_LY', don('dh-be-0001', String(coThe - 2), 30_000))).status,
    ).toBe(200)
    expect((await t.same('POST', '/dat-hang', 'QUAN_LY', don('dh-be-0002', '3'))).status).toBe(409) // vượt tồn có thể giữ
    expect((await t.same('POST', '/hoa-don', 'QUAN_LY', hoaDon('hd-be-0001', '3'))).status).toBe(409) // hàng đang giữ
    expect((await t.same('POST', '/hoa-don', 'QUAN_LY', hoaDon('hd-be-0002', '1'))).status).toBe(201)
    await t.same('GET', '/dat-hang/nhac-viec', 'THU_NGAN')
    await t.same('GET', '/dat-hang', 'QUAN_LY')
    // Lấy hàng: đúng dòng của đơn, thu phần còn lại sau cọc
    const n = coThe - 2
    expect(
      (
        await t.same(
          'POST',
          '/hoa-don',
          'QUAN_LY',
          hoaDon('hd-be-0003', String(n), {
            maDatHang: 'DH000001',
            maKhachHang: 'KH000001',
            thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000 * n - 30_000, maGiaoDich: null }],
          }),
        )
      ).status,
    ).toBe(201)
    await t.same('GET', '/dat-hang/DH000001', 'QUAN_LY')
    // Đơn 2 có cọc → hủy hoàn cọc tiền mặt
    expect((await t.same('POST', '/dat-hang', 'THU_NGAN', don('dh-be-0003', '1', 10_000))).status).toBe(409) // thu ngân chưa mở ca
    await t.same('POST', '/ca-lam-viec', 'THU_NGAN', { tienDauCa: 0, ghiChu: null })
    expect((await t.same('POST', '/dat-hang', 'THU_NGAN', don('dh-be-0004', '1', 10_000))).status).toBe(201)
    expect(
      (await t.same('POST', '/dat-hang/DH000002/huy', 'THU_NGAN', { lyDo: 'Khách bỏ', xuLyCoc: 'GIU_COC' }))
        .status,
    ).toBe(403)
    expect((await t.same('POST', '/dat-hang/DH000002/huy', 'THU_NGAN', { lyDo: 'Khách đổi ý' })).status).toBe(
      200,
    )
    await t.same('GET', '/dat-hang?trangThai=DA_HUY', 'QUAN_LY')
    await t.same('GET', '/dat-hang/nhac-viec', 'QUAN_LY')
  })

  it('đối soát kho + bán hàng khớp (giữ chỗ, phiếu cọc, tiền mặt ca)', async () => {
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([])
    // Làm lệch giữ chỗ → đối soát phát hiện
    await be.db
      .collection('Ton_kho')
      .updateOne({ maSKU: SKU }, { $set: { soLuongDaGiuCho: Decimal128.fromString('5') } })
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([
      expect.objectContaining({ loai: 'GIU_CHO_LECH_DON_DAT', ma: SKU }),
    ])
    await be.db
      .collection('Ton_kho')
      .updateOne({ maSKU: SKU }, { $set: { soLuongDaGiuCho: Decimal128.fromString('0') } })
  })

  it('MongoDB: Decimal128 / Date, hóa đơn kênh đặt hàng trừ cọc, index DMC-26', async () => {
    const d = await be.db.collection('Dat_hang').findOne({ maDatHang: 'DH000001' })
    expect(d?.chiTiet[0].soLuong).toBeInstanceOf(Decimal128)
    expect(d?.ngayHenGiao).toBeInstanceOf(Date)
    expect(d).toMatchObject({ trangThai: 'HOAN_THANH', tienCoc: 30_000, phuongThucCoc: 'TIEN_MAT' })
    const h = await be.db.collection('Hoa_don').findOne({ maHoaDon: d?.maHoaDon })
    expect(h).toMatchObject({ kenhBan: 'DAT_HANG', maDatHang: 'DH000001', tienCocTru: 30_000 })
    const idx = (await be.db.collection('Dat_hang').indexes()).map((i) => JSON.stringify(i.key))
    expect(idx).toEqual(expect.arrayContaining(['{"idempotencyKey":1}', '{"trangThai":1,"ngayHenGiao":1}']))
    const coc = await be.db.collection('So_quy').find({ nhomThuChi: 'COC_DAT_HANG' }).toArray()
    expect(coc.map((p) => `${p.maChungTuLienQuan} ${p.loaiPhieu}`).sort()).toEqual([
      'DH000001 THU',
      'DH000002 CHI',
      'DH000002 THU',
    ])
  })
})
