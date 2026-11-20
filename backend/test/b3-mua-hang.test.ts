/**
 * B3 — Mua hàng & đối tác trên MongoDB: chuỗi GHI (đặt hàng nhập → nhập một phần có HSD → nhập theo thùng có chiết
 * khấu + chi phí → kết thúc đơn → trả hàng nhập → trả nợ NCC; NCC, điều kiện mua, khách hàng, nhóm khách) chạy song song
 * trên bản demo và backend từ cùng dữ liệu (seed + 300 khách mô phỏng) → MỌI phản hồi giống hệt. Sau đó: bất biến dữ liệu
 * của web (công nợ NCC = sổ công nợ, hàng chờ nhập = phần còn lại của đơn đã gửi, lô ↔ phiếu nhập…) và đối soát kho đúng.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const CHU = 'CHU_CUA_HANG'
const KHO = 'THU_KHO'

beforeAll(async () => {
  be = await startBackend('rsmart_test_b3', { demoCustomers: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const dongNhap = (
  o: Partial<Record<string, unknown>> & { maSKU: string; maDonVi: string; soLuong: string },
) => ({
  donGia: 15_500,
  giamGia: 0,
  ngaySanXuat: '2026-11-01',
  hanSuDung: '2027-05-01',
  soLoNhaSanXuat: null,
  ...o,
})

describe('B3 — mua hàng: backend trả đúng như bản demo trên cả chuỗi ghi', () => {
  it('đặt hàng nhập: lưu nháp → sửa + gửi NCC → hủy một đơn khác; lỗi', async () => {
    const dhn = await t.same('POST', '/dat-hang-nhap', CHU, {
      maNhaCungCap: 'NCC034',
      ngayDuKienGiao: '2026-11-15',
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '20', donGiaDuKien: 15_000 }],
      ghiChu: 'Đơn bánh tuần 46',
      trangThai: 'NHAP',
    })
    expect(dhn).toMatchObject({
      status: 201,
      body: { data: { maDatHangNhap: 'DHN000001', trangThai: 'NHAP' } },
    })
    const sent = await t.same('PUT', '/dat-hang-nhap/DHN000001', CHU, {
      maNhaCungCap: 'NCC034',
      ngayDuKienGiao: '2026-11-15',
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '30', donGiaDuKien: 15_000 }],
      ghiChu: 'Đơn bánh tuần 46',
      trangThai: 'DA_GUI',
    })
    expect(sent.body).toMatchObject({ data: { trangThai: 'DA_GUI' } })
    // Đơn đã gửi không sửa được
    await t.same('PUT', '/dat-hang-nhap/DHN000001', CHU, {
      maNhaCungCap: 'NCC034',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGiaDuKien: 15_000 }],
      ghiChu: null,
      trangThai: 'DA_GUI',
    })
    await t.same('POST', '/dat-hang-nhap', CHU, {
      maNhaCungCap: 'NCC020',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000580', maDonVi: 'THUNG', soLuong: '5', donGiaDuKien: 200_000 }],
      ghiChu: null,
      trangThai: 'DA_GUI',
    })
    await t.same('POST', '/dat-hang-nhap/DHN000002/huy', CHU, { lyDo: '' })
    await t.same('POST', '/dat-hang-nhap/DHN000002/huy', CHU, { lyDo: 'NCC hết hàng' })
    // NCC không tồn tại, thu ngân không có quyền
    await t.same('POST', '/dat-hang-nhap', CHU, {
      maNhaCungCap: 'NCC999',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGiaDuKien: 15_000 }],
      ghiChu: null,
      trangThai: 'NHAP',
    })
    await t.same('POST', '/dat-hang-nhap', 'THU_NGAN', {
      maNhaCungCap: 'NCC034',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGiaDuKien: 15_000 }],
      ghiChu: null,
      trangThai: 'NHAP',
    })
  })

  it('nhập hàng: nhận một phần đơn (lô mới có HSD, giá vốn BQ, công nợ) → phiếu tạm theo thùng → hoàn thành; lỗi', async () => {
    const pn1 = await t.same('POST', '/phieu-nhap', KHO, {
      maNhaCungCap: 'NCC034',
      maDatHangNhap: 'DHN000001',
      chiTiet: [dongNhap({ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '12' })],
      giamGiaPhieu: 0,
      chiPhiNhap: 0,
      daTra: 50_000,
      phuongThucTra: 'TIEN_MAT',
      ghiChu: null,
      hoanThanh: true,
    })
    expect(pn1).toMatchObject({
      status: 201,
      body: { data: { maPhieuNhap: 'PN000027', trangThai: 'HOAN_THANH' } },
    })
    // Thiếu HSD cho hàng theo dõi hạn → lỗi theo dòng
    await t.same('POST', '/phieu-nhap', KHO, {
      maNhaCungCap: 'NCC034',
      maDatHangNhap: null,
      chiTiet: [dongNhap({ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', hanSuDung: null })],
      giamGiaPhieu: 0,
      chiPhiNhap: 0,
      daTra: 0,
      phuongThucTra: 'TIEN_MAT',
      ghiChu: null,
      hoanThanh: true,
    })
    // Phiếu tạm theo THÙNG (24 lon), chiết khấu dòng + chiết khấu phiếu + chi phí nhập phân bổ
    const draft = {
      maNhaCungCap: 'NCC020',
      maDatHangNhap: null,
      chiTiet: [
        dongNhap({ maSKU: 'SP000580', maDonVi: 'THUNG', soLuong: '2', donGia: 192_000, giamGia: 4_000 }),
      ],
      giamGiaPhieu: 6_000,
      chiPhiNhap: 10_000,
      daTra: 0,
      phuongThucTra: 'CHUYEN_KHOAN',
      ghiChu: 'Coca thùng',
      hoanThanh: false,
    }
    await t.same('POST', '/phieu-nhap', CHU, draft)
    await t.same('PUT', '/phieu-nhap/PN000028', CHU, { ...draft, hoanThanh: true })
    await t.same('POST', '/phieu-nhap/PN000028/huy', CHU, { lyDo: 'Nhầm' }) // đã nhập kho → không hủy được
    // Phiếu tạm khác rồi hủy; trả quá tổng
    await t.same('POST', '/phieu-nhap', CHU, { ...draft, ghiChu: 'Sẽ hủy' })
    await t.same('POST', '/phieu-nhap/PN000029/huy', CHU, { lyDo: 'Nhập trùng' })
    await t.same('POST', '/phieu-nhap', CHU, { ...draft, daTra: 99_000_000, hoanThanh: true })
    // Kết thúc đơn đặt hàng còn thiếu
    const fin = await t.same('POST', '/dat-hang-nhap/DHN000001/ket-thuc', CHU)
    expect(fin.body).toMatchObject({ data: { trangThai: 'HOAN_THANH' } })
  })

  it('trả hàng nhập + trả nợ nhà cung cấp; lỗi', async () => {
    const lots = (await t.backend('GET', '/lo-hang?maSKU=SP000001&conTon=true', CHU)).body as {
      data: Array<{ maLoHang: string; maChungTuNhap: string | null }>
    }
    const lot = lots.data.find((l) => l.maChungTuNhap === 'PN000027')
    expect(lot, 'lô của PN000027').toBeTruthy()
    const thn = await t.same('POST', '/tra-hang-nhap', KHO, {
      maNhaCungCap: 'NCC034',
      maPhieuNhapGoc: 'PN000027',
      chiTiet: [{ maLoHang: lot?.maLoHang, soLuongQuyDoi: '3', donGiaTra: 15_500 }],
      nccDaHoanTien: 0,
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: 'Hộp móp',
    })
    expect(thn.status).toBe(201)
    await t.same('POST', '/tra-hang-nhap', KHO, {
      maNhaCungCap: 'NCC034',
      maPhieuNhapGoc: 'PN000027',
      chiTiet: [{ maLoHang: lot?.maLoHang, soLuongQuyDoi: '500', donGiaTra: 15_500 }],
      nccDaHoanTien: 0,
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    })
    await t.same('POST', '/nha-cung-cap/NCC034/thanh-toan', CHU, {
      soTien: 20_000,
      phuongThuc: 'TIEN_MAT',
      ghiChu: 'Trả bớt',
    })
    await t.same('POST', '/nha-cung-cap/NCC034/thanh-toan', CHU, {
      soTien: 999_000_000,
      phuongThuc: 'TIEN_MAT',
      ghiChu: null,
    })
    await t.same('POST', '/nha-cung-cap/NCC021/thanh-toan', CHU, {
      soTien: 1_000,
      phuongThuc: 'TIEN_MAT',
      ghiChu: null,
    })
  })
})

describe('B3 — đối tác: nhà cung cấp, điều kiện mua, khách hàng, nhóm khách', () => {
  it('nhà cung cấp: thêm → sửa → điều kiện mua theo SKU; lỗi', async () => {
    const ncc = await t.same('POST', '/nha-cung-cap', CHU, {
      tenNhaCungCap: 'Công ty TNHH Thực phẩm Sông Hàn',
      soDienThoai: '0236 3888 999', // máy bàn Đà Nẵng 11 số (DMC-20)
      email: 'lienhe@songhan.example',
      diaChi: '12 Bạch Đằng, Đà Nẵng',
      maSoThue: '0401234567',
      dangHopTac: true,
      ghiChu: null,
    })
    expect(ncc.status).toBe(201)
    const ma = (ncc.body as { data: { maNhaCungCap: string } }).data.maNhaCungCap
    await t.same('PUT', `/nha-cung-cap/${ma}`, CHU, {
      tenNhaCungCap: 'Công ty TNHH Thực phẩm Sông Hàn',
      soDienThoai: '0236 3888 999',
      email: null,
      diaChi: '12 Bạch Đằng, Đà Nẵng',
      maSoThue: '0401234567',
      dangHopTac: true,
      ghiChu: 'Giao thứ 2, 5',
    })
    await t.same('PUT', `/nha-cung-cap/${ma}/san-pham`, CHU, {
      maSKU: 'SP000580',
      maDonViNhap: 'THUNG',
      giaNhapGanNhat: 8_200,
      moq: '24',
      quyCachDongGoi: '24',
      leadTimeNgay: 2,
      nguonLeadTime: 'CONTRACTED',
      lichGiao: [1, 4],
      laNhaCungCapChinh: false,
    })
    await t.same('POST', '/nha-cung-cap', CHU, {
      tenNhaCungCap: '',
      soDienThoai: null,
      email: 'sai-email',
      diaChi: null,
      maSoThue: null,
      dangHopTac: true,
      ghiChu: null,
    })
  })

  it('khách hàng & nhóm khách: thêm → sửa → trùng SĐT; nhóm mới', async () => {
    const nhom = await t.same('POST', '/nhom-khach-hang', CHU, {
      tenNhom: 'Khách sỉ',
      moTa: 'Mua theo thùng',
    })
    const maNhom = (nhom.body as { data: { maNhom: string } }).data.maNhom
    await t.same('PUT', `/nhom-khach-hang/${maNhom}`, CHU, { tenNhom: 'Khách sỉ', moTa: null })
    const body = {
      tenKhachHang: 'Trần Thị Thu',
      soDienThoai: '0905 111 222',
      maNhom,
      gioiTinh: 'NU',
      ngaySinh: '1990-05-20',
      diaChi: null,
      email: null,
      ghiChu: null,
      dangHoatDong: true,
    }
    const kh = await t.same('POST', '/khach-hang', 'THU_NGAN', body)
    expect(kh).toMatchObject({ status: 201, body: { data: { maKhachHang: 'KH000301' } } })
    await t.same('PUT', '/khach-hang/KH000301', 'THU_NGAN', { ...body, diaChi: '5 Lê Duẩn' })
    await t.same('POST', '/khach-hang', 'THU_NGAN', { ...body, tenKhachHang: 'Người khác' }) // trùng SĐT
    await t.same('POST', '/khach-hang', 'THU_NGAN', { ...body, soDienThoai: '0236 3888 111' }) // khách: chỉ 10 số
  })
})

describe('B3 — sau chuỗi ghi: đọc giống hệt, dữ liệu nhất quán', () => {
  it.each([
    '/dat-hang-nhap',
    '/dat-hang-nhap/DHN000001',
    '/dat-hang-nhap/DHN000002',
    '/phieu-nhap',
    '/phieu-nhap/PN000027',
    '/phieu-nhap/PN000028',
    '/phieu-nhap/PN000029',
    '/tra-hang-nhap',
    '/tra-hang-nhap/THN000001',
    '/nha-cung-cap',
    '/nha-cung-cap/NCC034',
    '/nha-cung-cap/NCC034/cong-no',
    '/nha-cung-cap/NCC020/cong-no',
    '/nha-cung-cap/NCC041/san-pham',
    '/nha-cung-cap/NCC034/san-pham',
    '/khach-hang',
    '/khach-hang?q=0905',
    '/khach-hang/KH000301',
    '/nhom-khach-hang',
    '/so-quy',
    '/san-pham/SP000001',
    '/san-pham/SP000580',
    '/san-pham/SP000001/the-kho',
    '/san-pham/SP000580/the-kho',
    '/lo-hang?maSKU=SP000580',
  ])('GET %s', async (path) => {
    await t.same('GET', path, CHU)
  })

  it('thu ngân xem đối tác: không có giá nhập/công nợ (API tự lọc) — giống hệt', async () => {
    await t.same('GET', '/nha-cung-cap/NCC034/san-pham', 'THU_NGAN')
    await t.same('GET', '/khach-hang/KH000301', 'THU_NGAN')
  })

  it('kịch bản đi đúng nhánh (thành công / lỗi có chủ đích) ở cả hai bên', () => {
    expect(t.history.filter((h) => !h.includes(' GET '))).toEqual([
      '201 POST /dat-hang-nhap',
      '200 PUT /dat-hang-nhap/DHN000001',
      '409 PUT /dat-hang-nhap/DHN000001', // đơn đã gửi không sửa
      '201 POST /dat-hang-nhap',
      '400 POST /dat-hang-nhap/DHN000002/huy', // thiếu lý do hủy
      '200 POST /dat-hang-nhap/DHN000002/huy',
      '400 POST /dat-hang-nhap', // NCC không tồn tại
      '403 POST /dat-hang-nhap', // thu ngân
      '201 POST /phieu-nhap', // nhận một phần đơn
      '400 POST /phieu-nhap', // thiếu HSD
      '201 POST /phieu-nhap', // phiếu tạm theo thùng
      '200 PUT /phieu-nhap/PN000028',
      '409 POST /phieu-nhap/PN000028/huy', // đã nhập kho → dùng trả hàng nhập
      '201 POST /phieu-nhap',
      '200 POST /phieu-nhap/PN000029/huy',
      '400 POST /phieu-nhap', // trả quá tổng
      '200 POST /dat-hang-nhap/DHN000001/ket-thuc',
      '201 POST /tra-hang-nhap',
      '400 POST /tra-hang-nhap', // trả quá tồn lô
      '200 POST /nha-cung-cap/NCC034/thanh-toan',
      '400 POST /nha-cung-cap/NCC034/thanh-toan', // trả quá dư nợ
      '409 POST /nha-cung-cap/NCC021/thanh-toan', // không còn nợ
      '201 POST /nha-cung-cap',
      '200 PUT /nha-cung-cap/NCC041',
      '200 PUT /nha-cung-cap/NCC041/san-pham',
      '400 POST /nha-cung-cap', // tên rỗng, email sai
      '201 POST /nhom-khach-hang',
      '200 PUT /nhom-khach-hang/NKH_KHACH_SI',
      '201 POST /khach-hang',
      '200 PUT /khach-hang/KH000301',
      '400 POST /khach-hang', // trùng SĐT
      '400 POST /khach-hang', // máy bàn 11 số không dùng cho khách
    ])
  })

  it('bất biến dữ liệu đúng trên MongoDB và bản demo; đối soát kho khớp', async () => {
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
