/**
 * Theo dõi chạy thử (DMC-25) trên MongoDB: hóa đơn mang thời gian bán qua validator thật, báo cáo chạy thử và sửa mục tiêu
 * trả giống hệt bản demo; mục tiêu lưu trong Cau_hinh, có nhật ký.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin

beforeAll(async () => {
  be = await startBackend('rsmart_test_chay_thu')
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const hoaDon = (key: string, thoiGianBanGiay: unknown) => ({
  idempotencyKey: `chay-thu-backend-${key}`,
  chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null }],
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000, maGiaoDich: null }],
  giamGiaHoaDon: 0,
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang: null,
  thoiGianBanGiay,
})

describe('Theo dõi chạy thử — backend như bản demo', () => {
  it('bán có đo thời gian → lưu int trên MongoDB; số sai → null; báo cáo giống hệt', async () => {
    await t.same('POST', '/ca-lam-viec', 'THU_NGAN', { tienDauCa: 0, ghiChu: null })
    expect((await t.same('POST', '/hoa-don', 'THU_NGAN', hoaDon('a', 9))).status).toBe(201)
    expect((await t.same('POST', '/hoa-don', 'THU_NGAN', hoaDon('b', 'x'))).status).toBe(201)
    const docs = await be.db
      .collection('Hoa_don')
      .find({ idempotencyKey: { $in: ['chay-thu-backend-a', 'chay-thu-backend-b'] } })
      .sort({ idempotencyKey: 1 })
      .toArray()
    expect(docs.map((d) => d.thoiGianBanGiay)).toEqual([9, null])
    const r = await t.same('GET', '/bao-cao/chay-thu', 'QUAN_LY')
    expect(r.status).toBe(200)
    const chiTieu = (r.body as { data: { chiTieu: Array<{ ma: string; giaTri: string }> } }).data.chiTieu
    expect(chiTieu.find((c) => c.ma === 'THOI_GIAN_BAN')?.giaTri).toBe('45 giây')
  })

  it('sửa mục tiêu: kiểm giới hạn, quyền, lưu Cau_hinh + nhật ký', async () => {
    const muc = {
      giayBan5Mon: 40,
      lechTonToiDaPhanTram: 2,
      tyLeMatHangCoGiaoDichPhanTram: 70,
      soNgayBanThatToiThieu: 14,
    }
    expect(
      (
        await t.same('PUT', '/cau-hinh/muc-tieu-chay-thu', 'CHU_CUA_HANG', {
          ...muc,
          soNgayBanThatToiThieu: 0,
        })
      ).status,
    ).toBe(400)
    expect((await t.same('PUT', '/cau-hinh/muc-tieu-chay-thu', 'QUAN_LY', muc)).status).toBe(403) // không có CAU_HINH_SUA
    expect((await t.same('PUT', '/cau-hinh/muc-tieu-chay-thu', 'CHU_CUA_HANG', muc)).status).toBe(200)
    expect((await be.db.collection('Cau_hinh').findOne({}))?.chayThu).toEqual(muc)
    expect(await be.db.collection('Audit_log').countDocuments({ hanhDong: 'DOI_MUC_TIEU_CHAY_THU' })).toBe(1)
    await t.same('GET', '/bao-cao/chay-thu', 'CHU_CUA_HANG')
  })
})
