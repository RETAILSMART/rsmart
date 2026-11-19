/**
 * Đặt hàng giữ hàng cho khách (DMC-26, chủ dự án chốt 19/11/2026): tạo đơn giữ hàng + cọc, không giữ vượt tồn, bán lẻ
 * không bán vào hàng đang giữ, lấy hàng ở POS (giá chốt, không KM, trừ cọc), hủy (hoàn / giữ cọc), hủy hóa đơn lấy hàng
 * → đơn quay về đang giữ, nhắc quá hẹn, quyền. Sau mỗi thao tác kiểm toàn bộ bất biến; mọi document kiểm theo schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  CaLamViec,
  DatHang,
  DatHangBody,
  DatHangListMeta,
  DatHangNhacViec,
  DatHangTomTat,
  HoaDon,
  HoaDonBody,
  ItemResponse,
  ListResponse,
  SanPhamChiTiet,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { subDecimal } from '../domain/decimal.ts'
import { assertInvariants } from '../test/invariants.ts'
import { collection } from './db.ts'
import { serverToday } from './handlers/http.ts'

afterEach(() => resetDemoSession())

let seq = 0
const key = () => `dh-test-${Date.now()}-${++seq}`
const KHACH = 'KH000001'
const SKU = 'SP000001' // Gói, 22.000 ₫

async function loi(p: Promise<unknown>, status: number, code: string): Promise<ApiError> {
  const e = await p.catch((x: unknown) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e).toMatchObject({ status, code })
  return e as ApiError
}

const moCa = () =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null }).then((r) => r.data)
const sp = (maSKU = SKU) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${maSKU}`).then((r) => r.data)
const datHang = (body: Partial<DatHangBody> = {}) =>
  apiSend<ItemResponse<DatHang>>('POST', '/dat-hang', {
    idempotencyKey: key(),
    maKhachHang: KHACH,
    chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '3', giamGiaDong: 0 }],
    tienCoc: 0,
    phuongThucCoc: null,
    ngayHenGiao: null,
    ghiChu: null,
    ...body,
  }).then((r) => r.data)
const ban = (body: Partial<HoaDonBody> & Pick<HoaDonBody, 'chiTiet' | 'thanhToan'>) =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', {
    idempotencyKey: key(),
    giamGiaHoaDon: 0,
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
    ...body,
  }).then((r) => r.data)
const tienMat = (soTien: number) => [{ phuongThuc: 'TIEN_MAT' as const, soTien, maGiaoDich: null }]
/** Dòng hóa đơn lấy hàng = đúng dòng của đơn. */
const dongCuaDon = (d: DatHang) =>
  d.chiTiet.map((l) => ({
    maSKU: l.maSKU,
    maDonVi: l.maDonVi,
    soLuong: l.soLuong,
    donGia: l.donGia,
    giamGiaDong: l.giamGiaDong,
    lo: null,
  }))

describe('Tạo đơn đặt — giữ hàng, cọc', () => {
  it('giữ hàng theo mặt hàng, giá hiện tại, cọc tiền mặt vào sổ quỹ + tiền mặt ca; gửi lại cùng khóa không tạo đơn mới', async () => {
    setDemoVaiTro('THU_NGAN')
    const ca = await moCa()
    const truoc = await sp()
    const k = key()
    const d = await datHang({
      idempotencyKey: k,
      tienCoc: 20_000,
      phuongThucCoc: 'TIEN_MAT',
      ghiChu: '  lấy chiều ',
    })
    expect(d).toMatchObject({
      maDatHang: 'DH000001',
      trangThai: 'DA_XAC_NHAN',
      maKhachHang: KHACH,
      tongTien: 66_000,
      tienCoc: 20_000,
      conLai: 46_000,
      phuongThucCoc: 'TIEN_MAT',
      ghiChu: 'lấy chiều',
      quaHen: false,
    })
    expect(d.chiTiet[0]).toMatchObject({
      donGia: 22_000,
      soLuongQuyDoi: '3',
      thanhTien: 66_000,
      tenDonVi: 'Gói',
    })
    expect(d.phieuCoc).toEqual([
      expect.objectContaining({ loaiPhieu: 'THU', soTien: 20_000, phuongThuc: 'TIEN_MAT' }),
    ])
    const sau = await sp()
    expect(sau.tonKho.soLuongDaGiuCho).toBe('3')
    expect(sau.tonKho.soLuongTon).toBe(truoc.tonKho.soLuongTon) // giữ chỗ không trừ tồn vật lý
    expect(sau.tonKho.soLuongCoTheBan).toBe(subDecimal(truoc.tonKho.soLuongCoTheBan, '3'))
    const caSau = (await collection('Ca_lam_viec')).find((c) => c.maCa === ca.maCa)
    expect(caSau?.tienMatThuTrongCa).toBe(20_000)

    const lai = await apiSend<ItemResponse<DatHang>>('POST', '/dat-hang', {
      idempotencyKey: k,
      maKhachHang: KHACH,
      chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '3', giamGiaDong: 0 }],
      tienCoc: 20_000,
      phuongThucCoc: 'TIEN_MAT',
      ngayHenGiao: null,
      ghiChu: null,
    })
    expect(lai.data.maDatHang).toBe('DH000001')
    expect(await collection('Dat_hang')).toHaveLength(1)
    expect((await collection('So_quy')).filter((q) => q.nhomThuChi === 'COC_DAT_HANG')).toHaveLength(1)
    await assertInvariants()
  })

  it('không giữ vượt tồn có thể bán; cọc > tổng, cọc thiếu phương thức, cọc khi chưa mở ca, ngày hẹn đã qua → lỗi', async () => {
    setDemoVaiTro('QUAN_LY')
    const coThe = (await sp()).tonKho.soLuongCoTheBan
    const e = await loi(
      datHang({
        chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: String(Number(coThe) + 1), giamGiaDong: 0 }],
      }),
      409,
      'TON_KHO_KHONG_DU',
    )
    expect(e.message).toContain(`chỉ còn ${coThe} có thể giữ`)
    await loi(datHang({ tienCoc: 999_999, phuongThucCoc: 'TIEN_MAT' }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(datHang({ tienCoc: 10_000, phuongThucCoc: null }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(datHang({ tienCoc: 10_000, phuongThucCoc: 'TIEN_MAT' }), 409, 'CHUA_MO_CA')
    await loi(datHang({ ngayHenGiao: '2020-01-01T03:00:00.000Z' }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(datHang({ maKhachHang: 'KH999999' }), 400, 'DU_LIEU_KHONG_HOP_LE')
    // Không cọc thì không cần ca; đơn thứ hai chỉ giữ được phần còn lại
    await datHang({ chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '2', giamGiaDong: 0 }] })
    await loi(
      datHang({ chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: coThe, giamGiaDong: 0 }] }),
      409,
      'TON_KHO_KHONG_DU',
    )
    expect(await collection('Dat_hang')).toHaveLength(1)
    await assertInvariants()
  })

  it('thủ kho không tạo được đơn; thu ngân giảm tay quá ngưỡng cần quản lý', async () => {
    setDemoVaiTro('THU_KHO')
    await loi(datHang(), 403, 'KHONG_CO_QUYEN')
    setDemoVaiTro('THU_NGAN')
    await loi(
      datHang({ chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '1', giamGiaDong: 15_000 }] }),
      403,
      'KHONG_CO_QUYEN',
    )
  })
})

describe('Bán lẻ và hàng đang giữ', () => {
  it('POS không bán vào phần đang giữ cho đơn đặt (báo mã đơn), bán được phần còn lại', async () => {
    setDemoVaiTro('QUAN_LY')
    await moCa()
    const coThe = (await sp()).tonKho.soLuongCoTheBan
    const n = Number(coThe)
    const d = await datHang({
      chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: String(n - 2), giamGiaDong: 0 }],
    })
    const e = await loi(
      ban({
        chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '3', donGia: 22_000, giamGiaDong: 0, lo: null }],
        thanhToan: tienMat(66_000),
      }),
      409,
      'HANG_DANG_GIU_CHO',
    )
    expect(e.message).toContain(d.maDatHang)
    expect(e.message).toContain('chỉ còn 2 bán được')
    await ban({
      chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '2', donGia: 22_000, giamGiaDong: 0, lo: null }],
      thanhToan: tienMat(44_000),
    })
    expect((await sp()).tonKho.soLuongCoTheBan).toBe('0')
    await assertInvariants()
  })
})

describe('Lấy hàng ở POS', () => {
  it('đúng dòng của đơn, trừ cọc, giá chốt lúc đặt dù giá đã đổi; đơn hoàn thành, trả giữ chỗ; lấy lần hai bị chặn', async () => {
    setDemoVaiTro('QUAN_LY')
    await moCa()
    const d = await datHang({ tienCoc: 30_000, phuongThucCoc: 'CHUYEN_KHOAN' })
    // Đổi giá sau khi đặt → khách vẫn trả giá đã chốt
    await apiSend('PATCH', '/bang-gia', {
      thayDoi: [{ maSKU: SKU, maDonVi: 'GOI', giaBan: 25_000 }],
      ghiChu: null,
    })
    // Sai dòng (khác số lượng) → không khớp đơn
    await loi(
      ban({
        maDatHang: d.maDatHang,
        maKhachHang: KHACH,
        chiTiet: [{ ...dongCuaDon(d)[0]!, soLuong: '2' }],
        thanhToan: tienMat(14_000),
      }),
      409,
      'DAT_HANG_KHONG_KHOP',
    )
    // Thu đủ cả tổng (quên trừ cọc) → sai số tiền
    await loi(
      ban({ maDatHang: d.maDatHang, maKhachHang: KHACH, chiTiet: dongCuaDon(d), thanhToan: tienMat(66_000) }),
      400,
      'SAI_SO_TIEN_THANH_TOAN',
    )
    await loi(
      ban({ maDatHang: d.maDatHang, maKhachHang: null, chiTiet: dongCuaDon(d), thanhToan: tienMat(36_000) }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const hd = await ban({
      maDatHang: d.maDatHang,
      maKhachHang: KHACH,
      chiTiet: dongCuaDon(d),
      thanhToan: tienMat(36_000),
      tienKhachDua: 50_000,
    })
    expect(hd).toMatchObject({ maDatHang: d.maDatHang, tienCocTru: 30_000, tongThanhToan: 66_000 })
    expect(hd.chiTiet[0]?.donGia).toBe(22_000)
    const rec = (await collection('Hoa_don')).find((h) => h.maHoaDon === hd.maHoaDon)
    expect(rec?.kenhBan).toBe('DAT_HANG')
    const sau = (await apiGet<ItemResponse<DatHang>>(`/dat-hang/${d.maDatHang}`)).data
    expect(sau).toMatchObject({ trangThai: 'HOAN_THANH', maHoaDon: hd.maHoaDon })
    expect((await sp()).tonKho.soLuongDaGiuCho).toBe('0')
    await loi(
      ban({ maDatHang: d.maDatHang, maKhachHang: KHACH, chiTiet: dongCuaDon(d), thanhToan: tienMat(36_000) }),
      409,
      'DAT_HANG_KHONG_CON_GIU',
    )
    await assertInvariants()
  })

  it('cọc đủ cả đơn → không thu thêm; hủy hóa đơn lấy hàng → đơn quay về đang giữ, giữ chỗ lại, cọc vẫn thuộc đơn', async () => {
    setDemoVaiTro('QUAN_LY')
    await moCa()
    const d = await datHang({ tienCoc: 66_000, phuongThucCoc: 'TIEN_MAT' })
    const hd = await ban({
      maDatHang: d.maDatHang,
      maKhachHang: KHACH,
      chiTiet: dongCuaDon(d),
      thanhToan: [],
    })
    expect(hd.thanhToan).toEqual([])
    await apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'Nhập nhầm' })
    const lai = (await apiGet<ItemResponse<DatHang>>(`/dat-hang/${d.maDatHang}`)).data
    expect(lai).toMatchObject({ trangThai: 'DA_XAC_NHAN', maHoaDon: null, tienCoc: 66_000 })
    expect((await sp()).tonKho.soLuongDaGiuCho).toBe('3')
    await assertInvariants()
  })

  it('không lấy hàng đơn đặt khi bán offline', async () => {
    setDemoVaiTro('QUAN_LY')
    await moCa()
    const d = await datHang()
    await loi(
      ban({
        maDatHang: d.maDatHang,
        maKhachHang: KHACH,
        chiTiet: dongCuaDon(d),
        thanhToan: tienMat(66_000),
        banOffline: true,
        thoiDiemBan: d.thoiDiemTao,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
  })
})

describe('Hủy đơn đặt', () => {
  it('hoàn cọc mặc định (phiếu chi đúng phương thức, tiền mặt ra khỏi ca), trả giữ chỗ; hủy lần hai bị chặn', async () => {
    setDemoVaiTro('THU_NGAN')
    const ca = await moCa()
    const d = await datHang({ tienCoc: 20_000, phuongThucCoc: 'TIEN_MAT' })
    await loi(apiSend('POST', `/dat-hang/${d.maDatHang}/huy`, { lyDo: ' ' }), 400, 'DU_LIEU_KHONG_HOP_LE')
    const h = (
      await apiSend<ItemResponse<DatHang>>('POST', `/dat-hang/${d.maDatHang}/huy`, { lyDo: 'Khách đổi ý' })
    ).data
    expect(h).toMatchObject({ trangThai: 'DA_HUY', xuLyCoc: 'HOAN_COC', lyDoHuy: 'Khách đổi ý' })
    expect(h.phieuCoc.map((p) => p.loaiPhieu)).toEqual(['THU', 'CHI'])
    expect((await sp()).tonKho.soLuongDaGiuCho).toBe('0')
    const caSau = (await collection('Ca_lam_viec')).find((c) => c.maCa === ca.maCa)
    expect(caSau?.tienMatChiTrongCa).toBe(20_000)
    await loi(
      apiSend('POST', `/dat-hang/${d.maDatHang}/huy`, { lyDo: 'lại' }),
      409,
      'DAT_HANG_KHONG_HUY_DUOC',
    )
    await assertInvariants()
  })

  it('giữ cọc cần quyền HOA_DON_HUY (thu ngân bị chặn, quản lý được — không phiếu chi)', async () => {
    setDemoVaiTro('THU_NGAN')
    await moCa()
    const d = await datHang({ tienCoc: 20_000, phuongThucCoc: 'CHUYEN_KHOAN' })
    await loi(
      apiSend('POST', `/dat-hang/${d.maDatHang}/huy`, { lyDo: 'Khách bỏ', xuLyCoc: 'GIU_COC' }),
      403,
      'KHONG_CO_QUYEN',
    )
    setDemoVaiTro('QUAN_LY')
    const h = (
      await apiSend<ItemResponse<DatHang>>('POST', `/dat-hang/${d.maDatHang}/huy`, {
        lyDo: 'Khách bỏ không báo',
        xuLyCoc: 'GIU_COC',
      })
    ).data
    expect(h).toMatchObject({ trangThai: 'DA_HUY', xuLyCoc: 'GIU_COC' })
    expect(h.phieuCoc.map((p) => p.loaiPhieu)).toEqual(['THU'])
    await assertInvariants()
  })
})

describe('Danh sách và nhắc việc', () => {
  it('quá hẹn / đến hẹn hôm nay; lọc theo trạng thái, quá hẹn, tìm theo tên / mã', async () => {
    setDemoVaiTro('QUAN_LY')
    const today = serverToday()
    const a = await datHang({ ngayHenGiao: `${today}T00:00:00+07:00` }) // đã qua giờ hẹn
    const b = await datHang({
      ngayHenGiao: `${today}T23:59:59+07:00`,
      chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '1', giamGiaDong: 0 }],
    })
    const c = await datHang({ chiTiet: [{ maSKU: SKU, maDonVi: 'GOI', soLuong: '1', giamGiaDong: 0 }] })
    await apiSend('POST', `/dat-hang/${c.maDatHang}/huy`, { lyDo: 'Thử hủy' })
    const nv = (await apiGet<ItemResponse<DatHangNhacViec>>('/dat-hang/nhac-viec')).data
    expect(nv).toEqual({ dangGiu: 2, quaHen: 1, denHanHomNay: 1 })
    const all = await apiGet<ListResponse<DatHangTomTat, DatHangListMeta>>('/dat-hang')
    expect(all.data.map((x) => x.maDatHang)).toEqual([a.maDatHang, b.maDatHang, c.maDatHang]) // đang giữ theo giờ hẹn trước
    expect(all.meta.tongHop).toEqual({ dangGiu: 2, quaHen: 1, denHanHomNay: 1 })
    expect(all.data[0]?.quaHen).toBe(true)
    const qh = await apiGet<ListResponse<DatHangTomTat, DatHangListMeta>>('/dat-hang', { quaHen: true })
    expect(qh.data.map((x) => x.maDatHang)).toEqual([a.maDatHang])
    const huy = await apiGet<ListResponse<DatHangTomTat, DatHangListMeta>>('/dat-hang', {
      trangThai: 'DA_HUY',
    })
    expect(huy.data.map((x) => x.maDatHang)).toEqual([c.maDatHang])
    const tim = await apiGet<ListResponse<DatHangTomTat, DatHangListMeta>>('/dat-hang', {
      q: b.maDatHang.toLowerCase(),
    })
    expect(tim.data.map((x) => x.maDatHang)).toEqual([b.maDatHang])
    expect(all.data[0]?.tenKhachHang).toBeTruthy()
    setDemoVaiTro('THU_KHO')
    await loi(apiGet('/dat-hang/nhac-viec'), 403, 'KHONG_CO_QUYEN')
  })
})
