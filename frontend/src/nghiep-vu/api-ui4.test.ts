/**
 * Test hợp đồng Sprint UI-4: Tổng quan khớp Cuối ngày, báo cáo (bán hàng, hàng hóa, xuất nhập tồn = sổ kho, hạn dùng),
 * AI Center (đọc envelope, duyệt AI-04 → đơn nháp, duyệt AI-03 → KM nháp theo lô → POS giảm đúng phần lấy từ lô,
 * từ chối có lý do), thiết lập (quy tắc kinh doanh, người dùng, thương hiệu). "Hôm nay" = 13/11/2026.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  AiDeXuatGiamGia,
  AiDeXuatNhapNhom,
  AiDuBao,
  AiHieuQuaKm,
  AiSanPham,
  AiTongQuan,
  BaoCaoBanHang,
  BaoCaoHangHoaDong,
  BaoCaoHangHoaMeta,
  BaoCaoHanSuDung,
  CaLamViec,
  CuoiNgay,
  DatHangNhap,
  HoaDon,
  HoaDonBody,
  ItemResponse,
  KhuyenMai,
  ListResponse,
  NguoiDung,
  SanPhamChiTiet,
  ThuongHieu,
  TongQuan,
  XuatNhapTonDong,
  XuatNhapTonMeta,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { assertInvariants, assertPurchaseInvariants } from '../test/invariants.ts'
import { collection } from './db.ts'
import { xntBalanced } from './services/baoCao.ts'

afterEach(() => resetDemoSession())

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect(err).toMatchObject({ status, code })
  return err as ApiError
}
let keySeq = 0
const key = () => `ui4-${Date.now()}-${++keySeq}`
const openShift = () =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null }).then((r) => r.data)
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
const product = (sku: string) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${sku}`).then((r) => r.data)

describe('Tổng quan & Báo cáo', () => {
  it('KPI hôm nay của Tổng quan khớp Báo cáo cuối ngày (DoD UI-4); lịch sử trước 12/11 là mô phỏng', async () => {
    await openShift()
    const coca = await product('SP000580')
    const hd1 = await sell({ chiTiet: [line('SP000001', 'GOI', '2', 22_000)], thanhToan: cash(44_000) })
    await sell({
      chiTiet: [line('SP000580', 'LON', '3', coca.giaBan)],
      thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien: coca.giaBan * 3, maGiaoDich: null }],
    })
    await apiSend('POST', '/tra-hang', {
      idempotencyKey: key(),
      maHoaDonGoc: hd1.maHoaDon,
      chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    })

    const tq = (await apiGet<ItemResponse<TongQuan>>('/bao-cao/tong-quan')).data
    const cn = (await apiGet<ItemResponse<CuoiNgay>>('/bao-cao/cuoi-ngay', { ngay: '2026-11-13' })).data
    expect(tq.homNay).toEqual(cn.kpi)
    expect(cn.kpi).toMatchObject({
      soDon: 2,
      doanhThu: 44_000 + coca.giaBan * 3,
      traHang: 22_000,
      doanhThuThuan: coca.giaBan * 3 + 22_000,
    })
    // Lãi gộp = doanh thu thuần − giá vốn (bán − trả): 2 gói × 15.000 − 1 gói trả + 3 lon × giá vốn
    expect(cn.kpi.laiGop).toBe(cn.kpi.doanhThuThuan - (2 * 15_000 - 15_000 + 3 * (coca.giaVonBinhQuan ?? 0)))
    expect(cn.theoPhuongThuc).toMatchObject({ TIEN_MAT: 44_000, CHUYEN_KHOAN: coca.giaBan * 3 })
    expect(cn.theoCa).toHaveLength(1)
    expect(cn.thuChi.find((t) => t.nhomThuChi === 'TRA_HANG_KHACH')).toMatchObject({
      soTien: 22_000,
      soPhieu: 1,
    })
    expect(tq.homQua.soDon).toBe(0)
    // 30 ngày: 13/10–11/11 mô phỏng, 12–13/11 thật
    expect(tq.doanhThu30Ngay).toHaveLength(30)
    expect(tq.doanhThu30Ngay.filter((d) => d.moPhong)).toHaveLength(28)
    expect(tq.doanhThu30Ngay.at(-1)).toEqual({
      ngay: '2026-11-13',
      doanhThu: cn.kpi.doanhThu,
      moPhong: false,
    })
    expect(tq.doanhThu30Ngay[0]?.doanhThu).toBeGreaterThan(10_000_000) // ~59 triệu/ngày trong dữ liệu mô phỏng
    expect(tq.top7NgayCoMoPhong).toBe(true)
    expect(tq.top7Ngay).toHaveLength(10)
    expect(tq.canhBao.soLoHetHanChoHuy).toBe(209)
    expect(tq.ai?.choDuyet.nhapHang).toBeGreaterThan(100)
    expect(tq.ai?.choDuyet.giamGia).toBe(1)
  })

  it('bán hàng theo tuần gồm phần mô phỏng; hàng hóa bán chạy; thu ngân không xem báo cáo', async () => {
    const bh = (
      await apiGet<ItemResponse<BaoCaoBanHang>>('/bao-cao/ban-hang', {
        tuNgay: '2026-11-02',
        denNgay: '2026-11-13',
        nhom: 'tuan',
      })
    ).data
    expect(bh.dong.map((r) => r.ky)).toEqual(['2026-11-02', '2026-11-09'])
    expect(bh.dong[0]).toMatchObject({ soDon: null, coMoPhong: true })
    expect(bh.dong[1]).toMatchObject({ soDon: 0, coMoPhong: true }) // 09–11 mô phỏng + 12–13 thật (chưa bán)
    expect(bh.tongHop.doanhThu).toBe(bh.dong.reduce((s, r) => s + r.doanhThu, 0))
    const hh = await apiGet<ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta>>('/bao-cao/hang-hoa', {
      tuNgay: '2026-11-05',
      denNgay: '2026-11-11',
      pageSize: 5,
    })
    expect(hh.data).toHaveLength(5)
    expect(hh.data[0]?.doanhThu).toBeGreaterThanOrEqual(hh.data[1]?.doanhThu ?? 0)
    expect(hh.meta.tongHop.coMoPhong).toBe(true)
    expect(hh.data[0]?.laiGop).toBe((hh.data[0]?.doanhThu ?? 0) - (hh.data[0]?.giaVon ?? 0))
    setDemoVaiTro('THU_NGAN')
    await expectError(apiGet('/bao-cao/tong-quan'), 403, 'KHONG_CO_QUYEN')
  })

  it('xuất nhập tồn lấy từ sổ kho: công thức cân, tồn cuối kỳ = tồn kho hiện tại; hạn sử dụng theo nhóm', async () => {
    await openShift()
    await sell({ chiTiet: [line('SP000001', 'GOI', '3', 22_000)], thanhToan: cash(66_000) })
    const xnt = await apiGet<ListResponse<XuatNhapTonDong, XuatNhapTonMeta>>('/bao-cao/xuat-nhap-ton', {
      pageSize: 100,
    })
    expect(xnt.meta.total).toBe(
      (await collection('Ton_kho')).filter((t) => t.soLuongTon !== '0' || true).length - 23,
    ) // 23 SKU chưa từng có tồn
    for (const r of xnt.data) expect(xntBalanced(r), r.maSKU).toBe(true)
    const r1 = (await apiGet<ListResponse<XuatNhapTonDong>>('/bao-cao/xuat-nhap-ton', { q: 'SP000001' }))
      .data[0]
    expect(r1).toMatchObject({ tonDauKy: '61', xuatBan: '3', tonCuoiKy: '58' })
    expect(r1?.tonCuoiKy).toBe((await product('SP000001')).tonKho.soLuongTon)
    const hsd = (await apiGet<ItemResponse<BaoCaoHanSuDung>>('/bao-cao/han-su-dung')).data
    expect(hsd.nhom.find((n) => n.ma === 'HET_HAN')?.soLo).toBe(209)
    const withStock = (await collection('Lo_hang')).filter((l) => l.soLuongTon !== '0').length
    expect(hsd.nhom.reduce((s, n) => s + n.soLo, 0)).toBe(withStock)
  })
})

describe('AI Center', () => {
  it('tổng quan 5 module, dự báo SKU (28 ngày lịch sử + 7 ngày), hiệu quả KM, tab AI của hàng hóa', async () => {
    const tq = (await apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan')).data
    expect(tq.modules.map((m) => [m.moduleId, m.meta?.isSynthetic])).toEqual([
      ['AI-01', true],
      ['AI-02', true],
      ['AI-03', true],
      ['AI-04', true],
      ['AI-05', true],
    ])
    expect(tq.modules[0]?.meta).toMatchObject({ dataAsOf: '2026-08-31', soGioCanhBao: 36 })
    expect(tq.canhBaoUuTien).toBeGreaterThan(100)
    const db = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU: 'SP000001' })).data
    expect(db.sku?.lichSu).toHaveLength(28)
    expect(db.sku?.duBao.map((d) => d.ngay)).toEqual([
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05',
      '2026-09-06',
      '2026-09-07',
    ])
    expect(db.cuaHang).toHaveLength(7)
    const km = (await apiGet<ItemResponse<AiHieuQuaKm[]>>('/ai/hieu-qua-khuyen-mai')).data
    expect(km).toHaveLength(37)
    expect(km.filter((k) => k.coTrongCuaHang)).toHaveLength(34)
    const tab = (await apiGet<ItemResponse<AiSanPham>>('/ai/san-pham/SP000644')).data
    expect(tab.deXuatGiamGia.map((r) => r.maLoHang)).toEqual(['LH202610_0609'])
    // Tên lấy theo danh mục hiện tại (không còn nhãn WinMart/VinMart của dữ liệu cũ)
    expect(JSON.stringify(tq) + JSON.stringify(tab)).not.toMatch(/VinMart|WinMart/)
  })

  it('duyệt AI-04 → đơn đặt hàng NHÁP gom theo NCC (DoD); sửa SL ghi SUA; từ chối bắt buộc lý do; không duyệt lại', async () => {
    const res = await apiGet<
      ItemResponse<AiDeXuatNhapNhom[]> & { meta: { envelope: { generatedAt: string } } }
    >('/ai/de-xuat-nhap-hang')
    const generatedAt = res.meta.envelope.generatedAt
    const group = res.data.find(
      (g) =>
        g.dangHopTac && g.records.filter((r) => !r.phanHoi && r.status !== 'NO_ORDER_NEEDED').length >= 3,
    )
    expect(group).toBeTruthy()
    const [a, b, c] = (group?.records ?? []).filter((r) => !r.phanHoi && r.status !== 'NO_ORDER_NEEDED')
    expect(JSON.stringify(res.data)).not.toMatch(/VinMart|WinMart/)
    const out = await apiSend<
      ItemResponse<{ donNhap: Array<{ maDatHangNhap: string; maNhaCungCap: string; soDong: number }> }>
    >('POST', '/ai/de-xuat/AI-04/duyet', {
      generatedAt,
      chiTiet: [
        { maBanGhi: a?.maBanGhi, soLuong: a?.recommendedOrderQty },
        { maBanGhi: b?.maBanGhi, soLuong: '7' },
      ],
      ghiChu: null,
    }).then((r) => r.data)
    expect(out.donNhap).toEqual([
      { maDatHangNhap: 'DHN000001', maNhaCungCap: group?.maNhaCungCap, soDong: 2 },
    ])
    const po = (await apiGet<ItemResponse<DatHangNhap>>('/dat-hang-nhap/DHN000001')).data
    expect(po).toMatchObject({ trangThai: 'NHAP', nguonDeXuat: 'AI-04' })
    expect(po.chiTiet.map((l) => [l.maSKU, l.soLuong])).toEqual([
      [a?.maSKU, a?.recommendedOrderQty],
      [b?.maSKU, '7'],
    ])
    const fb = await collection('AI_phan_hoi')
    expect(fb.map((f) => [f.maBanGhi, f.hanhDong, f.maChungTuTao])).toEqual([
      [a?.maBanGhi, 'DUYET', 'DHN000001'],
      [b?.maBanGhi, 'SUA', 'DHN000001'],
    ])
    expect(fb[1]?.giaTriCuoi).toEqual({ soLuong: '7' })
    // Không duyệt lại; đề xuất đã cũ (AI chạy lại) → 409
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-04/duyet', {
        generatedAt,
        chiTiet: [{ maBanGhi: a?.maBanGhi, soLuong: '1' }],
        ghiChu: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-04/duyet', {
        generatedAt: '2026-01-01T00:00:00Z',
        chiTiet: [{ maBanGhi: c?.maBanGhi, soLuong: '1' }],
        ghiChu: null,
      }),
      409,
      'DE_XUAT_DA_CU',
    )
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-04/tu-choi', { generatedAt, maBanGhi: [c?.maBanGhi], lyDo: '' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await apiSend('POST', '/ai/de-xuat/AI-04/tu-choi', {
      generatedAt,
      maBanGhi: [c?.maBanGhi],
      lyDo: 'Kho còn hàng ở kệ sau',
    })
    const after = (await apiGet<ItemResponse<AiDeXuatNhapNhom[]>>('/ai/de-xuat-nhap-hang')).data.flatMap(
      (g) => g.records,
    )
    expect(after.find((r) => r.maBanGhi === c?.maBanGhi)?.phanHoi).toMatchObject({
      hanhDong: 'TU_CHOI',
      lyDo: 'Kho còn hàng ở kệ sau',
    })
    expect(after.find((r) => r.maBanGhi === a?.maBanGhi)?.phanHoi).toMatchObject({
      hanhDong: 'DUYET',
      maChungTuTao: 'DHN000001',
    })
    // Thủ kho xem được nhưng không duyệt được
    setDemoVaiTro('THU_KHO')
    await expect(apiGet('/ai/de-xuat-nhap-hang')).resolves.toBeTruthy()
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-04/tu-choi', { generatedAt, maBanGhi: ['SP_01'], lyDo: 'abc' }),
      403,
      'KHONG_CO_QUYEN',
    )
    resetDemoSession()
    await assertInvariants()
    await assertPurchaseInvariants()
  })

  it('duyệt AI-03 → KM nháp theo lô (DoD); kích hoạt; POS chỉ giảm phần số lượng lấy từ lô cận hạn (FEFO)', async () => {
    const res = await apiGet<
      ItemResponse<AiDeXuatGiamGia[]> & { meta: { envelope: { generatedAt: string } } }
    >('/ai/de-xuat-giam-gia')
    const rec = res.data[0] as AiDeXuatGiamGia
    expect(rec).toMatchObject({
      maLoHang: 'LH202610_0609',
      maSKU: 'SP000644',
      proposedDiscountPct: '10',
      maxSafeDiscountPct: '27.12',
      tonLoHienTai: '21',
    })
    const generatedAt = res.meta.envelope.generatedAt
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-03/duyet', { generatedAt, maBanGhi: rec.maBanGhi, phanTramGiam: '30' }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const { maKhuyenMai } = await apiSend<ItemResponse<{ maKhuyenMai: string }>>(
      'POST',
      '/ai/de-xuat/AI-03/duyet',
      { generatedAt, maBanGhi: rec.maBanGhi, phanTramGiam: '10' },
    ).then((r) => r.data)
    const km = (await apiGet<ItemResponse<KhuyenMai>>(`/khuyen-mai/${maKhuyenMai}`)).data
    expect(km).toMatchObject({
      trangThai: 'NHAP',
      nguonDeXuat: 'AI-03',
      maLoHangApDung: ['LH202610_0609'],
      apDungCho: { maSKU: ['SP000644'] },
      uuDai: { phanTramGiam: '10' },
      tenKhuyenMai: 'Giảm 10% lô cận hạn LH202610_0609', // FB-10: không lặp tên hàng
    })
    expect(km.moTa).toMatch(/^Sữa chua uống .*\(SP000644\)\. Đề xuất AI-03/)
    expect(km.hieuLucDen).toBe('2026-11-16T16:59:59.999Z') // bán tới hết 16/11 (HSD 17/11)
    await expectError(
      apiSend('POST', '/ai/de-xuat/AI-03/duyet', { generatedAt, maBanGhi: rec.maBanGhi, phanTramGiam: '10' }),
      409,
      'DE_XUAT_DA_XU_LY',
    )
    await apiSend('POST', `/khuyen-mai/${maKhuyenMai}/trang-thai`, { hanhDong: 'KICH_HOAT' })

    // Nhập thêm 1 lô HSD xa hơn, rồi bán 25 chai: 21 chai từ lô cận hạn (giảm 10%), 4 chai lô mới (giá thường)
    await apiSend('POST', '/phieu-nhap', {
      maNhaCungCap: 'NCC020',
      maDatHangNhap: null,
      chiTiet: [
        {
          maSKU: 'SP000644',
          maDonVi: 'CHAI',
          soLuong: '24',
          donGia: 18_000,
          giamGia: 0,
          ngaySanXuat: null,
          hanSuDung: '2027-01-31',
          soLoNhaSanXuat: null,
        },
      ],
      giamGiaPhieu: 0,
      chiPhiNhap: 0,
      daTra: 0,
      phuongThucTra: 'TIEN_MAT',
      ghiChu: null,
      hoanThanh: true,
    })
    await openShift()
    const hd = await sell({
      chiTiet: [line('SP000644', 'CHAI', '25', 26_000)],
      thanhToan: cash(25 * 26_000 - 54_600),
    })
    expect(hd.chiTiet[0]?.khuyenMai).toEqual([
      { maKhuyenMai, tenKhuyenMai: km.tenKhuyenMai, soTienGiam: 54_600 },
    ])
    expect(hd.chiTiet[0]?.lo.map((x) => [x.maLoHang, x.soLuongQuyDoi])).toEqual([
      ['LH202610_0609', '21'],
      [expect.stringMatching(/^LH202611_/), '4'],
    ])
    await assertInvariants()
    await assertPurchaseInvariants()
  })
})

describe('Thiết lập', () => {
  it('quy tắc kinh doanh: sàn biên ≥ 5%; nâng sàn khi còn giá vi phạm → từ chối kèm danh sách; sửa hợp lệ', async () => {
    const base = {
      quyTacGiamGia: {
        tranGiamToiDaPhanTram: 30,
        bienLaiGopToiThieuPhanTram: 5,
        donViLamTronGia: 100,
        nguongGiamGiaThuNganPhanTram: 30,
      },
      tonKho: { soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 },
      ai: { soGioCanhBaoDuLieuCu: 36 },
    }
    await expectError(
      apiSend('PUT', '/cau-hinh', {
        ...base,
        quyTacGiamGia: { ...base.quyTacGiamGia, bienLaiGopToiThieuPhanTram: 4 },
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const err = await expectError(
      apiSend('PUT', '/cau-hinh', {
        ...base,
        quyTacGiamGia: { ...base.quyTacGiamGia, bienLaiGopToiThieuPhanTram: 20 },
      }),
      409,
      'VI_PHAM_QUY_TAC_MOI',
    )
    expect((err.details as { soViPham: number }).soViPham).toBeGreaterThan(0)
    const saved = await apiSend<
      ItemResponse<{
        quyTacGiamGia: { tranGiamToiDaPhanTram: number }
        tonKho: { soNgayCanhBaoHetHan: number; choPhepBanAm: boolean }
      }>
    >('PUT', '/cau-hinh', {
      ...base,
      quyTacGiamGia: { ...base.quyTacGiamGia, tranGiamToiDaPhanTram: 25 },
      tonKho: { soNgayCanhBaoHetHan: 10, soNgayNgungBanTruocHSD: 1 },
    }).then((r) => r.data)
    expect(saved).toMatchObject({
      quyTacGiamGia: { tranGiamToiDaPhanTram: 25 },
      tonKho: { soNgayCanhBaoHetHan: 10, choPhepBanAm: false },
    })
    await expectError(
      apiSend('PUT', '/cua-hang/hien-tai', {
        tenCuaHang: 'RSMart',
        diaChi: null,
        tinhThanh: null,
        soDienThoai: '123',
        maSoThue: null,
        hoatDong24h: true,
        gioMoCua: null,
        gioDongCua: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    setDemoVaiTro('QUAN_LY')
    await expectError(apiSend('PUT', '/cau-hinh', base), 403, 'KHONG_CO_QUYEN')
  })

  it('người dùng: thêm, trùng tên đăng nhập, không tự khóa; khóa thu ngân duy nhất → phiên thu ngân bị từ chối', async () => {
    const users = (await apiGet<ItemResponse<NguoiDung[]>>('/nguoi-dung')).data
    expect(users.map((u) => u.maVaiTro)).toEqual(['CHU_CUA_HANG', 'QUAN_LY', 'THU_NGAN', 'THU_KHO'])
    await expectError(
      apiSend('POST', '/nguoi-dung', {
        tenDangNhap: 'thu_ngan_1',
        hoTen: 'Trùng',
        maVaiTro: 'THU_NGAN',
        soDienThoai: null,
        trangThai: 'HOAT_DONG',
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await expectError(
      apiSend('PUT', '/nguoi-dung/ND001', {
        tenDangNhap: 'chu_cua_hang',
        hoTen: 'Chủ cửa hàng',
        maVaiTro: 'CHU_CUA_HANG',
        soDienThoai: null,
        trangThai: 'KHOA',
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await apiSend('PUT', '/nguoi-dung/ND003', {
      tenDangNhap: 'thu_ngan_1',
      hoTen: 'Thu ngân 1',
      maVaiTro: 'THU_NGAN',
      soDienThoai: null,
      trangThai: 'KHOA',
    })
    setDemoVaiTro('THU_NGAN')
    await expectError(apiGet('/san-pham'), 401, 'CHUA_DANG_NHAP')
    resetDemoSession()
    const created = (
      await apiSend<ItemResponse<NguoiDung>>('POST', '/nguoi-dung', {
        tenDangNhap: 'Thu_Ngan_Dem',
        hoTen: 'Thu ngân ca đêm',
        maVaiTro: 'THU_NGAN',
        soDienThoai: '0905000111',
        trangThai: 'HOAT_DONG',
      })
    ).data
    expect(created).toMatchObject({
      maNguoiDung: 'ND005',
      tenDangNhap: 'thu_ngan_dem',
      trangThai: 'CHO_KICH_HOAT',
    })
    setDemoVaiTro('THU_NGAN')
    await expect(apiGet('/san-pham')).resolves.toBeTruthy()
  })

  it('thương hiệu: thêm mới (mã tự sinh), trùng tên bị chặn, danh sách đầy đủ có thương hiệu chưa có hàng', async () => {
    const th = (
      await apiSend<ItemResponse<ThuongHieu>>('POST', '/thuong-hieu', {
        tenThuongHieu: 'Sữa Đà Lạt Xanh',
        laNhanHangRieng: false,
      })
    ).data
    expect(th).toMatchObject({ maThuongHieu: 'TH_SUA_DA_LAT_XANH', soSanPham: 0, dangKinhDoanh: true })
    await expectError(
      apiSend('POST', '/thuong-hieu', { tenThuongHieu: 'sua da lat xanh', laNhanHangRieng: false }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const all = (await apiGet<ItemResponse<ThuongHieu[]>>('/thuong-hieu', { tatCa: true })).data
    expect(all.some((t) => t.maThuongHieu === 'TH_SUA_DA_LAT_XANH')).toBe(true)
    const withProducts = (await apiGet<ItemResponse<ThuongHieu[]>>('/thuong-hieu')).data
    expect(withProducts.some((t) => t.maThuongHieu === 'TH_SUA_DA_LAT_XANH')).toBe(false)
  })
})
