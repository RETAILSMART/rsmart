import { describe, expect, it } from 'vitest'
import { ghepSaoKe } from './doiSoatChuyenKhoan.ts'
import {
  docNgay,
  docSaoKe,
  docSoTien,
  khoaDongSaoKe,
  maRsmTrongNoiDung,
  nhanCot,
  timTieuDe,
} from './saoKe.ts'

describe('Đọc sao kê ngân hàng (DMC-28)', () => {
  it('tìm hàng tiêu đề dưới các dòng tên ngân hàng; cột Ghi nợ / Ghi có; chỉ lấy tiền vào; bỏ dòng tổng', () => {
    const table = [
      ['NGÂN HÀNG TMCP ...', '', '', '', ''],
      ['SAO KÊ TÀI KHOẢN 0123456789', '', '', '', ''],
      ['Ngày giao dịch', 'Số tham chiếu', 'Ghi nợ', 'Ghi có', 'Nội dung'],
      ['19/11/2026 08:15:02', 'FT2632300001', '', '66.000', 'NGUYEN VAN A chuyen tien RSM 1A2B3C4D'],
      ['19/11/2026 09:00', 'FT2632300002', '200.000', '', 'Thanh toan dien'],
      ['19/11/2026', 'FT2632300003', '', '1,250,000', 'Khach tra no'],
      ['', '', '', '1.316.000', 'Tổng cộng'],
    ]
    const h = timTieuDe(table)
    expect(h?.hang).toBe(2)
    const r = docSaoKe(table, h!.hang, h!.cot)
    expect(r.dong).toEqual([
      {
        hang: 4,
        ngay: '2026-11-19',
        thoiDiem: '2026-11-19T01:15:02.000Z',
        soTien: 66_000,
        noiDung: 'NGUYEN VAN A chuyen tien RSM 1A2B3C4D',
        maThamChieu: 'FT2632300001',
      },
      {
        hang: 6,
        ngay: '2026-11-19',
        thoiDiem: null,
        soTien: 1_250_000,
        noiDung: 'Khach tra no',
        maThamChieu: 'FT2632300003',
      },
    ])
    expect(r.boQua).toBe(2) // tiền ra + dòng tổng
  })

  it('một cột "Số tiền" có dấu, hoặc kèm cột loại C/D; tên cột tiếng Anh', () => {
    const t1 = [
      ['Transaction Date', 'Description', 'Amount'],
      ['2026-11-19', 'RSM-9F8E7D6C', '+45,000'],
      ['2026-11-19', 'ATM', '-500,000'],
    ]
    const h1 = timTieuDe(t1)!
    expect(docSaoKe(t1, h1.hang, h1.cot).dong.map((d) => d.soTien)).toEqual([45_000])
    const t2 = [
      ['Ngày', 'Diễn giải', 'Số tiền', 'Loại'],
      ['19/11/2026', 'a', '30.000', 'C'],
      ['19/11/2026', 'b', '30.000', 'D'],
    ]
    const h2 = timTieuDe(t2)!
    expect(docSaoKe(t2, h2.hang, h2.cot).dong.map((d) => d.noiDung)).toEqual(['a'])
  })

  it('số tiền, ngày, mã RSM', () => {
    expect([
      docSoTien('1.234.567'),
      docSoTien('1,234,567'),
      docSoTien('1234567.00'),
      docSoTien('(50.000)'),
    ]).toEqual([1_234_567, 1_234_567, 1_234_567, -50_000])
    expect(docSoTien('abc')).toBeNull()
    expect(docNgay('1/2/2026')).toEqual({ ngay: '2026-02-01', thoiDiem: null })
    expect(docNgay('31/02/2026')).toBeNull()
    expect(docNgay('46345')).toEqual({ ngay: '2026-11-19', thoiDiem: null }) // số ngày Excel
    expect(docNgay('46345.5')).toEqual({ ngay: '2026-11-19', thoiDiem: '2026-11-19T05:00:00.000Z' }) // 12:00 giờ VN
    expect(maRsmTrongNoiDung('chuyen tien rsm 1a2b3c4d cam on')).toBe('1A2B3C4D')
    expect(maRsmTrongNoiDung('RSM1A2B3C4D')).toBe('1A2B3C4D')
    expect(maRsmTrongNoiDung('RSM 1A2B3C4D5')).toBeNull() // 9 ký tự — không phải mã RSMart
    expect(nhanCot(['Ngày', 'Mô tả', 'Có', 'Nợ'])).toMatchObject({ ngay: 0, noiDung: 1, ghiCo: 2, ghiNo: 3 })
  })
})

describe('Ghép sao kê với phiếu thu chuyển khoản', () => {
  const d = (hang: number, soTien: number, noiDung: string, ngay = '2026-11-19') => ({
    hang,
    ngay,
    thoiDiem: null,
    soTien,
    noiDung,
    maThamChieu: `FT${hang}`,
  })
  const p = (
    maPhieu: string,
    soTien: number,
    maRsm: string[] = [],
    ngay = '2026-11-19',
    daDoiSoat = false,
  ) => ({
    maPhieu,
    soTien,
    ngay,
    maChungTu: null,
    maRsm,
    daDoiSoat,
  })

  it('mã RSM + đúng tiền → khớp; lệch tiền; gợi ý khi đúng một phiếu cùng tiền ±1 ngày; tiền lạ; đã đối soát', () => {
    const lines = [
      d(1, 66_000, 'RSM 1A2B3C4D'),
      d(2, 50_000, 'RSM 2B3C4D5E'),
      d(3, 30_000, 'chuyen khoan coc', '2026-11-20'),
      d(4, 99_000, 'ai do chuyen nham'),
      d(5, 66_000, 'RSM 1A2B3C4D lai'),
    ]
    const r = ghepSaoKe(
      lines,
      [p('PT000001', 66_000, ['1A2B3C4D']), p('PT000002', 45_000, ['2B3C4D5E']), p('PT000003', 30_000)],
      new Set([khoaDongSaoKe(lines[4]!)]),
    )
    expect(r.dong.map((x) => [x.dong.hang, x.ketQua, x.maPhieu])).toEqual([
      [1, 'KHOP', 'PT000001'],
      [2, 'LECH_SO_TIEN', 'PT000002'],
      [3, 'GOI_Y', 'PT000003'],
      [4, 'KHONG_RO', null],
      [5, 'DA_DOI_SOAT', null],
    ])
    expect(r.phieuChuaKhop.map((x) => x.maPhieu)).toEqual(['PT000002'])
  })

  it('hai phiếu cùng số tiền → không đoán (KHONG_RO); mã RSM được ưu tiên trước gợi ý', () => {
    const r = ghepSaoKe(
      [d(1, 20_000, 'khong ma'), d(2, 20_000, 'RSM AAAAAAAA')],
      [p('PT1', 20_000), p('PT2', 20_000, ['AAAAAAAA'])],
      new Set(),
    )
    expect(r.dong.map((x) => x.ketQua)).toEqual(['GOI_Y', 'KHOP'])
    expect(r.dong[0]?.maPhieu).toBe('PT1')
    const r2 = ghepSaoKe([d(1, 20_000, 'khong ma')], [p('PT1', 20_000), p('PT3', 20_000)], new Set())
    expect(r2.dong[0]?.ketQua).toBe('KHONG_RO')
  })

  it('mã RSM + đúng tiền của phiếu đã đối soát TRƯỚC (VD SePay tự khớp) → đã đối soát, không gợi ý phiếu khác', () => {
    const r = ghepSaoKe(
      [d(1, 20_000, 'CK RSM AAAAAAAA'), d(2, 25_000, 'RSM AAAAAAAA')],
      [p('PT1', 20_000, ['AAAAAAAA'], '2026-11-19', true), p('PT2', 20_000), p('PT3', 25_000)],
      new Set(),
    )
    expect(r.dong.map((x) => [x.ketQua, x.maPhieu])).toEqual([
      ['DA_DOI_SOAT', 'PT1'],
      ['GOI_Y', 'PT3'], // cùng mã nhưng khác số tiền → không coi là cùng khoản
    ])
  })
})
