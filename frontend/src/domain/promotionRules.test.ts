import { describe, expect, it } from 'vitest'
import {
  type KhuyenMaiInput,
  type KhuyenMaiRuleContext,
  type MarginProduct,
  promotionMarginRows,
  sampleDiscount,
  validateKhuyenMai,
} from './promotionRules.ts'

const ctx: KhuyenMaiRuleContext = {
  today: '2026-11-13',
  tranGiamToiDaPhanTram: 30,
  danhMuc: new Set(['DM_BANH_KEO', 'DM_BIA', 'DM_DO_UONG']),
  sanPham: new Map([
    ['SP_KEO', { dangKinhDoanh: true, choPhepSoLe: false, soChuSoThapPhan: 0 }],
    ['SP_RAU', { dangKinhDoanh: true, choPhepSoLe: true, soChuSoThapPhan: 2 }],
    ['SP_NGUNG', { dangKinhDoanh: false, choPhepSoLe: false, soChuSoThapPhan: 0 }],
  ]),
  nhomKhachHang: new Set(['NKH_VIP']),
}

const base: KhuyenMaiInput = {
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
}

describe('validateKhuyenMai', () => {
  it('hợp lệ', () => expect(validateKhuyenMai(base, ctx)).toEqual({}))

  it('tên, phạm vi, % giảm (trần cấu hình), % hoặc tiền', () => {
    expect(validateKhuyenMai({ ...base, tenKhuyenMai: ' a ' }, ctx).tenKhuyenMai).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, apDungCho: { ...base.apDungCho, maDanhMuc: [] } }, ctx)[
        'apDungCho.maDanhMuc'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, apDungCho: { ...base.apDungCho, maDanhMuc: ['DM_X'] } }, ctx)[
        'apDungCho.maDanhMuc'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, apDungCho: { ...base.apDungCho, loai: 'SAN_PHAM' } }, ctx)[
        'apDungCho.maSKU'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, apDungCho: { ...base.apDungCho, maDanhMucLoaiTru: ['DM_X'] } }, ctx)[
        'apDungCho.maDanhMucLoaiTru'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, phanTramGiam: '30.01' } }, ctx)[
        'uuDai.phanTramGiam'
      ],
    ).toMatch(/trần/)
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, phanTramGiam: '30' } }, ctx)['uuDai.phanTramGiam'],
    ).toBeUndefined()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, phanTramGiam: '1.234' } }, ctx)[
        'uuDai.phanTramGiam'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, soTienGiam: 1_000 } }, ctx)['uuDai.phanTramGiam'],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, phanTramGiam: null } }, ctx)['uuDai.phanTramGiam'],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, giamToiDaMoiDong: 0 } }, ctx)[
        'uuDai.giamToiDaMoiDong'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, uuDai: { ...base.uuDai, phanTramGiam: null, soTienGiam: 0 } }, ctx)[
        'uuDai.soTienGiam'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, dieuKien: { soLuongToiThieuMoiDong: '0', giaTriDonToiThieu: -1 } }, ctx),
    ).toMatchObject({
      'dieuKien.soLuongToiThieuMoiDong': expect.any(String),
      'dieuKien.giaTriDonToiThieu': expect.any(String),
    })
  })

  it('giảm hóa đơn số tiền cố định cần giá trị đơn tối thiểu', () => {
    const hd: KhuyenMaiInput = {
      ...base,
      hinhThuc: 'GIAM_GIA_HOA_DON',
      uuDai: { ...base.uuDai, phanTramGiam: null, soTienGiam: 20_000 },
    }
    expect(validateKhuyenMai(hd, ctx)['dieuKien.giaTriDonToiThieu']).toBeTruthy()
    expect(
      validateKhuyenMai(
        { ...hd, dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 200_000 } },
        ctx,
      ),
    ).toEqual({})
    expect(validateKhuyenMai({ ...hd, hinhThuc: 'TANG_DIEM' }, ctx).hinhThuc).toBeTruthy()
  })

  it('mua X tặng Y: X bắt buộc, hàng tặng tồn tại, đang bán, số lượng hợp lệ theo đơn vị', () => {
    const gift: KhuyenMaiInput = {
      ...base,
      hinhThuc: 'MUA_HANG_TANG_HANG',
      dieuKien: { soLuongToiThieuMoiDong: '2', giaTriDonToiThieu: null },
      uuDai: { ...base.uuDai, phanTramGiam: null, hangTang: [{ maSKU: 'SP_KEO', soLuong: '1' }] },
    }
    expect(validateKhuyenMai(gift, ctx)).toEqual({})
    expect(
      validateKhuyenMai({ ...gift, dieuKien: { ...gift.dieuKien, soLuongToiThieuMoiDong: null } }, ctx)[
        'dieuKien.soLuongToiThieuMoiDong'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...gift, uuDai: { ...gift.uuDai, hangTang: [] } }, ctx)['uuDai.hangTang'],
    ).toBeTruthy()
    const six = Array.from({ length: 6 }, () => ({ maSKU: 'SP_KEO', soLuong: '1' }))
    expect(
      validateKhuyenMai({ ...gift, uuDai: { ...gift.uuDai, hangTang: six } }, ctx)['uuDai.hangTang'],
    ).toBeTruthy()
    const bad = validateKhuyenMai(
      {
        ...gift,
        uuDai: {
          ...gift.uuDai,
          hangTang: [
            { maSKU: 'SP_X', soLuong: '0' },
            { maSKU: 'SP_NGUNG', soLuong: '1.5' },
            { maSKU: 'SP_RAU', soLuong: '0.125' },
          ],
        },
      },
      ctx,
    )
    expect(Object.keys(bad).sort()).toEqual([
      'uuDai.hangTang.0.maSKU',
      'uuDai.hangTang.0.soLuong',
      'uuDai.hangTang.1.maSKU',
      'uuDai.hangTang.1.soLuong',
      'uuDai.hangTang.2.soLuong',
    ])
  })

  it('ngày, thứ, khung giờ, nhóm khách, ưu tiên, giới hạn', () => {
    expect(validateKhuyenMai({ ...base, tuNgay: '2026-13-01' }, ctx).tuNgay).toBeTruthy()
    expect(validateKhuyenMai({ ...base, denNgay: '' }, ctx).denNgay).toBeTruthy()
    expect(validateKhuyenMai({ ...base, denNgay: '2026-11-12', tuNgay: '2026-11-10' }, ctx).denNgay).toMatch(
      /đã qua/,
    )
    expect(
      validateKhuyenMai(
        { ...base, denNgay: '2026-11-12', tuNgay: '2026-11-10' },
        { ...ctx, denNgayCu: '2026-11-12' },
      ).denNgay,
    ).toBeUndefined()
    expect(validateKhuyenMai({ ...base, denNgay: '2026-11-12' }, ctx).denNgay).toMatch(/trước/)
    expect(
      validateKhuyenMai({ ...base, lichApDung: { thuTrongTuan: [], khungGio: null } }, ctx)[
        'lichApDung.thuTrongTuan'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, lichApDung: { thuTrongTuan: [8], khungGio: null } }, ctx)[
        'lichApDung.thuTrongTuan'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, lichApDung: { thuTrongTuan: [1, 1], khungGio: null } }, ctx)[
        'lichApDung.thuTrongTuan'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai({ ...base, lichApDung: { thuTrongTuan: null, khungGio: [] } }, ctx)[
        'lichApDung.khungGio'
      ],
    ).toBeTruthy()
    expect(
      validateKhuyenMai(
        { ...base, lichApDung: { thuTrongTuan: null, khungGio: [{ tu: '25:00', den: '10:00' }] } },
        ctx,
      )['lichApDung.khungGio.0'],
    ).toBeTruthy()
    expect(
      validateKhuyenMai(
        { ...base, lichApDung: { thuTrongTuan: null, khungGio: [{ tu: '10:00', den: '10:00' }] } },
        ctx,
      )['lichApDung.khungGio.0'],
    ).toBeTruthy()
    expect(
      validateKhuyenMai(
        { ...base, lichApDung: { thuTrongTuan: [6, 7], khungGio: [{ tu: '22:00', den: '02:00' }] } },
        ctx,
      ),
    ).toEqual({})
    expect(
      validateKhuyenMai({ ...base, nhomKhachHangApDung: ['NKH_X'] }, ctx).nhomKhachHangApDung,
    ).toBeTruthy()
    expect(validateKhuyenMai({ ...base, nhomKhachHangApDung: [] }, ctx).nhomKhachHangApDung).toBeTruthy()
    expect(validateKhuyenMai({ ...base, uuTien: 1001 }, ctx).uuTien).toBeTruthy()
    expect(validateKhuyenMai({ ...base, gioiHanLuotMoiKhach: 0, tongLuotToiDa: 1.5 }, ctx)).toMatchObject({
      gioiHanLuotMoiKhach: expect.any(String),
      tongLuotToiDa: expect.any(String),
    })
  })
})

describe('promotionMarginRows — rào chắn biên B-11', () => {
  const danhMucCha = (m: string) => (m === 'DM_BIA' ? 'DM_DO_UONG' : null)
  const products: MarginProduct[] = [
    {
      maSKU: 'SP_KEO',
      tenSanPham: 'Kẹo',
      maDanhMuc: 'DM_BANH_KEO',
      dangKinhDoanh: true,
      giaVon: 7_000,
      donVi: [{ maDonVi: 'GOI', tenDonVi: 'Gói', heSoQuyDoi: '1', giaBan: 10_000 }],
    },
    {
      maSKU: 'SP_BIA',
      tenSanPham: 'Bia',
      maDanhMuc: 'DM_BIA',
      dangKinhDoanh: true,
      giaVon: 17_600, // biên 12%
      donVi: [
        { maDonVi: 'LON', tenDonVi: 'Lon', heSoQuyDoi: '1', giaBan: 20_000 },
        { maDonVi: 'THUNG', tenDonVi: 'Thùng', heSoQuyDoi: '24', giaBan: 456_000 }, // 19.000/lon → biên 7,4%
      ],
    },
    {
      maSKU: 'SP_NGUNG',
      tenSanPham: 'Ngừng',
      maDanhMuc: 'DM_BIA',
      dangKinhDoanh: false,
      giaVon: 1,
      donVi: [{ maDonVi: 'LON', tenDonVi: 'Lon', heSoQuyDoi: '1', giaBan: 1 }],
    },
  ]
  const opts = { bienToiThieuPhanTram: 5, danhMucCha }

  it('giảm 10% mọi hàng: bia (biên 12%) vi phạm ở cả lon và thùng; kẹo đạt; hàng ngừng bán bỏ qua; xấu nhất trước', () => {
    const rows = promotionMarginRows(
      {
        hinhThuc: 'GIAM_GIA_HANG',
        apDungCho: { loai: 'TAT_CA', maDanhMuc: [], baoGomDanhMucCon: true, maDanhMucLoaiTru: [], maSKU: [] },
        dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
        uuDai: {
          phanTramGiam: '10',
          soTienGiam: null,
          giamToiDaMoiDong: null,
          giamToiDaHoaDon: null,
          hangTang: null,
        },
      },
      products,
      opts,
    )
    expect(rows.map((r) => [r.maSKU, r.maDonVi, r.datSan])).toEqual([
      ['SP_BIA', 'THUNG', false],
      ['SP_BIA', 'LON', false],
      ['SP_KEO', 'GOI', true],
    ])
    expect(rows[2]).toMatchObject({ giaSauKm: 9_000, bienSauKmBps: 2222 }) // (9.000 − 7.000)/9.000
  })

  it('trần giảm/dòng + SL tối thiểu: xét đúng số lượng tối thiểu', () => {
    const k = {
      hinhThuc: 'GIAM_GIA_HANG' as const,
      apDungCho: {
        loai: 'SAN_PHAM' as const,
        maDanhMuc: [],
        baoGomDanhMucCon: false,
        maDanhMucLoaiTru: [],
        maSKU: ['SP_BIA'],
      },
      dieuKien: { soLuongToiThieuMoiDong: '6', giaTriDonToiThieu: null },
      uuDai: {
        phanTramGiam: '10',
        soTienGiam: null,
        giamToiDaMoiDong: 5_000,
        giamToiDaHoaDon: null,
        hangTang: null,
      },
    }
    const rows = promotionMarginRows(k, products, opts)
    // 6 lon = 120.000, giảm tối đa 5.000 → biên (115.000 − 105.600)/115.000 = 8,17% ≥ 5% ; 1 thùng 456.000 − 5.000 → 6,3%
    expect(rows.every((r) => r.datSan)).toBe(true)
  })

  it('giảm hóa đơn: tỷ lệ xấu nhất = min(%, trần / giá trị tối thiểu); loại trừ bia thì đạt', () => {
    const k = {
      hinhThuc: 'GIAM_GIA_HOA_DON' as const,
      apDungCho: {
        loai: 'TAT_CA' as const,
        maDanhMuc: [],
        baoGomDanhMucCon: true,
        maDanhMucLoaiTru: [],
        maSKU: [],
      },
      dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: 500_000 },
      uuDai: {
        phanTramGiam: '10',
        soTienGiam: null,
        giamToiDaMoiDong: null,
        giamToiDaHoaDon: 10_000,
        hangTang: null,
      },
    }
    // tỷ lệ thực tế ≤ 10.000/500.000 = 2% → cả bia cũng đạt
    expect(promotionMarginRows(k, products, opts).every((r) => r.datSan)).toBe(true)
    const noCap = { ...k, uuDai: { ...k.uuDai, giamToiDaHoaDon: null } }
    expect(
      promotionMarginRows(noCap, products, opts)
        .filter((r) => !r.datSan)
        .map((r) => r.maSKU),
    ).toEqual(['SP_BIA', 'SP_BIA'])
    const excl = { ...noCap, apDungCho: { ...noCap.apDungCho, maDanhMucLoaiTru: ['DM_DO_UONG'] } }
    expect(promotionMarginRows(excl, products, opts).map((r) => r.maSKU)).toEqual(['SP_KEO'])
    const fixed = {
      ...k,
      uuDai: { ...k.uuDai, phanTramGiam: null, soTienGiam: 600_000, giamToiDaHoaDon: null },
    }
    expect(promotionMarginRows(fixed, products, opts).every((r) => !r.datSan)).toBe(true) // ≥ 100%
  })

  it('mua 2 tặng 1 cùng loại: doanh thu 2 gói, giá vốn 3 gói', () => {
    const k = {
      hinhThuc: 'MUA_HANG_TANG_HANG' as const,
      apDungCho: {
        loai: 'SAN_PHAM' as const,
        maDanhMuc: [],
        baoGomDanhMucCon: false,
        maDanhMucLoaiTru: [],
        maSKU: ['SP_KEO'],
      },
      dieuKien: { soLuongToiThieuMoiDong: '2', giaTriDonToiThieu: null },
      uuDai: {
        phanTramGiam: null,
        soTienGiam: null,
        giamToiDaMoiDong: null,
        giamToiDaHoaDon: null,
        hangTang: [{ maSKU: 'SP_KEO', soLuong: '1' }],
      },
    }
    const [row] = promotionMarginRows(k, products, { ...opts, giaVonHangTang: () => 7_000 })
    expect(row).toMatchObject({ datSan: false, bienSauKmBps: -500 }) // (20.000 − 21.000)/20.000
    const k3 = { ...k, dieuKien: { ...k.dieuKien, soLuongToiThieuMoiDong: '4' } }
    const [row3] = promotionMarginRows(k3, products, { ...opts, giaVonHangTang: () => 7_000 })
    expect(row3).toMatchObject({ datSan: true, bienSauKmBps: 1250 }) // (40.000 − 35.000)/40.000
  })

  it('tiền giảm mẫu', () => {
    expect(
      sampleDiscount(
        {
          hinhThuc: 'GIAM_GIA_HANG',
          uuDai: {
            phanTramGiam: '10',
            soTienGiam: null,
            giamToiDaMoiDong: 500,
            giamToiDaHoaDon: null,
            hangTang: null,
          },
        },
        10_000,
      ),
    ).toBe(500)
    expect(
      sampleDiscount(
        {
          hinhThuc: 'GIAM_GIA_HOA_DON',
          uuDai: {
            phanTramGiam: null,
            soTienGiam: 20_000,
            giamToiDaMoiDong: null,
            giamToiDaHoaDon: null,
            hangTang: null,
          },
        },
        10_000,
      ),
    ).toBe(10_000)
  })
})
