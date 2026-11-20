/**
 * Đối soát chuyển khoản từ sao kê (DMC-28) trên MongoDB: xem trước, ghi, tình trạng, tải lại không ghi trùng — backend
 * trả giống hệt bản demo; index khóa dòng sao kê / mỗi phiếu một dòng; Date / số nguyên đúng kiểu.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { businessDate, businessNow } from '../../frontend/src/domain/date.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_doi_soat_ck', { demoCustomers: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const today = () => businessDate(businessNow(new Date(), process.env.VITE_DEMO_TODAY))
const dong = (hang: number, soTien: number, noiDung: string, ref: string) => ({
  hang,
  ngay: today(),
  thoiDiem: `${today()}T03:00:00.000Z`,
  soTien,
  noiDung,
  maThamChieu: ref,
})

describe('Đối soát chuyển khoản — backend như bản demo', () => {
  it('bán chuyển khoản → xem trước → ghi → tình trạng → tải lại', async () => {
    await t.same('POST', '/ca-lam-viec', 'QUAN_LY', { tienDauCa: 0, ghiChu: null })
    await t.same('POST', '/hoa-don', 'QUAN_LY', {
      idempotencyKey: '1a2b3c4d-0000-4000-8000-0000000000aa',
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien: 22_000, maGiaoDich: 'RSM 1A2B3C4D' }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      maKhachHang: null,
    })
    const sk = [dong(3, 22_000, 'CK RSM 1A2B3C4D', 'FT01'), dong(4, 70_000, 'chuyen nham', 'FT02')]
    const k = await t.same('POST', '/doi-soat-chuyen-khoan/kiem-tra', 'QUAN_LY', { dong: sk })
    expect(k.status).toBe(200)
    await t.same('POST', '/doi-soat-chuyen-khoan/kiem-tra', 'THU_NGAN', { dong: sk }) // 403 như nhau
    const ghi = await t.same('POST', '/doi-soat-chuyen-khoan', 'QUAN_LY', {
      tenFile: 'saoke.xlsx',
      dong: [
        { ...sk[0], quyetDinh: 'KHOP', maPhieu: null, ghiChu: null },
        { ...sk[1], quyetDinh: 'KHONG_KHOP', maPhieu: null, ghiChu: 'Chuyển nhầm' },
      ],
    })
    expect(ghi.status).toBe(201)
    await t.same('GET', `/doi-soat-chuyen-khoan?tuNgay=${today()}&denNgay=${today()}`, 'QUAN_LY')
    await t.same('GET', '/doi-soat-chuyen-khoan/nhac-viec', 'CHU_CUA_HANG')
    expect(
      (
        await t.same('POST', '/doi-soat-chuyen-khoan', 'QUAN_LY', {
          tenFile: 'saoke.xlsx',
          dong: sk.map((x) => ({ ...x, quyetDinh: 'KHOP', maPhieu: null, ghiChu: null })),
        })
      ).status,
    ).toBe(409) // đã đối soát hết
  })

  it('MongoDB: Date, index khóa dòng + mỗi phiếu một dòng', async () => {
    const docs = await be.db.collection('Doi_soat_chuyen_khoan').find().sort({ soTien: 1 }).toArray()
    expect(docs.map((d) => [d.ketQua, d.maPhieu, d.maChungTu])).toEqual([
      ['KHOP', 'PT000001', 'HD000001'],
      ['KHONG_KHOP', null, null],
    ])
    expect(docs[0]?.thoiDiemGiaoDich).toBeInstanceOf(Date)
    expect(docs[0]?.thoiDiemTao).toBeInstanceOf(Date)
    const idx = await be.db.collection('Doi_soat_chuyen_khoan').indexes()
    expect(idx.find((i) => i.name === 'mot_dong_moi_phieu')?.unique).toBe(true)
    expect(idx.find((i) => JSON.stringify(i.key) === '{"khoaGiaoDich":1}')?.unique).toBe(true)
    await expect(
      be.db
        .collection('Doi_soat_chuyen_khoan')
        .insertOne({ ...docs[0], _id: undefined, khoaGiaoDich: 'khac-khoa-0001' }),
    ).rejects.toThrow(/duplicate key/)
  })
})
