/**
 * Hóa đơn BÁN LÚC MẤT MẠNG gửi lên khi có mạng lại (Phase 5 · B6 — chủ dự án chốt 17/11/2026):
 * - giá kiểm theo lịch sử giá TẠI THỜI ĐIỂM BÁN (giá đổi sau lúc bán vẫn nhận; giá không từng hiệu lực → 409);
 * - thiếu tồn khi gửi → tự lập phiếu kiểm kho cân bằng (kiểm kê thừa) rồi ghi hóa đơn, kèm cảnh báo cần kiểm kho;
 * - thời điểm bán phải nằm trong ca đang mở, không ở tương lai, không quá 24 giờ;
 * - gửi lại cùng idempotencyKey → hóa đơn cũ, không kiểm kê lần nữa.
 * Sau mỗi ca kiểm lại toàn bộ bất biến sổ kho / hóa đơn / sổ quỹ (src/test/invariants.ts).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiSend } from '../api/client.ts'
import type { CaLamViec, HoaDon, HoaDonBody, ItemResponse } from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { assertInvariants } from '../test/invariants.ts'
import { collection } from './db.ts'

afterEach(() => resetDemoSession())

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect(err).toMatchObject({ status, code })
  return err as ApiError
}

let keySeq = 0
const key = () => `offline-${Date.now()}-${++keySeq}`
const openShift = () =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 500_000, ghiChu: null }).then(
    (r) => r.data,
  )
const body = (
  thoiDiemBan: string | null,
  soLuong: string,
  donGia: number,
  extra: Partial<HoaDonBody> = {},
): HoaDonBody => ({
  idempotencyKey: key(),
  maKhachHang: null,
  chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong, donGia, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: donGia * Number(soLuong), maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  banOffline: true,
  thoiDiemBan,
  ...extra,
})
const send = (b: HoaDonBody) => apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', b).then((r) => r.data)
const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('Bán offline — giá lúc bán', () => {
  it('giá đổi SAU lúc bán: hóa đơn offline giữ giá cũ được nhận; bán thường giá cũ bị từ chối', async () => {
    const ca = await openShift()
    const luc = ca.thoiDiemMo // bán ngay khi mở ca, rồi mất mạng
    await wait(5)
    await apiSend('PATCH', '/bang-gia', { thayDoi: [{ maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 23_000 }] })

    // Bán thường với giá cũ → POS phải cập nhật giá
    await expectError(send(body(null, '1', 22_000, { banOffline: undefined })), 409, 'GIA_DA_THAY_DOI')
    // Offline: giá mới không phải giá lúc bán; giá chưa từng có → từ chối, chờ quản lý xử lý
    const e = await expectError(send(body(luc, '1', 23_000)), 409, 'GIA_KHONG_KHOP_LUC_BAN')
    expect(e.details).toEqual({ giaMoi: [{ dong: 1, donGiaMoi: 22_000 }] })
    await expectError(send(body(luc, '1', 21_000)), 409, 'GIA_KHONG_KHOP_LUC_BAN')

    const hd = await send(body(luc, '2', 22_000))
    expect(hd).toMatchObject({
      thoiDiemBan: luc,
      ngayNghiepVu: '2026-11-13',
      tongThanhToan: 44_000,
      banOffline: true,
    })
    expect(hd.canhBao).toBeUndefined()
    const [doc] = (await collection('Hoa_don')).filter((h) => h.maHoaDon === hd.maHoaDon)
    expect(doc?.banOffline).toBe(true)
    // Sổ quỹ / sổ kho ghi theo ngày bán; nhật ký ghi lúc gửi
    const thu = (await collection('So_quy')).filter((p) => p.maChungTuLienQuan === hd.maHoaDon)
    expect(thu.map((p) => p.thoiDiem)).toEqual([luc])
    const log = (await collection('Audit_log')).filter((a) => a.hanhDong === 'GHI_HOA_DON_OFFLINE')
    expect(log.map((a) => a.doiTuong.ma)).toEqual([hd.maHoaDon])
    await assertInvariants()
  })
})

describe('Bán offline — thiếu tồn khi gửi', () => {
  it('tự kiểm kê thừa phần thiếu rồi ghi hóa đơn; gửi lại không kiểm kê lần nữa', async () => {
    const ca = await openShift()
    const luc = shift(ca.thoiDiemMo, 1000)
    // SP000001 còn 61 gói bán được (api-sales: 62 → thiếu) — máy POS offline đã bán 62
    const b = body(luc, '62', 22_000)
    const hd = await send(b)
    expect(hd.banOffline).toBe(true)
    expect(hd.canhBao).toHaveLength(1)
    expect(hd.canhBao?.[0]).toMatch(/thiếu 1 khi gửi hóa đơn offline — đã tự ghi phiếu kiểm kho KK\d{6}/)
    const kk = await collection('Phieu_kiem_kho')
    expect(kk).toHaveLength(1)
    expect(kk[0]).toMatchObject({ trangThai: 'DA_CAN_BANG' })
    expect(kk[0]?.ghiChu).toMatch(/Tự động khi gửi hóa đơn bán offline: thiếu 1/)
    const sold = hd.chiTiet[0]?.lo.reduce((s, l) => s + Number(l.soLuongQuyDoi), 0)
    expect(sold).toBe(62)
    await assertInvariants()

    const again = await send(b)
    expect(again.maHoaDon).toBe(hd.maHoaDon)
    expect(await collection('Phieu_kiem_kho')).toHaveLength(1)
    expect((await collection('Hoa_don')).filter((h) => h.idempotencyKey === b.idempotencyKey)).toHaveLength(1)
    await assertInvariants()
  })

  it('không còn lô nào còn hạn để ghi kiểm kê → 409, không ghi gì', async () => {
    const ca = await openShift()
    const sp3 = (await collection('San_pham')).find((s) => s.maSKU === 'SP000003')!
    const b = body(shift(ca.thoiDiemMo, 1000), '1', sp3.giaBan, {
      chiTiet: [
        {
          maSKU: 'SP000003',
          maDonVi: sp3.maDonVi,
          soLuong: '1',
          donGia: sp3.giaBan,
          giamGiaDong: 0,
          lo: null,
        },
      ],
    })
    await expectError(send(b), 409, 'TON_KHO_KHONG_DU')
    expect(await collection('Phieu_kiem_kho')).toHaveLength(0)
    expect(await collection('Hoa_don')).toHaveLength(0)
  })
})

describe('Bán offline — thời điểm bán', () => {
  it('thiếu, ở tương lai, trước lúc mở ca hoặc quá 24 giờ → 400', async () => {
    const ca = await openShift()
    const t = ca.thoiDiemMo
    await expectError(send(body(null, '1', 22_000)), 400, 'THOI_DIEM_BAN_KHONG_HOP_LE')
    await expectError(send(body('hôm qua', '1', 22_000)), 400, 'THOI_DIEM_BAN_KHONG_HOP_LE')
    await expectError(send(body(shift(t, 30 * 60_000), '1', 22_000)), 400, 'THOI_DIEM_BAN_KHONG_HOP_LE')
    await expectError(send(body(shift(t, -60 * 60_000), '1', 22_000)), 400, 'THOI_DIEM_BAN_KHONG_HOP_LE')
    await expectError(send(body(shift(t, -25 * 3_600_000), '1', 22_000)), 400, 'THOI_DIEM_BAN_KHONG_HOP_LE')
    expect(await collection('Hoa_don')).toHaveLength(0)
    // Lệch đồng hồ ≤ 5 phút được chấp nhận
    const hd = await send(body(shift(t, -2 * 60_000), '1', 22_000))
    expect(hd.thoiDiemBan).toBe(shift(t, -2 * 60_000))
    await assertInvariants()
  })
})
