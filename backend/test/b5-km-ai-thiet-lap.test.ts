/**
 * B5 — khuyến mại, AI (đọc envelope + duyệt / từ chối), thiết lập, báo cáo trên MongoDB: chuỗi GHI chạy song sinh trên
 * bản demo và backend (cùng seed + 300 khách mô phỏng + bộ đầu ra AI cố định 12/11) → MỌI phản hồi giống hệt, trạng thái
 * từng bước được khẳng định; báo cáo (nay chỉ nạp dữ liệu trong khoảng ngày, xuất nhập tồn cộng theo nhóm ở MongoDB)
 * trả đúng như bản demo; bất biến và đối soát đúng.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const CHU = 'CHU_CUA_HANG'
const QL = 'QUAN_LY'
const TN = 'THU_NGAN'

beforeAll(async () => {
  be = await startBackend('rsmart_test_b5', { demoCustomers: true, frozenAi: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const km = (over: Record<string, unknown> = {}) => ({
  tenKhuyenMai: 'Giảm 10% bánh kẹo',
  moTa: null,
  hinhThuc: 'GIAM_GIA_HANG',
  apDungCho: {
    loai: 'DANH_MUC',
    maDanhMuc: ['DM_BANH_KEO'],
    baoGomDanhMucCon: true,
    maDanhMucLoaiTru: [],
    maSKU: [],
  },
  dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
  uuDai: {
    phanTramGiam: '10',
    soTienGiam: null,
    giamToiDaMoiDong: null,
    giamToiDaHoaDon: null,
    hangTang: null,
  },
  tuNgay: '2026-11-13',
  denNgay: '2026-11-30',
  lichApDung: { thuTrongTuan: null, khungGio: null },
  nhomKhachHangApDung: null,
  choPhepCongDon: false,
  uuTien: 100,
  gioiHanLuotMoiKhach: null,
  tongLuotToiDa: null,
  kichHoat: true,
  ...over,
})
const banh = (soLuong: string) => ({
  maSKU: 'SP000001',
  maDonVi: 'GOI',
  soLuong,
  donGia: 22_000,
  giamGiaDong: 0,
  lo: null,
})
const ban = (key: string, soLuong: string, tong: number, maKhachHang: string | null = null) => ({
  idempotencyKey: key,
  chiTiet: [banh(soLuong)],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: tong, maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang,
})

describe('B5 — khuyến mại, AI, thiết lập: backend trả đúng như bản demo trên cả chuỗi ghi', () => {
  it('khuyến mại: xem trước, tạo & kích hoạt, POS tự áp, không sửa khi đã dùng, tạm dừng, vi phạm sàn biên', async () => {
    await t.same('POST', '/khuyen-mai/xem-truoc', CHU, km())
    await t.same('POST', '/khuyen-mai', CHU, km())
    await t.same('POST', '/khuyen-mai', TN, km()) // thu ngân không có quyền
    await t.same('POST', '/ca-lam-viec', TN, { tienDauCa: 200_000, ghiChu: null })
    await t.same('POST', '/hoa-don', TN, ban('b5-km-0000000001', '2', 39_600, 'KH000003')) // 2 × 22.000 − 10%
    await t.same('POST', '/hoa-don', TN, ban('b5-km-0000000002', '1', 22_000)) // POS quên KM → 409
    await t.same('PUT', '/khuyen-mai/KM_CH001_035', CHU, km()) // đã có lượt dùng
    await t.same('POST', '/khuyen-mai/KM_CH001_035/trang-thai', CHU, { hanhDong: 'TAM_DUNG' })
    await t.same('POST', '/hoa-don', TN, ban('b5-km-0000000003', '1', 22_000))
    // Giảm 10% hóa đơn mọi hàng → vi phạm sàn biên ở bia: kích hoạt bị chặn, lưu nháp được
    const tatCa = km({
      tenKhuyenMai: 'Giảm 10% hóa đơn',
      hinhThuc: 'GIAM_GIA_HOA_DON',
      apDungCho: { loai: 'TAT_CA', maDanhMuc: [], baoGomDanhMucCon: false, maDanhMucLoaiTru: [], maSKU: [] },
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 200_000 },
    })
    await t.same('POST', '/khuyen-mai/xem-truoc', CHU, tatCa)
    await t.same('POST', '/khuyen-mai', CHU, tatCa)
    await t.same('POST', '/khuyen-mai', CHU, { ...tatCa, kichHoat: false })
    await t.same('POST', '/khuyen-mai/KM_CH001_036/trang-thai', CHU, { hanhDong: 'KICH_HOAT' })
  })

  it('AI: duyệt AI-04 → đơn nháp theo NCC, từ chối cần lý do, không duyệt lại; AI-03 → KM nháp theo lô', async () => {
    const res = (await t.same('GET', '/ai/de-xuat-nhap-hang', CHU)).body as {
      data: Array<{
        maNhaCungCap: string
        dangHopTac: boolean
        records: Array<{ maBanGhi: string; recommendedOrderQty: string; status: string; phanHoi: unknown }>
      }>
      meta: { envelope: { generatedAt: string } }
    }
    const generatedAt = res.meta.envelope.generatedAt
    const group = res.data.find(
      (g) =>
        g.dangHopTac && g.records.filter((r) => !r.phanHoi && r.status !== 'NO_ORDER_NEEDED').length >= 3,
    )
    const [a, b, c] = (group?.records ?? []).filter((r) => !r.phanHoi && r.status !== 'NO_ORDER_NEEDED')
    expect(a && b && c).toBeTruthy()
    await t.same('POST', '/ai/de-xuat/AI-04/duyet', CHU, {
      generatedAt,
      chiTiet: [
        { maBanGhi: a?.maBanGhi, soLuong: a?.recommendedOrderQty },
        { maBanGhi: b?.maBanGhi, soLuong: '7' },
      ],
      ghiChu: null,
    })
    await t.same('POST', '/ai/de-xuat/AI-04/duyet', CHU, {
      generatedAt,
      chiTiet: [{ maBanGhi: a?.maBanGhi, soLuong: '1' }],
      ghiChu: null,
    }) // đã xử lý
    await t.same('POST', '/ai/de-xuat/AI-04/tu-choi', CHU, { generatedAt, maBanGhi: [c?.maBanGhi], lyDo: '' })
    await t.same('POST', '/ai/de-xuat/AI-04/tu-choi', CHU, {
      generatedAt,
      maBanGhi: [c?.maBanGhi],
      lyDo: 'Kho còn nhiều',
    })
    await t.same('POST', '/ai/de-xuat/AI-04/duyet', TN, { generatedAt, chiTiet: [], ghiChu: null }) // không quyền

    const gg = (await t.same('GET', '/ai/de-xuat-giam-gia', CHU)).body as {
      data: Array<{ maBanGhi: string }>
      meta: { envelope: { generatedAt: string } }
    }
    const rec = gg.data[0]
    const g3 = gg.meta.envelope.generatedAt
    await t.same('POST', '/ai/de-xuat/AI-03/duyet', CHU, {
      generatedAt: g3,
      maBanGhi: rec?.maBanGhi,
      phanTramGiam: '30',
    }) // vượt trần an toàn
    await t.same('POST', '/ai/de-xuat/AI-03/duyet', QL, {
      generatedAt: g3,
      maBanGhi: rec?.maBanGhi,
      phanTramGiam: '10',
    })
    await t.same('POST', '/ai/de-xuat/AI-03/duyet', CHU, {
      generatedAt: g3,
      maBanGhi: rec?.maBanGhi,
      phanTramGiam: '10',
    }) // đã xử lý
  })

  it('thiết lập: cửa hàng, quy tắc kinh doanh, người dùng (thêm, trùng tên, khóa)', async () => {
    const ch = (await t.backend('GET', '/cua-hang/hien-tai', CHU)).body as { data: Record<string, unknown> }
    const cuaHang = {
      tenCuaHang: ch.data.tenCuaHang,
      diaChi: ch.data.diaChi,
      tinhThanh: ch.data.tinhThanh,
      soDienThoai: '0236 3888 999',
      maSoThue: null,
      hoatDong24h: true,
      gioMoCua: null,
      gioDongCua: null,
    }
    await t.same('PUT', '/cua-hang/hien-tai', CHU, cuaHang)
    await t.same('PUT', '/cua-hang/hien-tai', TN, cuaHang)
    const cfg = (await t.backend('GET', '/cau-hinh', CHU)).body as {
      data: { quyTacGiamGia: Record<string, unknown>; tonKho: Record<string, unknown>; ai: unknown }
    }
    const cauHinh = {
      quyTacGiamGia: { ...cfg.data.quyTacGiamGia, tranGiamToiDaPhanTram: 40 },
      tonKho: {
        soNgayCanhBaoHetHan: cfg.data.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: cfg.data.tonKho.soNgayNgungBanTruocHSD,
      },
      ai: cfg.data.ai,
    }
    await t.same('PUT', '/cau-hinh', CHU, cauHinh)
    await t.same('PUT', '/cau-hinh', CHU, {
      ...cauHinh,
      quyTacGiamGia: { ...cauHinh.quyTacGiamGia, bienLaiGopToiThieuPhanTram: 2 },
    }) // dưới sàn 5%
    const nv = {
      tenDangNhap: 'thu_ngan_2',
      hoTen: 'Thu ngân 2',
      maVaiTro: 'THU_NGAN',
      soDienThoai: null,
      trangThai: 'CHO_KICH_HOAT',
    }
    await t.same('POST', '/nguoi-dung', CHU, nv)
    await t.same('POST', '/nguoi-dung', CHU, nv) // trùng tên đăng nhập
    await t.same('PUT', '/nguoi-dung/ND005', CHU, { ...nv, trangThai: 'KHOA' })
    await t.same('POST', '/nguoi-dung', QL, { ...nv, tenDangNhap: 'thu_ngan_3' }) // quản lý không quản lý người dùng
  })

  it('kịch bản đi đúng nhánh ở cả hai bên', () => {
    expect(t.history.filter((h) => !h.includes(' GET '))).toEqual([
      '200 POST /khuyen-mai/xem-truoc',
      '201 POST /khuyen-mai',
      '403 POST /khuyen-mai', // thu ngân
      '201 POST /ca-lam-viec',
      '201 POST /hoa-don', // KM tự áp
      '409 POST /hoa-don', // POS tính thiếu KM → TONG_TIEN_DA_THAY_DOI
      '409 PUT /khuyen-mai/KM_CH001_035', // đã có lượt dùng
      '200 POST /khuyen-mai/KM_CH001_035/trang-thai', // tạm dừng
      '201 POST /hoa-don', // không còn KM
      '200 POST /khuyen-mai/xem-truoc',
      '400 POST /khuyen-mai', // vi phạm sàn biên (bia)
      '201 POST /khuyen-mai', // lưu nháp
      '400 POST /khuyen-mai/KM_CH001_036/trang-thai', // kích hoạt bị chặn
      '201 POST /ai/de-xuat/AI-04/duyet', // → đơn đặt hàng NHÁP
      '400 POST /ai/de-xuat/AI-04/duyet', // đề xuất đã xử lý
      '400 POST /ai/de-xuat/AI-04/tu-choi', // thiếu lý do
      '200 POST /ai/de-xuat/AI-04/tu-choi',
      '403 POST /ai/de-xuat/AI-04/duyet', // thu ngân
      '400 POST /ai/de-xuat/AI-03/duyet', // vượt trần an toàn
      '201 POST /ai/de-xuat/AI-03/duyet', // → KM nháp theo lô
      '409 POST /ai/de-xuat/AI-03/duyet', // đã xử lý (phản hồi khớp lại lần chạy dù MongoDB lưu kiểu Date)
      '200 PUT /cua-hang/hien-tai',
      '403 PUT /cua-hang/hien-tai',
      '200 PUT /cau-hinh',
      '400 PUT /cau-hinh', // biên lãi gộp dưới sàn 5%
      '201 POST /nguoi-dung',
      '400 POST /nguoi-dung', // trùng tên đăng nhập
      '200 PUT /nguoi-dung/ND005', // khóa
      '403 POST /nguoi-dung', // quản lý
    ])
  })
})

describe('B5 — sau chuỗi ghi: đọc / báo cáo giống hệt, dữ liệu nhất quán', () => {
  it.each([
    '/khuyen-mai',
    '/khuyen-mai?tinhTrang=NHAP',
    '/khuyen-mai/KM_CH001_035',
    '/khuyen-mai/KM_CH001_036',
    '/khuyen-mai/KM_CH001_037',
    '/khuyen-mai/dang-ap-dung',
    '/ai/tong-quan',
    '/ai/du-bao',
    '/ai/du-bao?maSKU=SP000644',
    '/ai/canh-bao-ton-kho',
    '/ai/canh-bao-ton-kho?mucDo=OUT_OF_STOCK',
    '/ai/de-xuat-nhap-hang',
    '/ai/de-xuat-giam-gia',
    '/ai/hieu-qua-khuyen-mai',
    '/ai/san-pham/SP000644',
    '/dat-hang-nhap',
    '/dat-hang-nhap/DHN000001',
    '/cua-hang/hien-tai',
    '/cau-hinh',
    '/nguoi-dung',
    '/bao-cao/tong-quan',
    '/bao-cao/cuoi-ngay',
    '/bao-cao/cuoi-ngay?ngay=2026-11-12',
    '/bao-cao/ban-hang',
    '/bao-cao/ban-hang?tuNgay=2026-10-01&denNgay=2026-11-13&nhom=tuan',
    '/bao-cao/ban-hang?tuNgay=2026-01-01&denNgay=2026-11-13&nhom=thang',
    '/bao-cao/hang-hoa',
    '/bao-cao/hang-hoa?orderBy=soLuong&pageSize=50',
    '/bao-cao/hang-hoa?maDanhMuc=DM_BANH_KEO',
    '/bao-cao/xuat-nhap-ton',
    '/bao-cao/xuat-nhap-ton?coPhatSinh=true',
    '/bao-cao/xuat-nhap-ton?tuNgay=2026-11-13&denNgay=2026-11-13&coPhatSinh=true',
    '/bao-cao/xuat-nhap-ton?maDanhMuc=DM_BANH_KEO&pageSize=100',
    '/bao-cao/han-su-dung',
  ])('GET %s', async (path) => {
    await t.same('GET', path, CHU)
  })

  it('quản lý / thu ngân xem báo cáo, AI theo quyền — giống hệt', async () => {
    await t.same('GET', '/bao-cao/tong-quan', QL)
    await t.same('GET', '/bao-cao/xuat-nhap-ton', QL)
    await t.same('GET', '/bao-cao/cuoi-ngay', TN)
    await t.same('GET', '/ai/de-xuat-nhap-hang', TN)
  })

  it('bất biến và đối soát đúng trên MongoDB', async () => {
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
