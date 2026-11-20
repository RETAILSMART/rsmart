/**
 * Theo dõi chạy thử (Phase 7, DMC-25 — chủ dự án chốt 18/11/2026): POS đo giây từ món đầu tiên tới thanh toán
 * (`Hoa_don.thoiGianBanGiay`), báo cáo chỉ tiêu so với mục tiêu + theo tuần, quản lý sửa mục tiêu (có nhật ký).
 * Mọi document ghi được kiểm theo database/schema (test/schemaValidator.ts).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import {
  type BaoCaoChayThu,
  type CaLamViec,
  type CauHinh,
  type HoaDon,
  type HoaDonBody,
  type ItemResponse,
  MUC_TIEU_CHAY_THU_MAC_DINH,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { collection } from './db.ts'
import type {
  AiPhanHoiRecord,
  DanhMucRecord,
  HoaDonRecord,
  PhieuKiemKhoRecord,
  PhieuXuatHuyRecord,
  SanPhamRecord,
  TonKhoRecord,
} from './records.ts'
import { baoCaoChayThu, chuanBiMoBan, dauTuan } from './services/chayThu.ts'

afterEach(() => resetDemoSession())

// ---------------------------------------------------------------- tính toán (dữ liệu dựng tay)
const hd = (
  ngay: string,
  giay: number | null | undefined,
  dong: Array<[string, boolean?]>,
  trangThai: HoaDonRecord['trangThai'] = 'HOAN_THANH',
) =>
  ({
    ngayNghiepVu: ngay,
    trangThai,
    thoiGianBanGiay: giay,
    chiTiet: dong.map(([maSKU, laHangTang]) => ({ maSKU, laHangTang: laHangTang ?? false })),
  }) as unknown as HoaDonRecord
const sp = (maSKU: string, dangKinhDoanh = true) =>
  ({
    maSKU,
    tenSanPham: maSKU,
    dangKinhDoanh,
    loaiHang: 'HANG_HOA',
    maVachPhu: [],
    maPLU: null,
  }) as unknown as SanPhamRecord
const kk = (ngay: string, dong: Array<[string, string, number, number]>) =>
  ({
    ngayNghiepVu: ngay,
    trangThai: 'DA_CAN_BANG',
    chiTiet: dong.map(([tonHeThong, tonThucTe, giaVonDonVi, giaTriChenhLech]) => ({
      tonHeThong,
      tonThucTe,
      giaVonDonVi,
      giaTriChenhLech,
    })),
  }) as unknown as PhieuKiemKhoRecord
const ph = (thoiDiem: string, hanhDong: AiPhanHoiRecord['hanhDong'], lyDo: string | null = null) =>
  ({ thoiDiem, hanhDong, lyDo }) as unknown as AiPhanHoiRecord
const rong = { hoaDon: [], kiemKho: [], xuatHuy: [], khachHoi: [], phanHoiAi: [], sanPham: [] }
const M = MUC_TIEU_CHAY_THU_MAC_DINH
const ct = (r: BaoCaoChayThu, ma: string) => r.chiTieu.find((c) => c.ma === ma)

describe('Chạy thử — tính chỉ tiêu', () => {
  it('chưa bán: mọi chỉ tiêu "chưa có dữ liệu", không có tuần, còn 90 ngày tới huấn luyện lại', () => {
    const r = baoCaoChayThu(rong, '2026-11-20', M, true)
    expect(r).toMatchObject({ batDau: null, soNgayBanThat: 0, theoTuan: [], ngayToiHuanLuyenAi: 90 })
    expect(r.chiTieu.every((c) => c.ketQua === 'CHUA_CO_DU_LIEU')).toBe(true)
  })

  it('thời gian bán 5 món = trung vị giây/món × 5; bỏ hàng tặng, hóa đơn treo > 30 phút, hóa đơn hủy, không đo', () => {
    const r = baoCaoChayThu(
      {
        ...rong,
        hoaDon: [
          hd('2026-11-18', 20, [['A'], ['B'], ['C', true]]), // 2 món (bỏ hàng tặng) → 10 giây/món
          hd('2026-11-18', 12, [['A']]), // 12
          hd('2026-11-19', 4, [['A'], ['B']]), // 2
          hd('2026-11-19', 1801, [['A']]), // treo giỏ → bỏ
          hd('2026-11-19', null, [['A']]), // không đo (hóa đơn cũ / API)
          hd('2026-11-19', 1, [['A']], 'DA_HUY'),
        ],
      },
      '2026-11-20',
      M,
      true,
    )
    expect(ct(r, 'THOI_GIAN_BAN')).toMatchObject({
      giaTri: '50 giây',
      ketQua: 'CHUA_DAT',
      mucTieu: '≤ 30 giây',
    })
    expect(
      baoCaoChayThu(
        { ...rong, hoaDon: [hd('2026-11-18', 25, [['A'], ['B'], ['C'], ['D'], ['E']])] },
        '2026-11-20',
        M,
        true,
      ).chiTieu[0],
    ).toMatchObject({ giaTri: '25 giây', ketQua: 'DAT' })
    expect(r).toMatchObject({
      batDau: '2026-11-18',
      soNgayBanThat: 3,
      soNgayCoBan: 2,
      ngayToiHuanLuyenAi: 88,
    })
  })

  it('lệch tồn theo giá trị; tỷ lệ mặt hàng có giao dịch (chỉ mặt hàng đang bán, không tính hàng tặng)', () => {
    const r = baoCaoChayThu(
      {
        ...rong,
        hoaDon: [hd('2026-11-18', null, [['A'], ['B', true]])],
        // 100 × 1.000 + 50 × 2.000 = 200.000 hệ thống; chênh |−2.000| + |+1.000| = 3.000 → 1,5%
        kiemKho: [
          kk('2026-11-19', [
            ['100', '98', 1_000, -2_000],
            ['50', '50.5', 2_000, 1_000],
          ]),
        ],
        sanPham: [sp('A'), sp('B'), sp('C'), sp('D', false)],
      },
      '2026-11-20',
      M,
      true,
    )
    expect(ct(r, 'LECH_TON')).toMatchObject({ giaTri: '1,5%', ketQua: 'DAT' })
    expect(ct(r, 'MAT_HANG_CO_GIAO_DICH')).toMatchObject({ giaTri: '33,3% (1/3)', ketQua: 'CHUA_DAT' })
    expect(ct(r, 'SO_NGAY_BAN_THAT')).toMatchObject({ giaTri: '3 ngày', ketQua: 'CHUA_DAT' })
  })

  it('theo tuần thứ Hai → Chủ nhật, mới nhất trước; giá trị hủy chỉ khi xem được giá vốn; lý do AI gộp', () => {
    expect(dauTuan('2026-11-22')).toBe('2026-11-16') // Chủ nhật → thứ Hai cùng tuần
    expect(dauTuan('2026-11-16')).toBe('2026-11-16')
    const d = {
      ...rong,
      hoaDon: [hd('2026-11-14', 10, [['A']]), hd('2026-11-18', 30, [['A']])],
      xuatHuy: [
        { ngayNghiepVu: '2026-11-18', trangThai: 'HOAN_THANH', tongGiaTri: 45_000 },
        { ngayNghiepVu: '2026-11-18', trangThai: 'DA_HUY', tongGiaTri: 9_000 },
      ] as unknown as PhieuXuatHuyRecord[],
      phanHoiAi: [
        ph('2026-11-17T18:00:00.000Z', 'DUYET'), // 01:00 ngày 18/11 giờ VN
        ph('2026-11-18T03:00:00.000Z', 'TU_CHOI', 'Còn  hàng ở kho '),
        ph('2026-11-18T04:00:00.000Z', 'SUA', 'Còn hàng ở kho'),
      ],
    }
    const r = baoCaoChayThu(d, '2026-11-20', M, true)
    expect(r.theoTuan.map((t) => [t.tu, t.den, t.soHoaDon])).toEqual([
      ['2026-11-16', '2026-11-22', 1],
      ['2026-11-09', '2026-11-15', 1],
    ])
    expect(r.theoTuan[0]).toMatchObject({
      soPhieuHuy: 1,
      giaTriHuy: 45_000,
      deXuatDuyet: 1,
      deXuatSua: 1,
      deXuatTuChoi: 1,
    })
    expect(r.lyDoTuChoiAi).toEqual([{ lyDo: 'Còn hàng ở kho', soLan: 2 }])
    expect(ct(r, 'HANG_HUY')?.giaTri).toBe('1 phiếu · 45.000 ₫')
    expect(ct(r, 'DUYET_DE_XUAT_AI')?.giaTri).toContain('chấp nhận 66,7%')
    const thuNgan = baoCaoChayThu(d, '2026-11-20', M, false)
    expect(thuNgan.theoTuan[0]).not.toHaveProperty('giaTriHuy')
    expect(ct(thuNgan, 'HANG_HUY')?.giaTri).toBe('1 phiếu')
  })
})

// ---------------------------------------------------------------- API (bản demo — cùng handler với backend)
let keySeq = 0
const sell = (body: Partial<HoaDonBody>, soLuong = '1') =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', {
    idempotencyKey: `chay-thu-${Date.now()}-${++keySeq}`,
    chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong, donGia: 22_000, giamGiaDong: 0, lo: null }],
    thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000 * Number(soLuong), maGiaoDich: null }],
    giamGiaHoaDon: 0,
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
    maKhachHang: null,
    ...body,
  }).then((r) => r.data)
const baoCao = () => apiGet<ItemResponse<BaoCaoChayThu>>('/bao-cao/chay-thu').then((r) => r.data)
const loi = (p: Promise<unknown>) =>
  p.then(
    () => Promise.reject(new Error('phải lỗi')),
    (e: unknown) => e as ApiError,
  )

describe('Chạy thử — API', () => {
  it('POS gửi thoiGianBanGiay → lưu trên hóa đơn; số sai thì bỏ qua (không chặn bán); báo cáo tính từ hóa đơn đo được', async () => {
    await apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    const a = await sell({ thoiGianBanGiay: 12 })
    const b = await sell({ thoiGianBanGiay: -5 })
    const c = await sell({ thoiGianBanGiay: 2.5 } as Partial<HoaDonBody>)
    const docs = await collection('Hoa_don')
    const by = (ma: string) => docs.find((h) => h.maHoaDon === ma)?.thoiGianBanGiay
    expect([by(a.maHoaDon), by(b.maHoaDon), by(c.maHoaDon)]).toEqual([12, null, null])
    const r = await baoCao()
    expect(r.chiTieu.find((x) => x.ma === 'THOI_GIAN_BAN')).toMatchObject({
      giaTri: '60 giây',
      ketQua: 'CHUA_DAT',
    })
    expect(r.batDau).not.toBeNull()
  })

  it('quản lý sửa mục tiêu (kiểm giới hạn, ghi nhật ký); thu ngân không sửa được', async () => {
    const muc = {
      giayBan5Mon: 45,
      lechTonToiDaPhanTram: 3,
      tyLeMatHangCoGiaoDichPhanTram: 60,
      soNgayBanThatToiThieu: 21,
    }
    const e = await loi(apiSend('PUT', '/cau-hinh/muc-tieu-chay-thu', { ...muc, giayBan5Mon: 2 }))
    expect(e).toMatchObject({ status: 400, code: 'DU_LIEU_KHONG_HOP_LE' })
    expect((await loi(apiSend('PUT', '/cau-hinh/muc-tieu-chay-thu', { giayBan5Mon: 45 }))).status).toBe(400)
    const ch = (await apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/muc-tieu-chay-thu', muc)).data
    expect(ch.chayThu).toEqual(muc)
    expect((await baoCao()).mucTieu).toEqual(muc)
    const log = (await collection('Audit_log')).find((x) => x.hanhDong === 'DOI_MUC_TIEU_CHAY_THU')
    expect(log).toMatchObject({ truoc: MUC_TIEU_CHAY_THU_MAC_DINH, sau: muc })
    setDemoVaiTro('THU_NGAN')
    expect((await loi(apiSend('PUT', '/cau-hinh/muc-tieu-chay-thu', muc))).status).toBe(403)
  })
})

describe('Chạy thử — tiến độ chuẩn bị mở bán', () => {
  it('đếm tồn / giá đã xác minh / mã vạch thật (mã cân PLU tính là có); bỏ hàng ngừng bán; còn thiếu xếp theo nhóm', () => {
    const s = (o: Partial<SanPhamRecord> & { maSKU: string }) =>
      ({
        tenSanPham: o.maSKU,
        maDanhMuc: 'LA_B',
        maDonVi: 'GOI',
        dangKinhDoanh: true,
        loaiHang: 'HANG_HOA',
        giaDaXacMinh: false,
        maVachPhu: [],
        maPLU: null,
        theoDoiHanSuDung: false,
        giaBan: 10_000,
        ...o,
      }) as unknown as SanPhamRecord
    const r = chuanBiMoBan(
      [
        s({ maSKU: 'A', giaDaXacMinh: true, maVachPhu: ['8934567000116'] }), // đủ (có tồn bên dưới)
        s({ maSKU: 'B', maDanhMuc: 'LA_A' }), // thiếu cả 3, nhóm A trước
        s({ maSKU: 'C', maDonVi: 'KG', maPLU: '00012', giaDaXacMinh: true }), // mã cân = có mã; thiếu tồn
        s({ maSKU: 'D', dangKinhDoanh: false }), // ngừng bán → không tính
      ],
      [
        { maSKU: 'A', soLuongTon: '5' },
        { maSKU: 'C', soLuongTon: '0' },
      ] as unknown as TonKhoRecord[],
      [
        { maDanhMuc: 'A', tenDanhMuc: 'Nhóm A', maDanhMucCha: null, thuTu: 1 },
        { maDanhMuc: 'B', tenDanhMuc: 'Nhóm B', maDanhMucCha: null, thuTu: 2 },
        { maDanhMuc: 'LA_A', tenDanhMuc: 'Lá A', maDanhMucCha: 'A', thuTu: 0 },
        { maDanhMuc: 'LA_B', tenDanhMuc: 'Lá B', maDanhMucCha: 'B', thuTu: 0 },
      ] as unknown as DanhMucRecord[],
    )
    expect(r).toMatchObject({ soMatHangDangBan: 3, coTon: 1, daXacMinhGia: 2, coMaVachThat: 2 })
    expect(r.conThieu.map((x) => [x.maSKU, x.nhomHang, x.thieuTon, x.thieuGia, x.thieuMaVach])).toEqual([
      ['B', 'Nhóm A', true, true, true],
      ['C', 'Nhóm B', true, false, false],
    ])
  })

  it('API: chế độ demo trả tiến độ trên toàn bộ mặt hàng đang bán', async () => {
    const r = await baoCao()
    expect(r.chuanBi.soMatHangDangBan).toBeGreaterThan(600)
    expect(r.chuanBi.daXacMinhGia).toBe(0) // giá mẫu chưa xác minh
    expect(r.chuanBi.conThieu.length).toBe(r.chuanBi.soMatHangDangBan)
  })
})
