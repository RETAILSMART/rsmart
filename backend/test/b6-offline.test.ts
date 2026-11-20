/**
 * B6 — hóa đơn BÁN LÚC MẤT MẠNG gửi lên khi có mạng lại, trên MongoDB (chủ dự án chốt 17/11/2026): giá theo lịch sử giá
 * lúc bán, thời điểm bán trong ca đang mở, thiếu tồn → tự kiểm kê thừa (phiếu kiểm kho + phiếu nhập kiểm kê thừa khi vượt
 * số đã nhập của lô) rồi ghi hóa đơn, gửi lại không ghi trùng. Chạy song song bản demo ↔ backend: mọi phản hồi giống
 * hệt (giao dịch phạm vi: lịch sử giá theo SKU, phiếu kiểm kho / phiếu nhập chỉ ghi thêm). Sau đó bất biến + đối soát.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { businessNow } from '../../frontend/src/domain/date.ts'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const TN = 'THU_NGAN'
const QL = 'QUAN_LY'
const CHU = 'CHU_CUA_HANG'

beforeAll(async () => {
  be = await startBackend('rsmart_test_b6_offline')
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const now = () => businessNow(new Date(), process.env.VITE_DEMO_TODAY)
const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const offline = (key: string, thoiDiemBan: string | null, soLuong: string, donGia: number) => ({
  idempotencyKey: key,
  maKhachHang: null,
  chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong, donGia, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: donGia * Number(soLuong), maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  banOffline: true,
  thoiDiemBan,
})

let luc = ''

describe('B6 — bán offline: backend trả đúng như bản demo', () => {
  it('giá lúc bán, thời điểm bán, thiếu tồn → tự kiểm kê, gửi lại', async () => {
    await t.same('POST', '/ca-lam-viec', TN, { tienDauCa: 500_000, ghiChu: null })
    luc = shift(now(), -1000) // bán ngay sau khi mở ca (≤ 5 phút lệch đồng hồ), rồi mất mạng
    await wait(10)
    await t.same('PATCH', '/bang-gia', QL, {
      thayDoi: [{ maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 23_000 }],
    })

    const a = await t.same('POST', '/hoa-don', TN, offline('pos-off-000001', luc, '2', 22_000))
    expect(a.body).toMatchObject({ data: { maHoaDon: 'HD000001', thoiDiemBan: luc, banOffline: true } })
    await t.same('POST', '/hoa-don', TN, offline('pos-off-000002', luc, '1', 23_000)) // không phải giá lúc bán
    await t.same('POST', '/hoa-don', TN, offline('pos-off-000003', shift(now(), 3_600_000), '1', 22_000)) // tương lai
    await t.same('POST', '/hoa-don', TN, offline('pos-off-000004', shift(luc, -3_600_000), '1', 22_000)) // trước ca

    // Còn 59 gói bán được (61 − 2) — máy POS đã bán 60 lúc mất mạng
    const b = await t.same('POST', '/hoa-don', TN, offline('pos-off-000005', luc, '60', 22_000))
    expect(b.body).toMatchObject({
      data: {
        maHoaDon: 'HD000002',
        banOffline: true,
        canhBao: [expect.stringMatching(/phiếu kiểm kho KK000001/)],
      },
    })
    const again = await t.same('POST', '/hoa-don', TN, offline('pos-off-000005', luc, '60', 22_000))
    expect(again.body).toMatchObject({ data: { maHoaDon: 'HD000002' } })
  })

  it('kịch bản đi đúng nhánh ở cả hai bên', () => {
    expect(t.history).toEqual([
      '201 POST /ca-lam-viec',
      '200 PATCH /bang-gia',
      '201 POST /hoa-don', // offline, giá lúc bán (cũ)
      '409 POST /hoa-don', // GIA_KHONG_KHOP_LUC_BAN
      '400 POST /hoa-don', // thời điểm ở tương lai
      '400 POST /hoa-don', // trước lúc mở ca
      '201 POST /hoa-don', // thiếu 1 → tự kiểm kê thừa
      '200 POST /hoa-don', // gửi lại → hóa đơn cũ
    ])
  })
})

describe('B6 — sau khi gửi hóa đơn offline: đọc giống hệt, dữ liệu nhất quán', () => {
  it.each([
    '/hoa-don',
    '/hoa-don/HD000002',
    '/phieu-kiem-kho',
    '/phieu-kiem-kho/KK000001',
    '/san-pham/SP000001',
    '/san-pham/SP000001/the-kho',
    '/so-quy',
    '/bao-cao/cuoi-ngay',
  ])('GET %s', async (path) => {
    await t.same('GET', path, CHU)
  })

  it('phiếu kiểm kho tự động đã cân bằng; sổ quỹ ghi theo lúc bán; bất biến và đối soát đúng', async () => {
    const kk = await be.db.collection('Phieu_kiem_kho').find().toArray()
    expect(kk).toHaveLength(1)
    expect(kk[0]).toMatchObject({ trangThai: 'DA_CAN_BANG' })
    const thu = await be.db.collection('So_quy').find({ maChungTuLienQuan: 'HD000001' }).toArray()
    expect(thu.map((p) => (p.thoiDiem as Date).toISOString())).toEqual([luc])
    await assertInvariants()
    await assertPurchaseInvariants()
    await t.onDemoData(async () => {
      await assertInvariants()
      await assertPurchaseInvariants()
    })
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([])
    expect((await doiSoatMuaHang(be.db)).chenhLech).toEqual([])
  })
})
