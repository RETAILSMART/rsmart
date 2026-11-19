/**
 * Hàng combo (DMC-27) trên MongoDB: khai báo, bán (trừ kho thành phần), trả nguyên bộ, hủy hóa đơn, đặt combo — backend
 * trả giống hệt bản demo; đối soát kho + bán hàng khớp; số lượng lồng trong thành phần lưu Decimal128.
 */
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { doiSoatBanHang, doiSoatKho } from '../src/doiSoat.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_combo', { demoCustomers: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const combo = {
  tenSanPham: 'Combo 2 trà bí đao + 1 bánh (thử)',
  maVach: null,
  maVachPhu: [],
  maPLU: null,
  maDanhMuc: 'DM_SNACK',
  maThuongHieu: null,
  maDonVi: 'BO_SP',
  donViQuyDoi: [],
  giaBan: 45_000,
  giaVonThamKhao: 0,
  quyCach: null,
  theoDoiHanSuDung: false,
  deHong: false,
  dieuKienBaoQuan: 'THUONG',
  soNgayCanhBaoHSD: null,
  thueSuatGTGT: null,
  moTa: null,
  dangKinhDoanh: true,
  mucTonToiThieu: null,
  mucTonToiDa: null,
  thanhPhanCombo: [
    { maSKU: 'SP000351', soLuong: '2' },
    { maSKU: 'SP000001', soLuong: '1' },
  ],
}
const hoaDon = (key: string, maSKU: string, soLuong: string, extra: object = {}) => ({
  idempotencyKey: key,
  chiTiet: [{ maSKU, maDonVi: 'BO_SP', soLuong, donGia: 45_000, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 45_000 * Number(soLuong), maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang: null,
  ...extra,
})

describe('Combo — backend như bản demo', () => {
  it('khai báo, bán, trả nguyên bộ, hủy hóa đơn, đặt combo', async () => {
    const c = await t.same('POST', '/san-pham', 'CHU_CUA_HANG', combo)
    expect(c.status).toBe(201)
    const ma = (c.body as { data: { maSKU: string } }).data.maSKU
    await t.same('GET', `/san-pham/${ma}`, 'THU_NGAN')
    await t.same('POST', '/ca-lam-viec', 'QUAN_LY', { tienDauCa: 0, ghiChu: null })
    expect((await t.same('POST', '/hoa-don', 'QUAN_LY', hoaDon('cb-be-0001', ma, '2'))).status).toBe(201)
    expect(
      (
        await t.same('POST', '/tra-hang', 'QUAN_LY', {
          idempotencyKey: 'cb-be-0002',
          maHoaDonGoc: 'HD000001',
          chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
          phuongThucHoan: 'TIEN_MAT',
          ghiChu: null,
        })
      ).status,
    ).toBe(201)
    expect((await t.same('POST', '/hoa-don', 'QUAN_LY', hoaDon('cb-be-0003', ma, '1'))).status).toBe(201)
    expect((await t.same('POST', '/hoa-don/HD000002/huy', 'QUAN_LY', { lyDo: 'Thử hủy' })).status).toBe(200)
    expect(
      (
        await t.same('POST', '/dat-hang', 'QUAN_LY', {
          idempotencyKey: 'cb-be-0004',
          maKhachHang: 'KH000001',
          chiTiet: [{ maSKU: ma, maDonVi: 'BO_SP', soLuong: '1', giamGiaDong: 0 }],
          tienCoc: 0,
          phuongThucCoc: null,
          ngayHenGiao: null,
          ghiChu: null,
        })
      ).status,
    ).toBe(201)
    await t.same('GET', '/san-pham/SP000351', 'QUAN_LY')
    await t.same('GET', `/san-pham/${ma}`, 'QUAN_LY')
  })

  it('đối soát khớp; Decimal128 trong thành phần', async () => {
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([])
    const sp = await be.db.collection('San_pham').findOne({ loaiHang: 'COMBO' })
    expect(sp?.thanhPhanCombo[0].soLuong).toBeInstanceOf(Decimal128)
    const h = await be.db.collection('Hoa_don').findOne({ maHoaDon: 'HD000001' })
    expect(h?.chiTiet[0].lo).toEqual([])
    expect(h?.chiTiet[0].thanhPhan[0].soLuongQuyDoi).toBeInstanceOf(Decimal128)
    expect(h?.chiTiet[0].thanhPhan[0].lo[0].soLuongQuyDoi).toBeInstanceOf(Decimal128)
    const th = await be.db.collection('Tra_hang').findOne({ maTraHang: 'TH000001' })
    expect(th?.chiTiet[0].thanhPhan.map((p: { maSKU: string }) => p.maSKU)).toEqual(['SP000351', 'SP000001'])
    const d = await be.db.collection('Dat_hang').findOne({ maDatHang: 'DH000001' })
    expect(d?.chiTiet[0].thanhPhan[0].soLuongQuyDoi).toBeInstanceOf(Decimal128)
    const ton = await be.db.collection('Ton_kho').findOne({ maSKU: 'SP000351' })
    expect(ton?.soLuongDaGiuCho.toString()).toBe('2')
  })
})
