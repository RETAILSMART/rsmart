/**
 * Đối soát chuyển khoản từ sao kê (DMC-28): mã RSM của hóa đơn (nội dung VietQR hoặc khóa hóa đơn) → khớp; cọc đơn đặt
 * theo số tiền → gợi ý; tiền lạ → ghi "không thuộc chứng từ" kèm ghi chú; tải lại cùng sao kê không ghi trùng;
 * tình trạng theo ngày; quyền. Mọi document ghi kiểm theo schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  DoiSoatGhiKetQua,
  DoiSoatKiemTra,
  DoiSoatNhacViec,
  DoiSoatTinhTrang,
  DongSaoKeBody,
  ItemResponse,
  QuyetDinhDoiSoat,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { collection } from './db.ts'
import { serverToday } from './handlers/http.ts'

afterEach(() => resetDemoSession())

async function loi(p: Promise<unknown>, status: number, code: string) {
  const e = await p.catch((x: unknown) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e).toMatchObject({ status, code })
  return e as ApiError
}

const banCK = (key: string, soTien: number, maGiaoDich: string | null) =>
  apiSend('POST', '/hoa-don', {
    idempotencyKey: key,
    chiTiet: [
      {
        maSKU: 'SP000001',
        maDonVi: 'GOI',
        soLuong: String(soTien / 22_000),
        donGia: 22_000,
        giamGiaDong: 0,
        lo: null,
      },
    ],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien, maGiaoDich }],
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
  })

async function chuanBi() {
  setDemoVaiTro('QUAN_LY')
  await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
  await banCK('1a2b3c4d-0000-4000-8000-000000000001', 22_000, 'RSM 1A2B3C4D') // VietQR trên POS
  await banCK('9f9f9f9f-0000-4000-8000-000000000002', 44_000, null) // mã chỉ có trong khóa hóa đơn
  await apiSend('POST', '/dat-hang', {
    idempotencyKey: 'dh-ck-0000001',
    maKhachHang: 'KH000001',
    chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '2', giamGiaDong: 0 }],
    tienCoc: 30_000,
    phuongThucCoc: 'CHUYEN_KHOAN',
    ngayHenGiao: null,
    ghiChu: null,
  })
}

const today = () => serverToday()
const dong = (hang: number, soTien: number, noiDung: string, ref: string): DongSaoKeBody => ({
  hang,
  ngay: today(),
  thoiDiem: null,
  soTien,
  noiDung,
  maThamChieu: ref,
})
const saoKe = () => [
  dong(5, 22_000, 'NGUYEN VAN A CK RSM1A2B3C4D', 'FT01'),
  dong(6, 44_000, 'chuyen tien RSM 9F9F9F9F mua hang', 'FT02'),
  dong(7, 30_000, 'coc dat hang', 'FT03'),
  dong(8, 99_000, 'ai do chuyen nham', 'FT04'),
]
const kiemTra = (d: DongSaoKeBody[]) =>
  apiSend<ItemResponse<DoiSoatKiemTra>>('POST', '/doi-soat-chuyen-khoan/kiem-tra', { dong: d }).then(
    (r) => r.data,
  )
const ghi = (
  d: Array<DongSaoKeBody & { quyetDinh: QuyetDinhDoiSoat; maPhieu?: string | null; ghiChu?: string | null }>,
) =>
  apiSend<ItemResponse<DoiSoatGhiKetQua>>('POST', '/doi-soat-chuyen-khoan', {
    tenFile: 'saoke.xlsx',
    dong: d.map((x) => ({ maPhieu: null, ghiChu: null, ...x })),
  }).then((r) => r.data)

describe('Đối soát chuyển khoản', () => {
  it('xem trước: khớp theo mã RSM (nội dung VietQR / khóa hóa đơn), gợi ý cọc theo số tiền, tiền lạ', async () => {
    await chuanBi()
    const k = await kiemTra(saoKe())
    expect(k.dong.map((x) => [x.hang, x.ketQua, x.phieu?.maChungTu ?? null])).toEqual([
      [5, 'KHOP', 'HD000001'],
      [6, 'KHOP', 'HD000002'],
      [7, 'GOI_Y', 'DH000001'],
      [8, 'KHONG_RO', null],
    ])
    expect(k.phieuChuaKhop).toEqual([])
    expect(await collection('Doi_soat_chuyen_khoan')).toHaveLength(0) // xem trước không ghi
  })

  it('ghi: khớp / ghép tay / không thuộc chứng từ (bắt buộc ghi chú); tình trạng; tải lại không ghi trùng', async () => {
    await chuanBi()
    const k = await kiemTra(saoKe())
    const [a, b, c, d] = saoKe() as [DongSaoKeBody, DongSaoKeBody, DongSaoKeBody, DongSaoKeBody]
    await loi(
      ghi([
        { ...a, quyetDinh: 'KHOP' },
        { ...d, quyetDinh: 'KHONG_KHOP' },
      ]),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    ) // thiếu ghi chú → không ghi dòng nào
    await loi(
      ghi([{ ...d, quyetDinh: 'KHOP_TAY', maPhieu: k.dong[2]?.phieu?.maPhieu ?? null }]),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    ) // lệch số tiền
    expect(await collection('Doi_soat_chuyen_khoan')).toHaveLength(0)
    const r = await ghi([
      { ...a, quyetDinh: 'KHOP' },
      { ...b, quyetDinh: 'KHOP' },
      { ...c, quyetDinh: 'KHOP_TAY', maPhieu: k.dong[2]?.phieu?.maPhieu ?? null },
      { ...d, quyetDinh: 'KHONG_KHOP', ghiChu: 'Khách chuyển nhầm — đã gọi' },
    ])
    expect(r).toEqual({ soKhop: 2, soKhopTay: 1, soKhongKhop: 1, soBoQua: 0 })
    const t = (
      await apiGet<ItemResponse<DoiSoatTinhTrang>>('/doi-soat-chuyen-khoan', {
        tuNgay: today(),
        denNgay: today(),
      })
    ).data
    expect(t.tongHop).toEqual({ soPhieu: 3, daKhop: 3, chuaKhop: 0, tienChuaKhop: 0 })
    expect(t.phieu.map((p) => [p.maChungTu, p.ketQua, p.maThamChieuNganHang])).toEqual([
      ['HD000001', 'KHOP', 'FT01'],
      ['HD000002', 'KHOP', 'FT02'],
      ['DH000001', 'KHOP_TAY', 'FT03'],
    ])
    expect(t.dongKhongKhop).toEqual([
      expect.objectContaining({ soTien: 99_000, ghiChu: 'Khách chuyển nhầm — đã gọi' }),
    ])
    // Tải lại cùng sao kê → mọi dòng "đã đối soát", không ghi gì thêm
    const lai = await kiemTra(saoKe())
    expect(new Set(lai.dong.map((x) => x.ketQua))).toEqual(new Set(['DA_DOI_SOAT']))
    await loi(ghi(saoKe().map((x) => ({ ...x, quyetDinh: 'KHOP' as const }))), 409, 'KHONG_CO_DONG_MOI')
    expect(await collection('Doi_soat_chuyen_khoan')).toHaveLength(4)
  })

  it('chưa đối soát → tình trạng "chưa khớp"; nhắc việc chỉ tính trước hôm nay; quyền', async () => {
    await chuanBi()
    const t = (await apiGet<ItemResponse<DoiSoatTinhTrang>>('/doi-soat-chuyen-khoan')).data
    expect(t.tongHop).toEqual({ soPhieu: 3, daKhop: 0, chuaKhop: 3, tienChuaKhop: 96_000 })
    const nv = (await apiGet<ItemResponse<DoiSoatNhacViec>>('/doi-soat-chuyen-khoan/nhac-viec')).data
    expect(nv).toEqual({ chuaKhop: 0, tienChuaKhop: 0 }) // phiếu hôm nay chưa tới hạn nhắc
    setDemoVaiTro('THU_NGAN')
    await loi(apiGet('/doi-soat-chuyen-khoan'), 403, 'KHONG_CO_QUYEN')
    await loi(kiemTra(saoKe()), 403, 'KHONG_CO_QUYEN')
  })
})
