/**
 * Test hợp đồng BÁN HÀNG (Sprint UI-2). Sau mỗi thao tác kiểm lại toàn bộ bất biến (src/test/invariants.ts):
 * sổ kho, số học hóa đơn, phân bổ giảm giá, sổ quỹ, tiền mặt trong ca.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  CaLamViec,
  HoaDon,
  HoaDonBody,
  HoaDonListMeta,
  HoaDonTomTat,
  ItemResponse,
  ListResponse,
  SanPhamChiTiet,
  TraHang,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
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
const key = () => `test-${Date.now()}-${++keySeq}`
const openShift = (tienDauCa = 500_000) =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa, ghiChu: null }).then((r) => r.data)
const sell = (body: Partial<HoaDonBody> & Pick<HoaDonBody, 'chiTiet' | 'thanhToan'>) =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', {
    idempotencyKey: key(),
    giamGiaHoaDon: 0,
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    ...body,
  }).then((r) => r.data)
const product = (sku: string) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${sku}`).then((r) => r.data)
const line = (maSKU: string, maDonVi: string, soLuong: string, donGia: number, giamGiaDong = 0) => ({
  maSKU,
  maDonVi,
  soLuong,
  donGia,
  giamGiaDong,
  lo: null,
})
const cash = (soTien: number) => [{ phuongThuc: 'TIEN_MAT' as const, soTien, maGiaoDich: null }]

describe('Ca làm việc', () => {
  it('phải mở ca mới bán được; mỗi người chỉ 1 ca đang mở', async () => {
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(22000) }),
      409,
      'CHUA_MO_CA',
    )
    const ca = await openShift()
    expect(ca).toMatchObject({
      maCa: 'CA000001',
      tienDauCa: 500_000,
      trangThai: 'DANG_MO',
      tienCuoiCaDuKien: 500_000,
    })
    await expectError(openShift(), 409, 'DA_CO_CA_DANG_MO')
    expect((await apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai')).data?.maCa).toBe(
      'CA000001',
    )
  })
})

describe('Bán hàng', () => {
  it('hóa đơn nhiều dòng, nhiều đơn vị: FEFO, giá vốn, giảm giá, tiền thừa, sổ kho, sổ quỹ, tiền mặt trong ca', async () => {
    await openShift()
    const coca = await product('SP000580')
    const hd = await sell({
      chiTiet: [
        line('SP000001', 'GOI', '2', 22000, 2000),
        line('SP000580', 'THUNG', '1', 288000),
        line('SP000580', 'LON', '3', coca.giaBan),
      ],
      giamGiaHoaDon: 5000,
      thanhToan: cash(22000 * 2 - 2000 + 288000 + coca.giaBan * 3 - 5000),
      tienKhachDua: 500_000,
    })
    expect(hd.maHoaDon).toBe('HD000001')
    expect(hd.tongTienHang).toBe(42000 + 288000 + coca.giaBan * 3)
    expect(hd.tongThanhToan).toBe(hd.tongTienHang - 5000)
    expect(hd.tienThua).toBe(500_000 - hd.tongThanhToan)
    // FEFO: SP000001 lấy lô HSD gần nhất (LH202610_0692, HSD 15/02/2027) trước
    expect(hd.chiTiet[0]?.lo).toEqual([
      { maLoHang: 'LH202610_0692', soLuongQuyDoi: '2', hanSuDung: '2027-02-15' },
    ])
    // Thùng 24 + 3 lon = 27 lon cùng trừ từ các lô của SP000580
    const cocaLots = hd.chiTiet.slice(1).flatMap((l) => l.lo)
    expect(cocaLots.reduce((s, x) => s + Number(x.soLuongQuyDoi), 0)).toBe(27)
    expect(hd.chiTiet[0]?.giaVonDonVi).toBe(15000)
    const ledger = (await collection('The_kho')).filter((e) => e.maChungTu === 'HD000001')
    expect(ledger.every((e) => e.loaiGiaoDich === 'BAN_HANG' && e.soLuongThayDoi.startsWith('-'))).toBe(true)
    expect((await product('SP000001')).soLuongTon).toBe('59')
    const ca = (await apiGet<ItemResponse<CaLamViec>>('/ca-lam-viec/hien-tai')).data
    expect(ca).toMatchObject({ soHoaDon: 1, doanhThu: hd.tongThanhToan, tienMatThuTrongCa: hd.tongThanhToan })
    expect(ca.tienCuoiCaDuKien).toBe(500_000 + hd.tongThanhToan)
    await assertInvariants()
  })

  it('POS gửi lại cùng idempotencyKey (mất mạng, bấm 2 lần) → trả hóa đơn cũ, KHÔNG trừ kho lần nữa (B-17)', async () => {
    await openShift()
    const body = {
      idempotencyKey: 'pos-uuid-1234567',
      chiTiet: [line('SP000001', 'GOI', '1', 22000)],
      thanhToan: cash(22000),
    }
    const a = await sell(body)
    const ledgerCount = (await collection('The_kho')).length
    const b = await sell(body)
    expect(b.maHoaDon).toBe(a.maHoaDon)
    expect((await collection('The_kho')).length).toBe(ledgerCount)
    expect((await collection('Hoa_don')).length).toBe(1)
    await assertInvariants()
  })

  it('giá vừa đổi → 409 GIA_DA_THAY_DOI kèm giá mới; thiếu hàng → 409; lô hết hạn không bán được', async () => {
    await openShift()
    const e = await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 21000)], thanhToan: cash(21000) }),
      409,
      'GIA_DA_THAY_DOI',
    )
    expect(e.details).toEqual({ giaMoi: [{ dong: 1, donGiaMoi: 22000 }] })
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '62', 22000)], thanhToan: cash(22000 * 62) }),
      409,
      'TON_KHO_KHONG_DU',
    )
    const sp3 = await product('SP000003') // chỉ còn lô hết hạn
    await expectError(
      sell({ chiTiet: [line('SP000003', sp3.maDonVi, '1', sp3.giaBan)], thanhToan: cash(sp3.giaBan) }),
      409,
      'TON_KHO_KHONG_DU',
    )
    const expiredLot = sp3.lo[0]!.maLoHang
    await expectError(
      sell({
        chiTiet: [
          {
            ...line('SP000003', sp3.maDonVi, '1', sp3.giaBan),
            lo: [{ maLoHang: expiredLot, soLuongQuyDoi: '1' }],
          },
        ],
        thanhToan: cash(sp3.giaBan),
      }),
      409,
      'LO_KHONG_BAN_DUOC',
    )
    expect(await collection('Hoa_don')).toHaveLength(0)
  })

  it('bia: chưa xác nhận khách đủ 18 tuổi → 400; đã xác nhận nhưng chưa nhập hàng → 409 thiếu hàng', async () => {
    await openShift()
    const bia = await product('SP000720')
    expect(bia.hanCheDoTuoi).toBe(18)
    const body = { chiTiet: [line('SP000720', 'LON', '1', bia.giaBan)], thanhToan: cash(bia.giaBan) }
    await expectError(sell(body), 400, 'CAN_XAC_NHAN_DO_TUOI')
    await expectError(sell({ ...body, xacNhanDoTuoi: true }), 409, 'TON_KHO_KHONG_DU')
  })

  it('quyền giảm giá: thu ngân giảm ≤ 30% được, > 30% cần quản lý; thủ kho không bán được', async () => {
    setDemoVaiTro('THU_NGAN')
    await openShift()
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000, 6700)], thanhToan: cash(15300) }),
      403,
      'KHONG_CO_QUYEN',
    )
    const ok = await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000, 6600)], thanhToan: cash(15400) }) // đúng 30%
    expect(ok.tongThanhToan).toBe(15400)
    await expectError(
      sell({
        chiTiet: [line('SP000001', 'GOI', '10', 22000)],
        giamGiaHoaDon: 66001,
        thanhToan: cash(220000 - 66001),
      }),
      403,
      'KHONG_CO_QUYEN',
    )
    setDemoVaiTro('THU_KHO')
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(22000) }),
      403,
      'KHONG_CO_QUYEN',
    )
    await assertInvariants()
  })

  it('DMC-07: ngưỡng giảm tay của thu ngân lấy từ Cau_hinh.nguongGiamGiaThuNganPhanTram, tách khỏi trần giảm KM/AI', async () => {
    await apiSend('PUT', '/cau-hinh', {
      quyTacGiamGia: {
        tranGiamToiDaPhanTram: 30,
        bienLaiGopToiThieuPhanTram: 5,
        donViLamTronGia: 100,
        nguongGiamGiaThuNganPhanTram: 10,
      },
      tonKho: { soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 },
      ai: { soGioCanhBaoDuLieuCu: 36 },
    })
    setDemoVaiTro('THU_NGAN')
    await openShift()
    const err = await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000, 2300)], thanhToan: cash(19700) }), // 10,45%
      403,
      'KHONG_CO_QUYEN',
    )
    expect(err.message).toMatch(/Giảm quá 10%/)
    const ok = await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000, 2200)], thanhToan: cash(19800) }) // đúng 10%
    expect(ok.tongThanhToan).toBe(19800)
    await assertInvariants()
  })

  it('thanh toán: tổng phải khớp, tiền mặt khách đưa đủ; kết hợp tiền mặt + chuyển khoản', async () => {
    await openShift()
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(20000) }),
      400,
      'SAI_SO_TIEN_THANH_TOAN',
    )
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(22000), tienKhachDua: 20000 }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const hd = await sell({
      chiTiet: [line('SP000001', 'GOI', '3', 22000)],
      thanhToan: [
        { phuongThuc: 'TIEN_MAT', soTien: 16000, maGiaoDich: null },
        { phuongThuc: 'CHUYEN_KHOAN', soTien: 50000, maGiaoDich: 'FT123' },
      ],
      tienKhachDua: 20000,
    })
    expect(hd.tienThua).toBe(4000)
    const ca = (await apiGet<ItemResponse<CaLamViec>>('/ca-lam-viec/hien-tai')).data
    expect(ca.tienMatThuTrongCa).toBe(16000) // chỉ tiền mặt vào két
    expect(ca.theoPhuongThuc).toMatchObject({ TIEN_MAT: 16000, CHUYEN_KHOAN: 50000 })
    await assertInvariants()
  })

  it('bán hết hàng còn bán được → mở sự kiện hết hàng (dữ liệu cầu bị kiểm duyệt cho AI-01)', async () => {
    await openShift()
    const sp = await product('SP000067') // 1 lô, 13 đơn vị
    await sell({ chiTiet: [line('SP000067', sp.maDonVi, '13', sp.giaBan)], thanhToan: cash(sp.giaBan * 13) })
    const open = (await collection('Su_kien_het_hang')).filter(
      (e) => e.maSKU === 'SP000067' && e.ketThuc === null,
    )
    expect(open.map((e) => e.nguyenNhan)).toEqual(['HET_HANG'])
    await assertInvariants()
  })
})

describe('Hủy hóa đơn & trả hàng', () => {
  it('hủy: bút toán đảo đúng lô, phiếu thu hủy, tiền mặt ca giảm; thu ngân không có quyền hủy', async () => {
    await openShift()
    const hd = await sell({ chiTiet: [line('SP000001', 'GOI', '2', 22000)], thanhToan: cash(44000) })
    setDemoVaiTro('THU_NGAN')
    await expectError(
      apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'Nhập nhầm' }),
      403,
      'KHONG_CO_QUYEN',
    )
    resetDemoSession()
    await expectError(
      apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: ' ' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const cancelled = (
      await apiSend<ItemResponse<HoaDon>>('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'Khách đổi ý' })
    ).data
    expect(cancelled).toMatchObject({ trangThai: 'DA_HUY', lyDoHuy: 'Khách đổi ý' })
    expect((await product('SP000001')).soLuongTon).toBe('61')
    const rev = (await collection('The_kho')).filter(
      (e) => e.maChungTu === hd.maHoaDon && e.loaiGiaoDich === 'HUY_HOA_DON',
    )
    expect(rev.map((e) => e.soLuongThayDoi)).toEqual(['2'])
    expect((await apiGet<ItemResponse<CaLamViec>>('/ca-lam-viec/hien-tai')).data.tienMatThuTrongCa).toBe(0)
    await expectError(
      apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'lần 2' }),
      409,
      'HOA_DON_DA_HUY',
    )
    await assertInvariants()
  })

  it('trả hàng: hoàn theo giá thực trả (đã trừ giảm giá hóa đơn phân bổ); trả nhiều lần Σ hoàn = thực trả; nhập lại đúng lô', async () => {
    await openShift()
    const hd = await sell({
      chiTiet: [line('SP000001', 'GOI', '3', 22000)],
      giamGiaHoaDon: 1,
      thanhToan: cash(65999),
    })
    expect(hd.chiTiet[0]?.giamGiaHoaDonPhanBo).toBe(1)
    const tra1 = (
      await apiSend<ItemResponse<TraHang>>('POST', '/tra-hang', {
        idempotencyKey: key(),
        maHoaDonGoc: hd.maHoaDon,
        chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
        phuongThucHoan: 'TIEN_MAT',
        ghiChu: null,
      })
    ).data
    expect(tra1).toMatchObject({ maTraHang: 'TH000001', tongTienHoan: 22000 }) // 65.999 × 1/3 = 21.999,67 → 22.000
    expect(tra1.chiTiet[0]?.lo).toEqual([{ maLoHang: 'LH202610_0692', soLuongQuyDoi: '1' }])
    await expectError(
      apiSend('POST', '/tra-hang', {
        idempotencyKey: key(),
        maHoaDonGoc: hd.maHoaDon,
        chiTiet: [{ dong: 1, soLuong: '3', nhapLaiKho: true }],
        phuongThucHoan: 'TIEN_MAT',
        ghiChu: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const tra2 = (
      await apiSend<ItemResponse<TraHang>>('POST', '/tra-hang', {
        idempotencyKey: key(),
        maHoaDonGoc: hd.maHoaDon,
        chiTiet: [{ dong: 1, soLuong: '2', nhapLaiKho: false }], // hàng hỏng: không nhập lại kho
        phuongThucHoan: 'CHUYEN_KHOAN',
        ghiChu: 'Móp',
      })
    ).data
    expect(tra1.tongTienHoan + tra2.tongTienHoan).toBe(65999)
    expect((await product('SP000001')).soLuongTon).toBe('59') // 61 − 3 + 1 (chỉ 1 gói nhập lại)
    const detail = (await apiGet<ItemResponse<HoaDon>>(`/hoa-don/${hd.maHoaDon}`)).data
    expect(detail.chiTiet[0]).toMatchObject({ soLuongDaTra: '3', daHoan: 65999 })
    expect(detail.coTraHang).toBe(true)
    await expectError(apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'x' }), 409, 'DA_CO_TRA_HANG')
    const ca = (await apiGet<ItemResponse<CaLamViec>>('/ca-lam-viec/hien-tai')).data
    expect(ca).toMatchObject({ tienMatChiTrongCa: 22000, soPhieuTra: 2, tienHoan: 65999 })
    await assertInvariants()
  })
})

describe('Kết ca', () => {
  it('khớp tiền → kết ca ngay; lệch tiền: thu ngân cần quản lý duyệt + ghi chú', async () => {
    setDemoVaiTro('THU_NGAN')
    const ca = await openShift(300_000)
    await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(22000) })
    const close = (body: object) =>
      apiSend<ItemResponse<CaLamViec>>('POST', `/ca-lam-viec/${ca.maCa}/ket-ca`, {
        ghiChu: null,
        maNguoiDuyet: null,
        ...body,
      })
    await expectError(close({ tienCuoiCaThucTe: 321_000 }), 403, 'CAN_NGUOI_DUYET')
    await expectError(
      close({ tienCuoiCaThucTe: 321_000, maNguoiDuyet: 'ND003' }),
      403,
      'NGUOI_DUYET_KHONG_HOP_LE',
    )
    await expectError(
      close({ tienCuoiCaThucTe: 321_000, maNguoiDuyet: 'ND002' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const closed = (
      await close({ tienCuoiCaThucTe: 321_000, maNguoiDuyet: 'ND002', ghiChu: 'Thối nhầm 1.000' })
    ).data
    expect(closed).toMatchObject({
      trangThai: 'DA_DONG',
      tienCuoiCaDuKien: 322_000,
      chenhLech: -1000,
      nguoiDuyet: 'ND002',
    })
    expect((await apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai')).data).toBeNull()
    await expectError(close({ tienCuoiCaThucTe: 322_000 }), 409, 'CA_DA_DONG')
    // Ca mới, khớp tiền
    const ca2 = await openShift(100_000)
    const ok = (
      await apiSend<ItemResponse<CaLamViec>>('POST', `/ca-lam-viec/${ca2.maCa}/ket-ca`, {
        tienCuoiCaThucTe: 100_000,
        ghiChu: null,
        maNguoiDuyet: null,
      })
    ).data
    expect(ok).toMatchObject({ chenhLech: 0, nguoiDuyet: null })
    await assertInvariants()
  })
})

describe('Danh sách hóa đơn', () => {
  it('lọc theo trạng thái / phương thức / ngày, tổng doanh thu chỉ tính hóa đơn hoàn thành', async () => {
    await openShift()
    const a = await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22000)], thanhToan: cash(22000) })
    await sell({
      chiTiet: [line('SP000001', 'GOI', '2', 22000)],
      thanhToan: [{ phuongThuc: 'THE', soTien: 44000, maGiaoDich: null }],
    })
    await apiSend('POST', `/hoa-don/${a.maHoaDon}/huy`, { lyDo: 'Thử' })
    const all = await apiGet<ListResponse<HoaDonTomTat, HoaDonListMeta>>('/hoa-don')
    expect(all.meta.total).toBe(2)
    expect(all.meta.tongHop).toEqual({ soHoaDon: 1, doanhThu: 44000, giamGia: 0 })
    expect(all.data[0]?.maHoaDon).toBe('HD000002') // mới nhất trước
    expect(
      (await apiGet<ListResponse<HoaDonTomTat>>('/hoa-don', { phuongThuc: 'THE' })).data.map(
        (h) => h.maHoaDon,
      ),
    ).toEqual(['HD000002'])
    expect((await apiGet<ListResponse<HoaDonTomTat>>('/hoa-don', { trangThai: 'DA_HUY' })).meta.total).toBe(1)
    expect((await apiGet<ListResponse<HoaDonTomTat>>('/hoa-don', { tuNgay: '2099-01-01' })).meta.total).toBe(
      0,
    )
    await expectError(apiGet('/hoa-don', { tuNgay: '13/11/2026' }), 400, 'THAM_SO_KHONG_HOP_LE')
  })
})
