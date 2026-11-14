import { describe, expect, it } from 'vitest'
import {
  type KhuyenMaiQuyTac,
  type PromotionContext,
  type PromotionLine,
  evaluatePromotions,
  floorDivDecimal,
  inPromotionScope,
  inTimeWindow,
  isPromotionApplicable,
  percentOf,
  portionOf,
  promotionPeriod,
} from './promotion.ts'

// Cây nhóm: DM_BANH_KEO > DM_BANH_QUY ; DM_DO_UONG > DM_BIA, DM_NUOC_NGOT
const PARENT: Record<string, string | null> = {
  DM_BANH_KEO: null,
  DM_BANH_QUY: 'DM_BANH_KEO',
  DM_DO_UONG: null,
  DM_BIA: 'DM_DO_UONG',
  DM_NUOC_NGOT: 'DM_DO_UONG',
}
const danhMucCha = (m: string) => PARENT[m] ?? null

// 13/11/2026 là Thứ Sáu. 10:00 giờ VN = 03:00Z
const NOW = '2026-11-13T03:00:00.000Z'

function km(over: Partial<KhuyenMaiQuyTac> & Pick<KhuyenMaiQuyTac, 'maKhuyenMai'>): KhuyenMaiQuyTac {
  return {
    hinhThuc: 'GIAM_GIA_HANG',
    apDungCho: { loai: 'TAT_CA', maDanhMuc: [], baoGomDanhMucCon: true, maDanhMucLoaiTru: [], maSKU: [] },
    dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
    uuDai: {
      phanTramGiam: null,
      soTienGiam: null,
      giamToiDaMoiDong: null,
      giamToiDaHoaDon: null,
      hangTang: null,
    },
    hieuLucTu: '2026-11-11T17:00:00.000Z',
    hieuLucDen: '2026-11-30T16:59:59.999Z',
    lichApDung: { thuTrongTuan: null, khungGio: null },
    nhomKhachHangApDung: null,
    choPhepCongDon: false,
    uuTien: 100,
    gioiHanLuotMoiKhach: null,
    tongLuotToiDa: null,
    soLuotDaDung: 0,
    maLoHangApDung: [],
    trangThai: 'KICH_HOAT',
    ...over,
  }
}
const pct = (p: string, cap: number | null = null) => ({
  phanTramGiam: p,
  soTienGiam: null,
  giamToiDaMoiDong: cap,
  giamToiDaHoaDon: cap,
  hangTang: null,
})
const amount = (v: number) => ({
  phanTramGiam: null,
  soTienGiam: v,
  giamToiDaMoiDong: null,
  giamToiDaHoaDon: null,
  hangTang: null,
})
const danhMuc = (...m: string[]) => ({
  loai: 'DANH_MUC' as const,
  maDanhMuc: m,
  baoGomDanhMucCon: true,
  maDanhMucLoaiTru: [],
  maSKU: [],
})
const line = (
  maSKU: string,
  maDanhMuc: string,
  soLuong: string,
  donGia: number,
  over: Partial<PromotionLine> = {},
) => ({
  maSKU,
  maDanhMuc,
  soLuong,
  heSoQuyDoi: '1',
  donGia,
  giamGiaDong: 0,
  ...over,
})
const ctx = (over: Partial<PromotionContext> = {}): PromotionContext => ({
  now: NOW,
  danhMucCha,
  khachHang: null,
  giaHangTang: (sku) => ({ SP_BANH: 10_000, SP_KEO: 5_000, SP_COCA: 12_000 })[sku],
  ...over,
})

describe('hiệu lực', () => {
  it('trạng thái, ngày (ranh giới 00:00 / 23:59:59.999 giờ VN)', () => {
    const k = km({ maKhuyenMai: 'KM_CH001_100', hieuLucTu: '2026-11-14T17:00:00.000Z' }) // từ 15/11
    // 23:30 ngày 14/11 giờ VN → chưa hiệu lực; 00:30 ngày 15/11 → hiệu lực (CLAUDE.md §16.2 Timezone)
    expect(isPromotionApplicable(k, ctx({ now: '2026-11-14T16:30:00.000Z' }))).toBe(false)
    expect(isPromotionApplicable(k, ctx({ now: '2026-11-14T17:30:00.000Z' }))).toBe(true)
    expect(promotionPeriod(k, '2026-11-14T16:30:00.000Z')).toBe('CHUA_BAT_DAU')
    expect(promotionPeriod(k, '2026-12-01T00:00:00.000Z')).toBe('DA_HET_HAN')
    for (const t of ['NHAP', 'TAM_DUNG', 'KET_THUC'] as const)
      expect(isPromotionApplicable(km({ maKhuyenMai: 'KM_CH001_101', trangThai: t }), ctx())).toBe(false)
  })

  it('thứ trong tuần & khung giờ theo giờ VN, khung vắt qua nửa đêm', () => {
    expect(
      isPromotionApplicable(
        km({ maKhuyenMai: 'K1', lichApDung: { thuTrongTuan: [5], khungGio: null } }),
        ctx(),
      ),
    ).toBe(true)
    expect(
      isPromotionApplicable(
        km({ maKhuyenMai: 'K1', lichApDung: { thuTrongTuan: [6, 7], khungGio: null } }),
        ctx(),
      ),
    ).toBe(false)
    expect(inTimeWindow(NOW, { tu: '09:00', den: '10:00' })).toBe(false) // giờ kết thúc không tính
    expect(inTimeWindow(NOW, { tu: '10:00', den: '11:00' })).toBe(true)
    expect(inTimeWindow('2026-11-13T16:30:00.000Z', { tu: '22:00', den: '02:00' })).toBe(true) // 23:30 VN
    expect(inTimeWindow('2026-11-13T18:30:00.000Z', { tu: '22:00', den: '02:00' })).toBe(true) // 01:30 VN
    expect(inTimeWindow('2026-11-13T19:30:00.000Z', { tu: '22:00', den: '02:00' })).toBe(false) // 02:30 VN
    const golden = km({
      maKhuyenMai: 'K2',
      lichApDung: { thuTrongTuan: null, khungGio: [{ tu: '17:00', den: '19:00' }] },
    })
    expect(isPromotionApplicable(golden, ctx())).toBe(false)
    expect(isPromotionApplicable(golden, ctx({ now: '2026-11-13T10:15:00.000Z' }))).toBe(true)
  })

  it('nhóm khách, giới hạn lượt, KM theo lô, hình thức chưa hỗ trợ', () => {
    const vip = km({ maKhuyenMai: 'K3', nhomKhachHangApDung: ['NKH_VIP'] })
    expect(isPromotionApplicable(vip, ctx())).toBe(false)
    expect(isPromotionApplicable(vip, ctx({ khachHang: { maNhom: 'NKH_THANH_VIEN' } }))).toBe(false)
    expect(isPromotionApplicable(vip, ctx({ khachHang: { maNhom: 'NKH_VIP' } }))).toBe(true)
    expect(isPromotionApplicable(km({ maKhuyenMai: 'K4', tongLuotToiDa: 5, soLuotDaDung: 5 }), ctx())).toBe(
      false,
    )
    const perCustomer = km({ maKhuyenMai: 'K5', gioiHanLuotMoiKhach: 1 })
    expect(isPromotionApplicable(perCustomer, ctx())).toBe(false) // cần biết khách
    expect(isPromotionApplicable(perCustomer, ctx({ khachHang: { maNhom: null } }))).toBe(true)
    expect(
      isPromotionApplicable(perCustomer, ctx({ khachHang: { maNhom: null }, luotDaDungCuaKhach: { K5: 1 } })),
    ).toBe(false)
    // KM theo lô: chỉ hình thức giảm giá hàng
    expect(isPromotionApplicable(km({ maKhuyenMai: 'K6', maLoHangApDung: ['LH202611_0001'] }), ctx())).toBe(
      true,
    )
    expect(
      isPromotionApplicable(
        km({ maKhuyenMai: 'K6B', hinhThuc: 'GIAM_GIA_HOA_DON', maLoHangApDung: ['LH202611_0001'] }),
        ctx(),
      ),
    ).toBe(false)
    expect(isPromotionApplicable(km({ maKhuyenMai: 'K7', hinhThuc: 'TANG_DIEM' }), ctx())).toBe(false)
  })

  it('phạm vi: nhóm gồm nhóm con, loại trừ, theo SKU', () => {
    const doUong = { apDungCho: { ...danhMuc('DM_DO_UONG'), maDanhMucLoaiTru: ['DM_BIA'] } }
    expect(inPromotionScope(doUong, 'SP_COCA', 'DM_NUOC_NGOT', danhMucCha)).toBe(true)
    expect(inPromotionScope(doUong, 'SP_BIA', 'DM_BIA', danhMucCha)).toBe(false)
    expect(
      inPromotionScope(
        { apDungCho: { ...danhMuc('DM_DO_UONG'), baoGomDanhMucCon: false } },
        'SP_COCA',
        'DM_NUOC_NGOT',
        danhMucCha,
      ),
    ).toBe(false)
    const sku = {
      apDungCho: {
        loai: 'SAN_PHAM' as const,
        maDanhMuc: [],
        baoGomDanhMucCon: false,
        maDanhMucLoaiTru: [],
        maSKU: ['SP_A'],
      },
    }
    expect(inPromotionScope(sku, 'SP_A', 'DM_BIA', danhMucCha)).toBe(true)
    expect(inPromotionScope(sku, 'SP_B', 'DM_BIA', danhMucCha)).toBe(false)
  })
})

describe('số học', () => {
  it('% làm tròn xuống, chia sàn số thập phân', () => {
    expect(percentOf(25_999, '10')).toBe(2_599)
    expect(percentOf(10_000, '12.5')).toBe(1_250)
    expect(floorDivDecimal('5', '2')).toBe(2)
    expect(floorDivDecimal('1.5', '0.5')).toBe(3)
    expect(() => floorDivDecimal('1', '0')).toThrow()
  })
})

describe('evaluatePromotions — giảm giá hàng', () => {
  it('giảm 10% bánh kẹo: chỉ dòng thuộc nhóm (gồm nhóm con), làm tròn xuống, trần mỗi dòng', () => {
    const r = evaluatePromotions(
      [km({ maKhuyenMai: 'KM_CH001_035', apDungCho: danhMuc('DM_BANH_KEO'), uuDai: pct('10', 3_000) })],
      [
        line('SP_BANH', 'DM_BANH_QUY', '3', 8_333),
        line('SP_COCA', 'DM_NUOC_NGOT', '1', 12_000),
        line('SP_KEO', 'DM_BANH_KEO', '10', 5_000),
      ],
      ctx(),
    )
    expect(r.dong).toEqual([
      [{ maKhuyenMai: 'KM_CH001_035', soTienGiam: 2_499 }], // floor(24.999 × 10%)
      [],
      [{ maKhuyenMai: 'KM_CH001_035', soTienGiam: 3_000 }], // 5.000 > trần 3.000
    ])
    expect(r.hoaDon).toEqual([])
  })

  it('giảm tiền cố định / dòng không vượt thành tiền sau giảm tay; SL tối thiểu theo đơn vị cơ bản', () => {
    const k = km({
      maKhuyenMai: 'K1',
      uuDai: amount(5_000),
      dieuKien: { soLuongToiThieuMoiDong: '24', giaTriDonToiThieu: null },
    })
    const r = evaluatePromotions(
      [k],
      [
        line('SP_COCA', 'DM_NUOC_NGOT', '1', 280_000, { heSoQuyDoi: '24' }), // 1 thùng = 24 lon → đạt
        line('SP_X', 'DM_NUOC_NGOT', '23', 1_000), // 23 < 24 → không đạt
        line('SP_Y', 'DM_NUOC_NGOT', '30', 100, { giamGiaDong: 1_000 }), // thành tiền 3.000 − 1.000 = 2.000
      ],
      ctx(),
    )
    expect(r.dong).toEqual([
      [{ maKhuyenMai: 'K1', soTienGiam: 5_000 }],
      [],
      [{ maKhuyenMai: 'K1', soTienGiam: 2_000 }],
    ])
  })

  it('giá trị đơn tối thiểu tính trên tiền hàng trước KM (đã trừ giảm tay)', () => {
    const k = km({
      maKhuyenMai: 'K1',
      uuDai: pct('10'),
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 100_000 },
    })
    expect(evaluatePromotions([k], [line('A', 'DM_BIA', '1', 99_999)], ctx()).dong[0]).toEqual([])
    expect(evaluatePromotions([k], [line('A', 'DM_BIA', '1', 100_000)], ctx()).dong[0]).toEqual([
      { maKhuyenMai: 'K1', soTienGiam: 10_000 },
    ])
  })

  it('không cộng dồn: ưu tiên cao thắng; cùng ưu tiên → lợi hơn cho khách; hòa → mã nhỏ', () => {
    const l = [line('SP_KEO', 'DM_BANH_KEO', '1', 100_000)]
    const a = km({ maKhuyenMai: 'KM_A', uuDai: pct('5'), uuTien: 200 })
    const b = km({ maKhuyenMai: 'KM_B', uuDai: pct('20'), uuTien: 100 })
    expect(evaluatePromotions([a, b], l, ctx()).dong[0]).toEqual([{ maKhuyenMai: 'KM_A', soTienGiam: 5_000 }])
    const c = km({ maKhuyenMai: 'KM_C', uuDai: pct('20') })
    const d = km({ maKhuyenMai: 'KM_D', uuDai: pct('10') })
    expect(evaluatePromotions([d, c], l, ctx()).dong[0]).toEqual([
      { maKhuyenMai: 'KM_C', soTienGiam: 20_000 },
    ])
    const e = km({ maKhuyenMai: 'KM_E', uuDai: amount(10_000) })
    expect(evaluatePromotions([e, d], l, ctx()).dong[0]).toEqual([
      { maKhuyenMai: 'KM_D', soTienGiam: 10_000 },
    ])
  })

  it('cộng dồn: mọi KM cho cộng dồn, tổng không vượt thành tiền; KM không cộng dồn ưu tiên thấp bị bỏ', () => {
    const l = [line('SP_KEO', 'DM_BANH_KEO', '1', 10_000)]
    const s1 = km({ maKhuyenMai: 'S1', uuDai: pct('60'), choPhepCongDon: true, uuTien: 300 })
    const s2 = km({ maKhuyenMai: 'S2', uuDai: pct('50'), choPhepCongDon: true, uuTien: 300 })
    const n = km({ maKhuyenMai: 'N', uuDai: pct('90'), uuTien: 100 })
    expect(evaluatePromotions([n, s2, s1], l, ctx()).dong[0]).toEqual([
      { maKhuyenMai: 'S1', soTienGiam: 6_000 },
      { maKhuyenMai: 'S2', soTienGiam: 4_000 }, // chỉ còn 4.000
    ])
  })

  it('nhiều nhóm KM không cộng dồn chạy song song trên các nhóm hàng khác nhau (như Tết bánh kẹo + nước ngọt)', () => {
    const r = evaluatePromotions(
      [
        km({ maKhuyenMai: 'KM_BK', apDungCho: danhMuc('DM_BANH_KEO'), uuDai: pct('12') }),
        km({ maKhuyenMai: 'KM_DU', apDungCho: danhMuc('DM_DO_UONG'), uuDai: pct('10') }),
      ],
      [line('SP_KEO', 'DM_BANH_KEO', '1', 10_000), line('SP_COCA', 'DM_NUOC_NGOT', '1', 10_000)],
      ctx(),
    )
    expect(r.dong).toEqual([
      [{ maKhuyenMai: 'KM_BK', soTienGiam: 1_200 }],
      [{ maKhuyenMai: 'KM_DU', soTienGiam: 1_000 }],
    ])
  })
})

describe('evaluatePromotions — mua X tặng Y (nhân bội, đếm theo SKU)', () => {
  const gift = (over: Partial<KhuyenMaiQuyTac> = {}) =>
    km({
      maKhuyenMai: 'KM_TANG',
      hinhThuc: 'MUA_HANG_TANG_HANG',
      apDungCho: danhMuc('DM_BANH_KEO'),
      dieuKien: { soLuongToiThieuMoiDong: '2', giaTriDonToiThieu: null },
      uuDai: { ...amount(1), soTienGiam: null, hangTang: [{ maSKU: 'SP_KEO', soLuong: '1' }] },
      ...over,
    })

  it('mua 2 tặng 1: mua 4 → tặng 2, mua 5 → tặng 2; cộng các dòng cùng SKU (lẻ + thùng)', () => {
    const at = (qty: string) =>
      evaluatePromotions([gift()], [line('SP_BANH', 'DM_BANH_QUY', qty, 10_000)], ctx()).hangTang
    expect(at('1')).toEqual([])
    expect(at('4')).toEqual([{ maKhuyenMai: 'KM_TANG', maSKU: 'SP_KEO', soLuong: '2' }])
    expect(at('5')).toEqual([{ maKhuyenMai: 'KM_TANG', maSKU: 'SP_KEO', soLuong: '2' }])
    const mixed = evaluatePromotions(
      [gift({ dieuKien: { soLuongToiThieuMoiDong: '10', giaTriDonToiThieu: null } })],
      [
        line('SP_BANH', 'DM_BANH_QUY', '1', 100_000, { heSoQuyDoi: '12' }),
        line('SP_BANH', 'DM_BANH_QUY', '9', 10_000),
      ],
      ctx(),
    )
    expect(mixed.hangTang).toEqual([{ maKhuyenMai: 'KM_TANG', maSKU: 'SP_KEO', soLuong: '2' }]) // 21 / 10 = 2
    // Hai SKU khác nhau cùng nhóm KHÔNG gộp: 1 + 1 không đủ "mua 2"
    const two = evaluatePromotions(
      [gift()],
      [line('SP_BANH', 'DM_BANH_QUY', '1', 10_000), line('SP_KHAC', 'DM_BANH_KEO', '1', 10_000)],
      ctx(),
    )
    expect(two.hangTang).toEqual([])
  })

  it('hàng tặng không bán được (không có giá) → bỏ quà đó', () => {
    const r = evaluatePromotions(
      [
        gift({
          uuDai: { ...amount(1), soTienGiam: null, hangTang: [{ maSKU: 'SP_KHONG_CO', soLuong: '1' }] },
        }),
      ],
      [line('SP_BANH', 'DM_BANH_QUY', '2', 10_000)],
      ctx(),
    )
    expect(r.hangTang).toEqual([])
  })

  it('quà tặng không cộng dồn với giảm giá dòng cùng SKU: chọn KM lợi hơn trong cùng ưu tiên', () => {
    const l = [line('SP_BANH', 'DM_BANH_QUY', '2', 10_000)]
    const small = km({ maKhuyenMai: 'KM_GIAM', apDungCho: danhMuc('DM_BANH_KEO'), uuDai: pct('10') }) // 2.000
    const r = evaluatePromotions([small, gift()], l, ctx()) // quà trị giá 5.000 > 2.000
    expect(r.dong[0]).toEqual([])
    expect(r.hangTang).toHaveLength(1)
    const big = km({ maKhuyenMai: 'KM_GIAM', apDungCho: danhMuc('DM_BANH_KEO'), uuDai: pct('30') }) // 6.000
    const r2 = evaluatePromotions([big, gift()], l, ctx())
    expect(r2.dong[0]).toEqual([{ maKhuyenMai: 'KM_GIAM', soTienGiam: 6_000 }])
    expect(r2.hangTang).toEqual([])
  })
})

describe('evaluatePromotions — giảm giá hóa đơn', () => {
  const hd = (over: Partial<KhuyenMaiQuyTac> = {}) =>
    km({
      maKhuyenMai: 'KM_HD',
      hinhThuc: 'GIAM_GIA_HOA_DON',
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 200_000 },
      uuDai: pct('5', 15_000),
      ...over,
    })

  it('đạt giá trị tối thiểu trên tiền hàng thuộc phạm vi; trần giảm; loại trừ bia khỏi cả điều kiện lẫn phân bổ', () => {
    const k = hd({
      apDungCho: {
        loai: 'TAT_CA',
        maDanhMuc: [],
        baoGomDanhMucCon: true,
        maDanhMucLoaiTru: ['DM_BIA'],
        maSKU: [],
      },
    })
    const lines = [line('SP_KEO', 'DM_BANH_KEO', '1', 150_000), line('SP_BIA', 'DM_BIA', '1', 100_000)]
    expect(evaluatePromotions([k], lines, ctx()).hoaDon).toEqual([]) // chỉ 150.000 thuộc phạm vi
    const more = [line('SP_KEO', 'DM_BANH_KEO', '1', 400_000), line('SP_BIA', 'DM_BIA', '1', 100_000)]
    expect(evaluatePromotions([k], more, ctx()).hoaDon).toEqual([
      { maKhuyenMai: 'KM_HD', soTienGiam: 15_000, apDung: [true, false] },
    ])
  })

  it('xung đột với KM cấp hàng (không cộng dồn) → chọn phương án lợi hơn cho khách', () => {
    const lineKm = km({ maKhuyenMai: 'KM_DONG', apDungCho: danhMuc('DM_BANH_KEO'), uuDai: pct('10') })
    const lines = [line('SP_KEO', 'DM_BANH_KEO', '1', 100_000), line('SP_COCA', 'DM_NUOC_NGOT', '1', 200_000)]
    // KM dòng 10.000 vs KM hóa đơn 5% của 300.000 = 15.000 (không trần) → chọn KM hóa đơn, bỏ KM dòng
    const r = evaluatePromotions([lineKm, hd({ uuDai: pct('5') })], lines, ctx())
    expect(r.dong).toEqual([[], []])
    expect(r.hoaDon).toEqual([{ maKhuyenMai: 'KM_HD', soTienGiam: 15_000, apDung: [true, true] }])
    // KM hóa đơn có trần 5.000 → KM dòng lợi hơn
    const r2 = evaluatePromotions([lineKm, hd({ uuDai: pct('5', 5_000) })], lines, ctx())
    expect(r2.dong[0]).toEqual([{ maKhuyenMai: 'KM_DONG', soTienGiam: 10_000 }])
    expect(r2.hoaDon).toEqual([])
  })

  it('cả hai phía cho cộng dồn → KM hóa đơn tính trên tiền hàng sau KM cấp hàng', () => {
    const lineKm = km({
      maKhuyenMai: 'KM_DONG',
      apDungCho: danhMuc('DM_BANH_KEO'),
      uuDai: pct('10'),
      choPhepCongDon: true,
    })
    const r = evaluatePromotions(
      [lineKm, hd({ uuDai: pct('5'), choPhepCongDon: true })],
      [line('SP_KEO', 'DM_BANH_KEO', '1', 100_000), line('SP_COCA', 'DM_NUOC_NGOT', '1', 200_000)],
      ctx(),
    )
    expect(r.dong[0]).toEqual([{ maKhuyenMai: 'KM_DONG', soTienGiam: 10_000 }])
    expect(r.hoaDon).toEqual([{ maKhuyenMai: 'KM_HD', soTienGiam: 14_500, apDung: [true, true] }]) // 5% × 290.000
  })

  it('giảm số tiền cố định; nhiều KM hóa đơn cho cộng dồn không vượt tiền hàng', () => {
    const lines = [line('SP_KEO', 'DM_BANH_KEO', '1', 250_000)]
    const a = hd({ maKhuyenMai: 'HD_A', uuDai: amount(200_000), choPhepCongDon: true })
    const b = hd({ maKhuyenMai: 'HD_B', uuDai: amount(100_000), choPhepCongDon: true })
    expect(evaluatePromotions([b, a], lines, ctx()).hoaDon).toEqual([
      { maKhuyenMai: 'HD_A', soTienGiam: 200_000, apDung: [true] },
      { maKhuyenMai: 'HD_B', soTienGiam: 50_000, apDung: [true] },
    ])
  })

  it('không có KM / không có dòng → kết quả rỗng', () => {
    expect(evaluatePromotions([], [line('A', 'DM_BIA', '1', 1_000)], ctx())).toEqual({
      dong: [[]],
      hoaDon: [],
      hangTang: [],
    })
    expect(evaluatePromotions([hd()], [], ctx())).toEqual({ dong: [], hoaDon: [], hangTang: [] })
  })
})

describe('evaluatePromotions — KM theo lô (AI-03)', () => {
  const lotKm = km({
    maKhuyenMai: 'KM_LO',
    apDungCho: {
      loai: 'SAN_PHAM',
      maDanhMuc: [],
      baoGomDanhMucCon: false,
      maDanhMucLoaiTru: [],
      maSKU: ['SP_SUA'],
    },
    uuDai: pct('20'),
    maLoHangApDung: ['LH_CAN_HAN'],
  })
  it('chỉ phần số lượng xuất từ lô cận hạn được giảm; dòng không có phân bổ lô thì không áp', () => {
    const lo = [
      { maLoHang: 'LH_CAN_HAN', soLuongQuyDoi: '3' },
      { maLoHang: 'LH_MOI', soLuongQuyDoi: '2' },
    ]
    const r = evaluatePromotions([lotKm], [line('SP_SUA', 'DM_SUA', '5', 10_000, { lo })], ctx())
    expect(r.dong[0]).toEqual([{ maKhuyenMai: 'KM_LO', soTienGiam: 6_000 }]) // 20% × 3 × 10.000
    expect(evaluatePromotions([lotKm], [line('SP_SUA', 'DM_SUA', '5', 10_000)], ctx()).dong[0]).toEqual([])
    const other = [{ maLoHang: 'LH_MOI', soLuongQuyDoi: '5' }]
    expect(
      evaluatePromotions([lotKm], [line('SP_SUA', 'DM_SUA', '5', 10_000, { lo: other })], ctx()).dong[0],
    ).toEqual([])
  })
  it('đơn vị quy đổi: phần theo đơn vị cơ bản (1 thùng 24 hộp, 6 hộp từ lô cận hạn = 1/4 thành tiền)', () => {
    const r = evaluatePromotions(
      [lotKm],
      [
        line('SP_SUA', 'DM_SUA', '1', 240_000, {
          heSoQuyDoi: '24',
          lo: [
            { maLoHang: 'LH_CAN_HAN', soLuongQuyDoi: '6' },
            { maLoHang: 'LH_MOI', soLuongQuyDoi: '18' },
          ],
        }),
      ],
      ctx(),
    )
    expect(r.dong[0]).toEqual([{ maKhuyenMai: 'KM_LO', soTienGiam: 12_000 }])
    expect(portionOf(10_000, '1', '3')).toBe(3_333)
    expect(portionOf(10_000, '3', '3')).toBe(10_000)
  })
})
