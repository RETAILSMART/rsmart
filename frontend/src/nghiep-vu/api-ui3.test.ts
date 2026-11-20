/**
 * Test hợp đồng Sprint UI-3: mua hàng (đặt hàng → nhập hàng → trả hàng nhập → trả nợ NCC), khách hàng,
 * khuyến mại (tạo, rào chắn biên, POS tự áp dụng, quà tặng nhân bội), sổ quỹ. Sau mỗi luồng kiểm lại toàn bộ bất biến.
 * "Hôm nay" cố định 13/11/2026 (vite.config.ts).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  CaLamViec,
  CongNoNccDong,
  DatHangNhap,
  HoaDon,
  HoaDonBody,
  ItemResponse,
  KhachHang,
  KhachHangChiTiet,
  KhachHangListMeta,
  KhuyenMai,
  KhuyenMaiBody,
  KhuyenMaiXemTruoc,
  ListResponse,
  NccSanPham,
  NhaCungCap,
  PhieuNhap,
  PhieuNhapBody,
  PhieuThuChi,
  SanPhamChiTiet,
  SoQuyListMeta,
  TheKhoDong,
  TraHangNhap,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { assertInvariants, assertPurchaseInvariants } from '../test/invariants.ts'
import { collection } from './db.ts'

afterEach(() => resetDemoSession())

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect(err).toMatchObject({ status, code })
  return err as ApiError
}
const allInvariants = async () => {
  await assertInvariants()
  await assertPurchaseInvariants()
}
const product = (sku: string) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${sku}`).then((r) => r.data)
const supplier = (ma: string) => apiGet<ItemResponse<NhaCungCap>>(`/nha-cung-cap/${ma}`).then((r) => r.data)

const receiptLine = (over: Partial<PhieuNhapBody['chiTiet'][number]> = {}) => ({
  maSKU: 'SP000013',
  maDonVi: 'HOP',
  soLuong: '24',
  donGia: 33_000,
  giamGia: 0,
  ngaySanXuat: '2026-10-01',
  hanSuDung: '2027-12-31',
  soLoNhaSanXuat: 'L2610A',
  ...over,
})
const receipt = (over: Partial<PhieuNhapBody> = {}): PhieuNhapBody => ({
  maNhaCungCap: 'NCC021',
  maDatHangNhap: null,
  chiTiet: [receiptLine()],
  giamGiaPhieu: 0,
  chiPhiNhap: 24_000,
  daTra: 500_000,
  phuongThucTra: 'TIEN_MAT',
  ghiChu: null,
  hoanThanh: true,
  ...over,
})
const saveReceipt = (body: PhieuNhapBody, ma?: string) =>
  apiSend<ItemResponse<PhieuNhap>>(ma ? 'PUT' : 'POST', ma ? `/phieu-nhap/${ma}` : '/phieu-nhap', body).then(
    (r) => r.data,
  )

describe('Nhập hàng (plan.md 2.13 — DoD: nhập 1 lô sữa có HSD làm tồn và giá vốn đổi đúng)', () => {
  it('tạo lô mới, tồn tăng, giá vốn BQ di động, thẻ kho, công nợ NCC, phiếu chi quỹ chung, giá nhập gần nhất', async () => {
    const before = await product('SP000013')
    expect(before.tonKho.soLuongTon).toBe('79')
    expect(before.giaVonBinhQuan).toBe(35_000)

    const pn = await saveReceipt(receipt())
    expect(pn).toMatchObject({
      maPhieuNhap: 'PN000027',
      trangThai: 'HOAN_THANH',
      tongTienHang: 792_000,
      tongCong: 816_000,
      daTra: 500_000,
      conNo: 316_000,
    })
    const lot = pn.chiTiet[0]?.maLoHang
    expect(lot).toBe('LH202611_0001')

    const after = await product('SP000013')
    expect(after.tonKho.soLuongTon).toBe('103')
    // (79 × 35.000 + 816.000) / 103 = 34.766,99 → 34.767
    expect(after.giaVonBinhQuan).toBe(34_767)
    const newLot = after.lo.find((l) => l.maLoHang === lot)
    expect(newLot).toMatchObject({
      soLuongNhap: '24',
      soLuongTon: '24',
      hanSuDung: '2027-12-31',
      ngaySanXuat: '2026-10-01',
      giaNhap: 34_000,
      maNhaCungCap: 'NCC021',
      banDuoc: true,
    })

    const theKho = await apiGet<ListResponse<TheKhoDong>>('/san-pham/SP000013/the-kho').then((r) => r.data)
    expect(theKho[0]).toMatchObject({
      loaiGiaoDich: 'NHAP_HANG',
      maChungTu: 'PN000027',
      soLuongThayDoi: '24',
      tonSauGiaoDich: '103',
      giaVonDonVi: 34_000,
    })

    expect((await supplier('NCC021')).congNo).toBe(316_000)
    const chi = (await collection('So_quy')).filter((q) => q.maChungTuLienQuan === 'PN000027')
    expect(chi).toMatchObject([
      { loaiPhieu: 'CHI', nhomThuChi: 'NHAP_HANG', soTien: 500_000, phuongThuc: 'TIEN_MAT', maCa: null },
    ])
    const ncsp = (await apiGet<ItemResponse<NccSanPham[]>>('/nha-cung-cap/NCC021/san-pham')).data
    expect(ncsp.find((r) => r.maSKU === 'SP000013')?.giaNhapGanNhat).toBe(34_000)
    await allInvariants()
  })

  it('phiếu tạm (chưa có lô) → sửa → hoàn thành; hủy phiếu tạm không đổi tồn', async () => {
    const draft = await saveReceipt(receipt({ hoanThanh: false, daTra: 0 }))
    expect(draft.trangThai).toBe('PHIEU_TAM')
    expect(draft.chiTiet[0]?.maLoHang).toBeNull()
    expect((await product('SP000013')).tonKho.soLuongTon).toBe('79')
    const done = await saveReceipt(
      receipt({ chiTiet: [receiptLine({ soLuong: '10' })], chiPhiNhap: 0, daTra: 0 }),
      draft.maPhieuNhap,
    )
    expect(done).toMatchObject({ maPhieuNhap: draft.maPhieuNhap, trangThai: 'HOAN_THANH', conNo: 330_000 })
    await expectError(saveReceipt(receipt(), draft.maPhieuNhap), 409, 'PHIEU_DA_CHOT')
    await expectError(
      apiSend('POST', `/phieu-nhap/${draft.maPhieuNhap}/huy`, { lyDo: 'x' }),
      409,
      'PHIEU_DA_CHOT',
    )

    const d2 = await saveReceipt(receipt({ hoanThanh: false }))
    await apiSend('POST', `/phieu-nhap/${d2.maPhieuNhap}/huy`, { lyDo: 'Nhập nhầm' })
    expect((await apiGet<ItemResponse<PhieuNhap>>(`/phieu-nhap/${d2.maPhieuNhap}`)).data.trangThai).toBe(
      'DA_HUY',
    )
    expect((await product('SP000013')).tonKho.soLuongTon).toBe('89')
    await allInvariants()
  })

  it('đơn vị quy đổi: nhập 2 thùng Coca = 48 lon; giảm giá phiếu phân bổ vào giá vốn', async () => {
    const pn = await saveReceipt(
      receipt({
        maNhaCungCap: 'NCC020',
        chiTiet: [
          receiptLine({
            maSKU: 'SP000580',
            maDonVi: 'THUNG',
            soLuong: '2',
            donGia: 200_000,
            hanSuDung: '2027-06-30',
          }),
        ],
        giamGiaPhieu: 16_000,
        chiPhiNhap: 0,
        daTra: 384_000,
        phuongThucTra: 'CHUYEN_KHOAN',
      }),
    )
    expect(pn.chiTiet[0]).toMatchObject({ soLuongQuyDoi: '48', thanhTien: 400_000 })
    const coca = await product('SP000580')
    expect(coca.lo.find((l) => l.maLoHang === pn.chiTiet[0]?.maLoHang)?.giaNhap).toBe(8_000) // 384.000 / 48
    // (45 × 8.500 + 384.000) / 93 = 8.241,9 → 8.242
    expect(coca.giaVonBinhQuan).toBe(8_242)
    expect((await supplier('NCC020')).congNo).toBe(0)
    await allInvariants()
  })

  it('từ chối dữ liệu sai: HSD bắt buộc/đã qua, NSX sau ngày nhập, số lẻ, trả quá tổng, NCC ngừng hợp tác', async () => {
    const err = await expectError(
      saveReceipt(
        receipt({
          chiTiet: [
            receiptLine({ hanSuDung: null }),
            receiptLine({ hanSuDung: '2026-11-13' }),
            receiptLine({ ngaySanXuat: '2026-11-14' }),
            receiptLine({ soLuong: '1.5' }),
            receiptLine({ maDonVi: 'THUNG' }),
          ],
        }),
      ),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(Object.keys(err.fieldErrors).sort()).toEqual([
      'chiTiet.0.hanSuDung',
      'chiTiet.1.hanSuDung',
      'chiTiet.2.ngaySanXuat',
      'chiTiet.3.soLuong',
      'chiTiet.4.maDonVi',
    ])
    await expectError(saveReceipt(receipt({ daTra: 900_000 })), 400, 'DU_LIEU_KHONG_HOP_LE')
    const ncc = await supplier('NCC021')
    await apiSend('PUT', '/nha-cung-cap/NCC021', { ...ncc, dangHopTac: false })
    await expectError(saveReceipt(receipt()), 400, 'DU_LIEU_KHONG_HOP_LE')
    expect((await product('SP000013')).tonKho.soLuongTon).toBe('79')
    await allInvariants()
  })
})

describe('Đặt hàng nhập (plan.md 2.12)', () => {
  const po = (trangThai: 'NHAP' | 'DA_GUI') =>
    apiSend<ItemResponse<DatHangNhap>>('POST', '/dat-hang-nhap', {
      maNhaCungCap: 'NCC020',
      ngayDuKienGiao: '2026-11-15',
      chiTiet: [{ maSKU: 'SP000580', maDonVi: 'THUNG', soLuong: '2', donGiaDuKien: 200_000 }],
      ghiChu: null,
      trangThai,
    }).then((r) => r.data)

  it('gửi đơn → hàng chờ nhập; nhập theo đơn một phần → nhận một phần; kết thúc → hết chờ nhập', async () => {
    const d = await po('DA_GUI')
    expect(d).toMatchObject({ maDatHangNhap: 'DHN000001', trangThai: 'DA_GUI', tongTienDuKien: 400_000 })
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('48')
    await expectError(
      apiSend('PUT', `/dat-hang-nhap/${d.maDatHangNhap}`, {
        maNhaCungCap: 'NCC020',
        ngayDuKienGiao: null,
        chiTiet: [{ maSKU: 'SP000580', maDonVi: 'LON', soLuong: '1', donGiaDuKien: 1 }],
        ghiChu: null,
        trangThai: 'NHAP',
      }),
      409,
      'DON_DA_GUI',
    )

    await saveReceipt(
      receipt({
        maNhaCungCap: 'NCC020',
        maDatHangNhap: d.maDatHangNhap,
        chiTiet: [
          receiptLine({
            maSKU: 'SP000580',
            maDonVi: 'LON',
            soLuong: '30',
            donGia: 8_000,
            hanSuDung: '2027-06-30',
          }),
        ],
        chiPhiNhap: 0,
        daTra: 0,
      }),
    )
    const partial = (await apiGet<ItemResponse<DatHangNhap>>(`/dat-hang-nhap/${d.maDatHangNhap}`)).data
    expect(partial).toMatchObject({ trangThai: 'NHAN_MOT_PHAN', phieuNhap: [{ maPhieuNhap: 'PN000027' }] })
    expect(partial.chiTiet[0]?.soLuongQuyDoiDaNhan).toBe('30')
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('18')
    await expectError(
      apiSend('POST', `/dat-hang-nhap/${d.maDatHangNhap}/huy`, { lyDo: 'x' }),
      409,
      'KHONG_HUY_DUOC',
    )
    await apiSend('POST', `/dat-hang-nhap/${d.maDatHangNhap}/ket-thuc`)
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('0')
    expect((await supplier('NCC020')).congNo).toBe(240_000)
    await allInvariants()
  })

  it('đơn nháp không ảnh hưởng tồn; hủy đơn đã gửi trả lại hàng chờ nhập; nhập theo đơn đã hủy bị chặn', async () => {
    const draft = await po('NHAP')
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('0')
    const sent = await apiSend<ItemResponse<DatHangNhap>>('PUT', `/dat-hang-nhap/${draft.maDatHangNhap}`, {
      maNhaCungCap: 'NCC020',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000580', maDonVi: 'LON', soLuong: '12', donGiaDuKien: 8_000 }],
      ghiChu: null,
      trangThai: 'DA_GUI',
    }).then((r) => r.data)
    expect(sent.trangThai).toBe('DA_GUI')
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('12')
    await apiSend('POST', `/dat-hang-nhap/${sent.maDatHangNhap}/huy`, { lyDo: 'NCC hết hàng' })
    expect((await product('SP000580')).tonKho.soLuongDatHangChoNhap).toBe('0')
    await expectError(
      saveReceipt(
        receipt({
          maNhaCungCap: 'NCC020',
          maDatHangNhap: sent.maDatHangNhap,
          chiTiet: [receiptLine({ maSKU: 'SP000580', maDonVi: 'LON', hanSuDung: '2027-06-30' })],
        }),
      ),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await allInvariants()
  })
})

describe('Trả hàng nhập & công nợ NCC (plan.md 2.14, 2.11)', () => {
  it('trả theo lô: tồn giảm, giá vốn BQ giữ nguyên, NCC hoàn một phần, phần còn lại trừ công nợ; trả nợ; sổ công nợ', async () => {
    const pn = await saveReceipt(receipt())
    const lot = pn.chiTiet[0]?.maLoHang as string
    const bq = (await product('SP000013')).giaVonBinhQuan
    const thn = await apiSend<ItemResponse<TraHangNhap>>('POST', '/tra-hang-nhap', {
      maNhaCungCap: 'NCC021',
      maPhieuNhapGoc: pn.maPhieuNhap,
      chiTiet: [{ maLoHang: lot, soLuongQuyDoi: '4', donGiaTra: 34_000 }],
      nccDaHoanTien: 36_000,
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: 'Hộp móp',
    }).then((r) => r.data)
    expect(thn).toMatchObject({ maTraHangNhap: 'THN000001', tongTien: 136_000, nccDaHoanTien: 36_000 })
    const after = await product('SP000013')
    expect(after.tonKho.soLuongTon).toBe('99')
    expect(after.giaVonBinhQuan).toBe(bq)
    expect((await supplier('NCC021')).congNo).toBe(216_000)
    const hoan = (await collection('So_quy')).find((q) => q.maChungTuLienQuan === 'THN000001')
    expect(hoan).toMatchObject({ loaiPhieu: 'THU', nhomThuChi: 'NCC_HOAN_TIEN', soTien: 36_000, maCa: null })

    // Sai: lô của NCC khác, vượt tồn lô
    const other = (await product('SP000013')).lo.find(
      (l) => l.maNhaCungCap !== 'NCC021' && l.soLuongTon !== '0',
    )
    const err = await expectError(
      apiSend('POST', '/tra-hang-nhap', {
        maNhaCungCap: 'NCC021',
        maPhieuNhapGoc: null,
        chiTiet: [
          { maLoHang: other?.maLoHang ?? 'LH000000_0000', soLuongQuyDoi: '1', donGiaTra: 1 },
          { maLoHang: lot, soLuongQuyDoi: '21', donGiaTra: 1 },
        ],
        nccDaHoanTien: 0,
        phuongThucHoan: 'TIEN_MAT',
        ghiChu: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(Object.keys(err.fieldErrors).sort()).toEqual(['chiTiet.0.maLoHang', 'chiTiet.1.soLuongQuyDoi'])

    // Trả nợ NCC (quỹ chung) — không quá số còn nợ
    await expectError(
      apiSend('POST', '/nha-cung-cap/NCC021/thanh-toan', {
        soTien: 216_001,
        phuongThuc: 'TIEN_MAT',
        ghiChu: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const paid = await apiSend<ItemResponse<{ nhaCungCap: NhaCungCap; maPhieu: string }>>(
      'POST',
      '/nha-cung-cap/NCC021/thanh-toan',
      { soTien: 216_000, phuongThuc: 'CHUYEN_KHOAN', ghiChu: null },
    ).then((r) => r.data)
    expect(paid.nhaCungCap.congNo).toBe(0)
    await expectError(
      apiSend('POST', '/nha-cung-cap/NCC021/thanh-toan', { soTien: 1, phuongThuc: 'TIEN_MAT', ghiChu: null }),
      409,
      'KHONG_CON_NO',
    )
    const so = (await apiGet<ItemResponse<CongNoNccDong[]>>('/nha-cung-cap/NCC021/cong-no')).data
    expect(so.map((r) => [r.loai, r.tang, r.giam, r.duNo])).toEqual([
      ['NHAP_HANG', 316_000, 0, 316_000],
      ['TRA_HANG_NHAP', 0, 100_000, 216_000],
      ['TRA_NO', 0, 216_000, 0],
    ])
    // Phiếu chi trả nợ do hệ thống sinh — không hủy tay được
    await expectError(
      apiSend('POST', `/so-quy/${paid.maPhieu}/huy`, { lyDo: 'x' }),
      409,
      'PHIEU_THEO_CHUNG_TU',
    )
    await allInvariants()
  })
})

describe('Nhà cung cấp & điều kiện mua', () => {
  it('thêm/sửa NCC; điều kiện mua: 1 NCC chính / SKU, lead time có nguồn', async () => {
    const created = await apiSend<ItemResponse<NhaCungCap>>('POST', '/nha-cung-cap', {
      tenNhaCungCap: 'Công ty TNHH Sữa Miền Trung',
      soDienThoai: '0905 123 456',
      email: null,
      diaChi: null,
      maSoThue: '0401234567',
      dangHopTac: true,
      ghiChu: null,
    }).then((r) => r.data)
    expect(created).toMatchObject({
      maNhaCungCap: 'NCC041',
      soDienThoai: '0905123456',
      congNo: 0,
      loaiDuLieu: 'THAT',
    })
    await expectError(
      apiSend('POST', '/nha-cung-cap', { ...created, maSoThue: '123' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const row = await apiSend<ItemResponse<NccSanPham>>('PUT', '/nha-cung-cap/NCC041/san-pham', {
      maSKU: 'SP000013',
      maDonViNhap: 'HOP',
      giaNhapGanNhat: 34_000,
      moq: '24',
      quyCachDongGoi: '12',
      leadTimeNgay: 2,
      nguonLeadTime: 'CONTRACTED',
      lichGiao: [4, 1],
      laNhaCungCapChinh: true,
    }).then((r) => r.data)
    expect(row).toMatchObject({ laNhaCungCapChinh: true, lichGiao: [1, 4], moq: '24' })
    const mains = (await collection('NCC_San_pham')).filter(
      (r) => r.maSKU === 'SP000013' && r.laNhaCungCapChinh,
    )
    expect(mains.map((r) => r.maNhaCungCap)).toEqual(['NCC041'])
    await expectError(
      apiSend('PUT', '/nha-cung-cap/NCC041/san-pham', {
        ...row,
        maSKU: 'SP000013',
        maDonViNhap: 'HOP',
        leadTimeNgay: 3,
        nguonLeadTime: 'UNKNOWN',
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const list = await apiGet<ListResponse<NhaCungCap>>('/nha-cung-cap', { q: 'mien trung' })
    expect(list.data.map((n) => n.maNhaCungCap)).toEqual(['NCC041'])
    const bySupplier = await apiGet<ListResponse<{ maSKU: string }>>('/san-pham', { maNhaCungCap: 'NCC041' })
    expect(bySupplier.data.map((s) => s.maSKU)).toEqual(['SP000013'])
  })
})

describe('Khách hàng (plan.md 2.15)', () => {
  it('300 khách mô phỏng; tìm theo tên không dấu / SĐT; thêm khách: SĐT duy nhất; sửa; nhóm khách', async () => {
    const all = await apiGet<ListResponse<KhachHang, KhachHangListMeta>>('/khach-hang', { pageSize: 5 })
    expect(all.meta.total).toBe(300)
    expect(all.meta.tongHop.coDuLieuMoPhong).toBe(true)
    const first = all.data[0] as KhachHang
    expect(first.loaiDuLieu).toBe('MO_PHONG')
    const byPhone = await apiGet<ListResponse<KhachHang>>('/khach-hang', { q: first.soDienThoai?.slice(2) })
    expect(byPhone.data.map((k) => k.maKhachHang)).toContain(first.maKhachHang)

    const err = await expectError(
      apiSend('POST', '/khach-hang', { tenKhachHang: 'Khách mới', soDienThoai: first.soDienThoai }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(err.fieldErrors.soDienThoai).toMatch(first.maKhachHang)
    const kh = await apiSend<ItemResponse<KhachHangChiTiet>>('POST', '/khach-hang', {
      tenKhachHang: '  Trần   Văn Mới ',
      soDienThoai: '0000000001',
      maNhom: 'NKH_VIP',
    }).then((r) => r.data)
    expect(kh).toMatchObject({
      maKhachHang: 'KH000301',
      tenKhachHang: 'Trần Văn Mới',
      tenNhom: 'Khách VIP',
      loaiDuLieu: 'THAT',
      tongChiTieu: 0,
    })
    const edited = await apiSend<ItemResponse<KhachHang>>('PUT', '/khach-hang/KH000301', {
      ...kh,
      ngaySinh: '1990-05-20',
      maNhom: null,
    }).then((r) => r.data)
    expect(edited).toMatchObject({ ngaySinh: '1990-05-20', maNhom: null })
    const nhom = await apiSend<ItemResponse<{ maNhom: string }>>('POST', '/nhom-khach-hang', {
      tenNhom: 'Khách sỉ 2',
      moTa: null,
    }).then((r) => r.data)
    expect(nhom.maNhom).toBe('NKH_KHACH_SI')
    await expectError(
      apiSend('POST', '/nhom-khach-hang', { tenNhom: 'khách sỉ 2', moTa: null }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
  })
})

// ===================================================================== Khuyến mại + POS
let keySeq = 0
const key = () => `ui3-${Date.now()}-${++keySeq}`
const openShift = () =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 500_000, ghiChu: null }).then(
    (r) => r.data,
  )
const sell = (body: Partial<HoaDonBody> & Pick<HoaDonBody, 'chiTiet' | 'thanhToan'>) =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', {
    idempotencyKey: key(),
    giamGiaHoaDon: 0,
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
    ...body,
  }).then((r) => r.data)
const line = (maSKU: string, maDonVi: string, soLuong: string, donGia: number) => ({
  maSKU,
  maDonVi,
  soLuong,
  donGia,
  giamGiaDong: 0,
  lo: null,
})
const cash = (soTien: number) => [{ phuongThuc: 'TIEN_MAT' as const, soTien, maGiaoDich: null }]

const kmBody = (over: Partial<KhuyenMaiBody> = {}): KhuyenMaiBody => ({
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
const createKm = (body: KhuyenMaiBody) =>
  apiSend<ItemResponse<KhuyenMai>>('POST', '/khuyen-mai', body).then((r) => r.data)

describe('Khuyến mại (plan.md 2.16 — DoD: KM "giảm 10% bánh kẹo" tự áp dụng ở POS và ghi maKhuyenMai trên dòng)', () => {
  it('tạo & kích hoạt → POS tự áp dụng, dòng hóa đơn ghi maKhuyenMai + số tiền; lượt dùng; hủy hóa đơn trả lượt', async () => {
    const km = await createKm(kmBody())
    expect(km).toMatchObject({
      maKhuyenMai: 'KM_CH001_035',
      trangThai: 'KICH_HOAT',
      tinhTrang: 'DANG_CHAY',
      hieuLucTu: '2026-11-12T17:00:00.000Z',
      hieuLucDen: '2026-11-30T16:59:59.999Z',
    })
    expect(km.moTa).toMatch(/Giảm 10% mỗi dòng — Nhóm Bánh kẹo/)
    const active = (await apiGet<ItemResponse<KhuyenMai[]>>('/khuyen-mai/dang-ap-dung')).data
    expect(active.map((k) => k.maKhuyenMai)).toEqual(['KM_CH001_035'])

    await openShift()
    const coca = await product('SP000580')
    // Khách cần trả = 2 × 22.000 − 4.400 (KM) + 1 Coca (không thuộc nhóm)
    const hd = await sell({
      chiTiet: [line('SP000001', 'GOI', '2', 22_000), line('SP000580', 'LON', '1', coca.giaBan)],
      thanhToan: cash(44_000 - 4_400 + coca.giaBan),
    })
    expect(hd.chiTiet[0]?.khuyenMai).toEqual([
      { maKhuyenMai: 'KM_CH001_035', tenKhuyenMai: 'Giảm 10% bánh kẹo', soTienGiam: 4_400 },
    ])
    expect(hd.chiTiet[0]?.thanhTien).toBe(39_600)
    expect(hd.chiTiet[1]?.khuyenMai).toEqual([])
    expect(hd.tongThanhToan).toBe(39_600 + coca.giaBan)
    expect((await apiGet<ItemResponse<KhuyenMai>>('/khuyen-mai/KM_CH001_035')).data.soLuotDaDung).toBe(1)
    await allInvariants()

    // POS tính thiếu KM (KM vừa đổi) → 409 để POS tải lại KM, không ghi gì
    await expectError(
      sell({ chiTiet: [line('SP000001', 'GOI', '1', 22_000)], thanhToan: cash(22_000) }),
      409,
      'TONG_TIEN_DA_THAY_DOI',
    )

    // Đã có lượt dùng → không sửa quy tắc; tạm dừng → POS không áp nữa
    await expectError(apiSend('PUT', '/khuyen-mai/KM_CH001_035', kmBody()), 409, 'KM_KHONG_SUA_DUOC')
    await apiSend('POST', '/khuyen-mai/KM_CH001_035/trang-thai', { hanhDong: 'TAM_DUNG' })
    const hd2 = await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22_000)], thanhToan: cash(22_000) })
    expect(hd2.chiTiet[0]?.khuyenMai).toEqual([])

    await apiSend('POST', `/hoa-don/${hd.maHoaDon}/huy`, { lyDo: 'Khách đổi ý' })
    expect((await apiGet<ItemResponse<KhuyenMai>>('/khuyen-mai/KM_CH001_035')).data.soLuotDaDung).toBe(0)
    await allInvariants()
  })

  it('rào chắn biên: giảm 10% hóa đơn mọi hàng vi phạm ở bia → xem trước chỉ ra nhóm, kích hoạt bị chặn, lưu nháp được', async () => {
    const body = kmBody({
      tenKhuyenMai: 'Giảm 10% hóa đơn',
      hinhThuc: 'GIAM_GIA_HOA_DON',
      apDungCho: { loai: 'TAT_CA', maDanhMuc: [], baoGomDanhMucCon: false, maDanhMucLoaiTru: [], maSKU: [] },
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 200_000 },
    })
    const preview = (await apiSend<ItemResponse<KhuyenMaiXemTruoc>>('POST', '/khuyen-mai/xem-truoc', body))
      .data
    expect(preview.soViPham).toBeGreaterThan(0)
    expect(preview.nhomViPham.map((n) => n.maDanhMuc)).toContain('DM_BIA')
    expect(preview.mau[0]?.datSan).toBe(false)
    expect(preview.bienToiThieuPhanTram).toBe(5)
    const err = await expectError(createKm(body), 400, 'VI_PHAM_SAN_BIEN')
    expect(err.message).toMatch(/Bia/)
    const draft = await createKm({ ...body, kichHoat: false })
    expect(draft.trangThai).toBe('NHAP')
    await expectError(
      apiSend('POST', `/khuyen-mai/${draft.maKhuyenMai}/trang-thai`, { hanhDong: 'KICH_HOAT' }),
      400,
      'VI_PHAM_SAN_BIEN',
    )
    // Loại trừ các nhóm vi phạm → kích hoạt được
    const fixed = await apiSend<ItemResponse<KhuyenMai>>('PUT', `/khuyen-mai/${draft.maKhuyenMai}`, {
      ...body,
      apDungCho: { ...body.apDungCho, maDanhMucLoaiTru: preview.nhomViPham.map((n) => n.maDanhMuc) },
    }).then((r) => r.data)
    expect(fixed.trangThai).toBe('KICH_HOAT')
  })

  it('KM hóa đơn tự áp dụng & phân bổ xuống dòng; khách VIP + giới hạn lượt / khách', async () => {
    await createKm(
      kmBody({
        tenKhuyenMai: 'VIP giảm 10.000 cho hóa đơn từ 200.000',
        hinhThuc: 'GIAM_GIA_HOA_DON',
        apDungCho: {
          loai: 'TAT_CA',
          maDanhMuc: [],
          baoGomDanhMucCon: false,
          maDanhMucLoaiTru: ['DM_DO_UONG'],
          maSKU: [],
        },
        dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 200_000 },
        uuDai: {
          phanTramGiam: null,
          soTienGiam: 10_000,
          giamToiDaMoiDong: null,
          giamToiDaHoaDon: null,
          hangTang: null,
        },
        nhomKhachHangApDung: ['NKH_VIP'],
        gioiHanLuotMoiKhach: 1,
      }),
    )
    await openShift()
    const vip = (await apiGet<ListResponse<KhachHang>>('/khach-hang', { maNhom: 'NKH_VIP', pageSize: 1 }))
      .data[0] as KhachHang
    const lines = [line('SP000002', 'HOP', '6', 35_000)] // 210.000
    // Khách lẻ: không được KM VIP
    const hdLe = await sell({ chiTiet: lines, thanhToan: cash(210_000) })
    expect(hdLe.khuyenMaiHoaDon).toEqual([])
    const hdVip = await sell({ chiTiet: lines, thanhToan: cash(200_000), maKhachHang: vip.maKhachHang })
    expect(hdVip).toMatchObject({
      maKhachHang: vip.maKhachHang,
      tenKhachHang: vip.tenKhachHang,
      tongThanhToan: 200_000,
    })
    expect(hdVip.khuyenMaiHoaDon).toMatchObject([{ maKhuyenMai: 'KM_CH001_035', soTienGiam: 10_000 }])
    expect(hdVip.chiTiet[0]?.giamGiaHoaDonPhanBo).toBe(10_000)
    const detail = (await apiGet<ItemResponse<KhachHangChiTiet>>(`/khach-hang/${vip.maKhachHang}`)).data
    expect(detail).toMatchObject({
      tongChiTieu: 200_000,
      soHoaDon: 1,
      luotDaDungKhuyenMai: { KM_CH001_035: 1 },
    })
    // Đã dùng 1 lượt → lần sau không được
    const again = await sell({ chiTiet: lines, thanhToan: cash(210_000), maKhachHang: vip.maKhachHang })
    expect(again.khuyenMaiHoaDon).toEqual([])
    // Trả hàng giảm tổng chi tiêu theo số hoàn
    await apiSend('POST', '/tra-hang', {
      idempotencyKey: key(),
      maHoaDonGoc: hdVip.maHoaDon,
      chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    })
    const list = await apiGet<ListResponse<{ maHoaDon: string }>>('/hoa-don', {
      maKhachHang: vip.maKhachHang,
    })
    expect(list.meta.total).toBe(2)
    await expectError(
      sell({ chiTiet: lines, thanhToan: cash(210_000), maKhachHang: 'KH999999' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await allInvariants()
  })

  it('mua 3 tặng 1 (nhân bội): mua 6 → tặng 2, dòng quà tặng giá 0, xuất kho FEFO, giá vốn ghi nhận', async () => {
    const palmier = await product('SP000004')
    await expectError(
      createKm(
        kmBody({
          tenKhuyenMai: 'Palmier mua 2 tặng 1',
          hinhThuc: 'MUA_HANG_TANG_HANG',
          apDungCho: {
            loai: 'SAN_PHAM',
            maDanhMuc: [],
            baoGomDanhMucCon: false,
            maDanhMucLoaiTru: [],
            maSKU: ['SP000004'],
          },
          dieuKien: { soLuongToiThieuMoiDong: '2', giaTriDonToiThieu: null },
          uuDai: {
            phanTramGiam: null,
            soTienGiam: null,
            giamToiDaMoiDong: null,
            giamToiDaHoaDon: null,
            hangTang: [{ maSKU: 'SP000004', soLuong: '1' }],
          },
        }),
      ),
      400,
      'VI_PHAM_SAN_BIEN', // doanh thu 2 gói < giá vốn 3 gói
    )
    const km = await createKm(
      kmBody({
        tenKhuyenMai: 'Palmier mua 3 tặng 1',
        hinhThuc: 'MUA_HANG_TANG_HANG',
        apDungCho: {
          loai: 'SAN_PHAM',
          maDanhMuc: [],
          baoGomDanhMucCon: false,
          maDanhMucLoaiTru: [],
          maSKU: ['SP000004'],
        },
        dieuKien: { soLuongToiThieuMoiDong: '3', giaTriDonToiThieu: null },
        uuDai: {
          phanTramGiam: null,
          soTienGiam: null,
          giamToiDaMoiDong: null,
          giamToiDaHoaDon: null,
          hangTang: [{ maSKU: 'SP000004', soLuong: '1' }],
        },
      }),
    )
    expect(km.hangTangChiTiet).toMatchObject([
      { maSKU: 'SP000004', tenSanPham: palmier.tenSanPham, giaBan: 26_000 },
    ])
    await openShift()
    const hd = await sell({ chiTiet: [line('SP000004', 'GOI', '6', 26_000)], thanhToan: cash(156_000) })
    expect(hd.tongThanhToan).toBe(156_000)
    expect(hd.chiTiet).toHaveLength(2)
    expect(hd.chiTiet[1]).toMatchObject({
      maSKU: 'SP000004',
      soLuong: '2',
      donGia: 26_000,
      thanhTien: 0,
      laHangTang: true,
      khuyenMai: [{ maKhuyenMai: km.maKhuyenMai, soTienGiam: 52_000 }],
    })
    expect(hd.chiTiet[1]?.giaVonDonVi).toBe(18_000)
    expect((await product('SP000004')).tonKho.soLuongTon).toBe(String(Number(palmier.tonKho.soLuongTon) - 8))
    await allInvariants()
  })

  it('KM mô phỏng đã kết thúc không đổi trạng thái được; danh sách lọc theo tình trạng', async () => {
    await expectError(
      apiSend('POST', '/khuyen-mai/KM_CH001_001/trang-thai', { hanhDong: 'KICH_HOAT' }),
      409,
      'SAI_TRANG_THAI',
    )
    const ended = await apiGet<ListResponse<KhuyenMai>>('/khuyen-mai', {
      tinhTrang: 'KET_THUC',
      pageSize: 100,
    })
    expect(ended.meta.total).toBe(34)
    expect(ended.data.every((k) => k.loaiDuLieu === 'MO_PHONG')).toBe(true)
  })
})

describe('Sổ quỹ (plan.md 2.17)', () => {
  it('thu/chi khác (quỹ chung), tồn quỹ theo quỹ & kỳ; hủy phiếu tay; chênh lệch kết ca vào sổ quỹ', async () => {
    const chi = await apiSend<ItemResponse<PhieuThuChi>>('POST', '/so-quy', {
      loaiPhieu: 'CHI',
      nhomThuChi: 'CHI_PHI_VAN_HANH',
      phuongThuc: 'TIEN_MAT',
      soTien: 50_000,
      doiTac: { loai: 'KHAC', ma: null, ten: 'Điện lực' },
      hachToanKetQuaKinhDoanh: true,
      ghiChu: 'Mua bóng đèn',
    }).then((r) => r.data)
    expect(chi).toMatchObject({ maPhieu: 'PC000001', maCa: null, nhapTay: true, tenNguoiTao: 'Chủ cửa hàng' })
    await expectError(
      apiSend('POST', '/so-quy', { ...chi, nhomThuChi: 'BAN_HANG', ghiChu: 'x' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )

    await openShift()
    await sell({ chiTiet: [line('SP000001', 'GOI', '1', 22_000)], thanhToan: cash(22_000) })
    const ca = (await apiGet<ItemResponse<CaLamViec>>('/ca-lam-viec/hien-tai')).data
    await apiSend('POST', `/ca-lam-viec/${ca.maCa}/ket-ca`, {
      tienCuoiCaThucTe: 512_000,
      ghiChu: 'Thối nhầm',
      maNguoiDuyet: null,
    })
    const lech = (await collection('So_quy')).find((q) => q.maChungTuLienQuan === ca.maCa)
    expect(lech).toMatchObject({
      loaiPhieu: 'CHI',
      nhomThuChi: 'CHENH_LECH_KET_CA', // DMC-12
      soTien: 10_000,
      maCa: ca.maCa,
      hachToanKetQuaKinhDoanh: true,
    })

    const tienMat = await apiGet<ListResponse<PhieuThuChi, SoQuyListMeta>>('/so-quy', {
      loaiQuy: 'TIEN_MAT',
      tuNgay: '2026-11-13',
      denNgay: '2026-11-13',
    })
    expect(tienMat.meta.tongHop).toEqual({
      quyDauKy: 0,
      tongThu: 22_000,
      tongChi: 60_000,
      tonCuoiKy: -38_000,
    })
    await expectError(
      apiSend('POST', `/so-quy/${lech?.maPhieu}/huy`, { lyDo: 'x' }),
      409,
      'PHIEU_THEO_CHUNG_TU',
    )
    await apiSend('POST', `/so-quy/${chi.maPhieu}/huy`, { lyDo: 'Lập nhầm' })
    const after = await apiGet<ListResponse<PhieuThuChi, SoQuyListMeta>>('/so-quy', {
      loaiQuy: 'TIEN_MAT',
      tuNgay: '2026-11-13',
    })
    expect(after.meta.tongHop.tongChi).toBe(10_000)
    await allInvariants()
  })
})

describe('Phân quyền UI-3', () => {
  it('thu ngân: tra khách & KM đang chạy; không xem nhập hàng, NCC, sổ quỹ, quản lý KM', async () => {
    setDemoVaiTro('THU_NGAN')
    await expect(apiGet('/khach-hang')).resolves.toBeTruthy()
    await expect(apiGet('/khuyen-mai/dang-ap-dung')).resolves.toBeTruthy()
    for (const path of [
      '/phieu-nhap',
      '/dat-hang-nhap',
      '/tra-hang-nhap',
      '/nha-cung-cap',
      '/so-quy',
      '/khuyen-mai',
    ])
      await expectError(apiGet(path), 403, 'KHONG_CO_QUYEN')
  })
  it('thủ kho: nhập hàng, NCC; không tạo KM, không ghi sổ quỹ (kể cả trả nợ NCC)', async () => {
    setDemoVaiTro('THU_KHO')
    await expect(apiGet('/phieu-nhap')).resolves.toBeTruthy()
    await expectError(createKm(kmBody()), 403, 'KHONG_CO_QUYEN')
    await expectError(
      apiSend('POST', '/nha-cung-cap/NCC021/thanh-toan', { soTien: 1, phuongThuc: 'TIEN_MAT', ghiChu: null }),
      403,
      'KHONG_CO_QUYEN',
    )
    await expectError(apiGet('/so-quy'), 403, 'KHONG_CO_QUYEN')
  })
})
