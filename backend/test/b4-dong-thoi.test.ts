/**
 * B4 — bán hàng ĐỒNG THỜI trên MongoDB (giao dịch chỉ nạp document liên quan — phải vẫn an toàn):
 * POS gửi lại cùng một hóa đơn nhiều lần cùng lúc, hai quầy bán nốt số hàng cuối, hai lần trả cùng một dòng,
 * hủy hóa đơn đúng lúc đang trả hàng của chính hóa đơn đó.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatBanHang, doiSoatKho } from '../src/doiSoat.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let tn: string
let ql: string
let chu: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_b4_dong_thoi', { demoCustomers: true })
  tn = await login(be.app, 'thu_ngan_1')
  ql = await login(be.app, 'quan_ly')
  chu = await login(be.app, 'chu_cua_hang')
  for (const c of [tn, ql])
    expect(
      (
        await be.app.inject({
          method: 'POST',
          url: '/api/v1/ca-lam-viec',
          headers: { cookie: c },
          payload: { tienDauCa: 0, ghiChu: null },
        })
      ).statusCode,
    ).toBe(201)
})
afterAll(async () => be?.close())

const send = (url: string, cookie: string, payload: unknown) =>
  be.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie }, payload: payload as object })
const sale = (
  key: string,
  maSKU: string,
  maDonVi: string,
  soLuong: string,
  donGia: number,
  phuongThuc = 'TIEN_MAT',
) => {
  const total = Number(soLuong) * donGia
  return {
    idempotencyKey: key,
    chiTiet: [{ maSKU, maDonVi, soLuong, donGia, giamGiaDong: 0, lo: null }],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc, soTien: total, maGiaoDich: null }],
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
  }
}

describe('Bán hàng đồng thời', () => {
  it('POS gửi lại cùng một hóa đơn 4 lần cùng lúc → đúng 1 hóa đơn, mọi phản hồi trả cùng mã', async () => {
    const body = sale('pos-mat-mang-00000001', 'SP000001', 'GOI', '1', 22_000)
    const results = await Promise.all([1, 2, 3, 4].map(() => send('/hoa-don', tn, body)))
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 201])
    const codes = new Set(results.map((r) => r.json().data.maHoaDon as string))
    expect(codes.size).toBe(1)
    expect(await be.db.collection('Hoa_don').countDocuments({ idempotencyKey: body.idempotencyKey })).toBe(1)
    expect(await be.db.collection('The_kho').countDocuments({ maChungTu: [...codes][0] })).toBe(1)
  })

  it('hai quầy cùng bán nốt hàng cuối, tổng vượt tồn → một hóa đơn được ghi, không âm kho', async () => {
    // SP000007: một lô 5 bộ (380.000 ₫/bộ)
    const [a, b] = await Promise.all([
      send('/hoa-don', tn, sale('quay-1-cuoi-0000001', 'SP000007', 'BO_SP', '3', 380_000)),
      send('/hoa-don', ql, sale('quay-2-cuoi-0000001', 'SP000007', 'BO_SP', '3', 380_000)),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409])
    expect((a.statusCode === 409 ? a : b).json().error.code).toBe('TON_KHO_KHONG_DU')
    expect(String((await be.db.collection('Ton_kho').findOne({ maSKU: 'SP000007' }))?.soLuongTon)).toBe('2')
  })

  it('hai lần trả cùng một dòng (mỗi lần trả hết) cùng lúc → chỉ một phiếu trả', async () => {
    const hd = await send('/hoa-don', tn, sale('tra-doi-000000001', 'SP000001', 'GOI', '2', 22_000))
    const ma = hd.json().data.maHoaDon as string
    const tra = (key: string) => ({
      idempotencyKey: key,
      maHoaDonGoc: ma,
      chiTiet: [{ dong: 1, soLuong: '2', nhapLaiKho: true }],
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    })
    const [a, b] = await Promise.all([
      send('/tra-hang', tn, tra('tra-doi-a-0000001')),
      send('/tra-hang', ql, tra('tra-doi-b-0000001')),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400])
    expect(
      await be.db.collection('Tra_hang').countDocuments({ maHoaDonGoc: ma, trangThai: 'HOAN_THANH' }),
    ).toBe(1)
  })

  it('hủy hóa đơn đúng lúc đang trả hàng của nó → chỉ một thao tác thành công (không hoàn tiền hai lần)', async () => {
    for (let i = 0; i < 4; i++) {
      // Trả chuyển khoản, không nhập lại kho: phiếu trả không đụng tồn kho / tiền mặt trong ca
      const hd = await send(
        '/hoa-don',
        tn,
        sale(`huy-tra-${i}-00000001`, 'SP000001', 'GOI', '1', 22_000, 'CHUYEN_KHOAN'),
      )
      const ma = hd.json().data.maHoaDon as string
      const [cancel, ret] = await Promise.all([
        send(`/hoa-don/${ma}/huy`, chu, { lyDo: 'Khách đổi ý' }),
        send('/tra-hang', tn, {
          idempotencyKey: `huy-tra-${i}-tra-00001`,
          maHoaDonGoc: ma,
          chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: false }],
          phuongThucHoan: 'CHUYEN_KHOAN',
          ghiChu: null,
        }),
      ])
      const ok = [cancel.statusCode === 200, ret.statusCode === 201].filter(Boolean).length
      expect(ok, `lần ${i}: hủy ${cancel.statusCode} · trả ${ret.statusCode}`).toBe(1)
      const invoice = await be.db.collection('Hoa_don').findOne({ maHoaDon: ma })
      const returns = await be.db
        .collection('Tra_hang')
        .countDocuments({ maHoaDonGoc: ma, trangThai: 'HOAN_THANH' })
      expect(invoice?.trangThai === 'DA_HUY' ? returns : 1).toBe(
        invoice?.trangThai === 'DA_HUY' ? 0 : returns,
      )
    }
  })

  it('sau mọi thao tác đồng thời: bất biến hóa đơn / sổ quỹ / ca / sổ kho và đối soát đúng', async () => {
    await assertInvariants()
    await assertPurchaseInvariants()
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([])
  })
})
