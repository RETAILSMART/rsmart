/**
 * Mã vạch thật & giá bán từ file (Phase 7 — chủ dự án chốt 18/11/2026: thêm cột vào file Excel đếm tồn): đọc file theo tiêu
 * đề (cùng file mẫu tồn đầu kỳ), kiểm tra từng dòng không ghi, ghi tất cả hoặc không, mã thật → mã vạch phụ (POS tìm được),
 * giá qua quy tắc giá + lịch sử giá, đánh dấu giá đã xác minh, quyền. Mọi document ghi được kiểm theo database/schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  ItemResponse,
  ListResponse,
  MaVachGiaDong,
  MaVachGiaDongKetQua,
  MaVachGiaKetQua,
  SanPhamChiTiet,
  SanPhamListItem,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { gs1CheckDigit } from '../domain/barcode.ts'
import { maVachGiaFromTable } from '../domain/maVachGiaFile.ts'
import { TEMPLATE_HEADER } from '../domain/tonDauKyFile.ts'
import { collection } from './db.ts'
import { tachMaVach } from './services/sanPham.ts'

afterEach(() => resetDemoSession())

const ean = (body12: string) => body12 + gs1CheckDigit(body12)
const MA_A = ean('893456700001')
const MA_B = ean('893456700002')
const MA_C = ean('893456700003')
const d = (maHang: string, o: Partial<MaVachGiaDong> = {}): MaVachGiaDong => ({
  maHang,
  maDonVi: null,
  maVach: null,
  giaBan: null,
  ...o,
})
const kiemTra = (dong: MaVachGiaDong[]) =>
  apiSend<ItemResponse<MaVachGiaDongKetQua[]>>('POST', '/san-pham/ma-vach-gia/kiem-tra', { dong }).then(
    (r) => r.data,
  )
const ghi = (dong: MaVachGiaDong[]) =>
  apiSend<ItemResponse<MaVachGiaKetQua>>('POST', '/san-pham/ma-vach-gia', { dong }).then((r) => r.data)
const sp = (ma: string) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${ma}`).then((r) => r.data)
const loi = (p: Promise<unknown>) =>
  p.then(
    () => Promise.reject(new Error('phải lỗi')),
    (e: unknown) => e as ApiError,
  )

describe('Mã vạch & giá — đọc file', () => {
  it('cùng file mẫu tồn đầu kỳ: nhận cột theo tiêu đề, bỏ cột tham khảo, chỉ lấy dòng có mã vạch thật / giá bán', () => {
    const h = [...TEMPLATE_HEADER, 'Mã vạch (tham khảo)']
    const row = (o: Record<string, string>) => h.map((c) => o[c] ?? '')
    const r = maVachGiaFromTable([
      h,
      row({
        'Mã hàng': 'SP000001',
        'Đơn vị': 'GOI',
        'Mã vạch thật (quét)': MA_A,
        'Mã vạch (tham khảo)': '2000000000015',
      }),
      row({ 'Mã hàng': 'SP000002', 'Giá bán (VND)': '25.000', 'Giá bán hiện tại': '99000' }),
      row({ 'Mã hàng': 'SP000003', 'Giá bán hiện tại': '32000', 'Số lượng': '5' }), // không điền 2 cột mới → bỏ
      row({ 'Mã hàng': 'SP000004', 'Giá bán (VND)': '12,5k' }), // không hiểu → -1 để máy chủ báo lỗi (không thành null)
    ])
    expect(r.loi).toBeNull()
    expect(r.dong).toEqual([
      { maHang: 'SP000001', maDonVi: 'GOI', maVach: MA_A, giaBan: null },
      { maHang: 'SP000002', maDonVi: null, maVach: null, giaBan: 25_000 },
      { maHang: 'SP000004', maDonVi: null, maVach: null, giaBan: -1 },
    ])
    expect(r.hangExcel).toEqual([2, 3, 5])
    expect(maVachGiaFromTable([['Mã hàng', 'Số lượng']]).loi).toContain('Mã vạch thật')
    expect(tachMaVach(` ${MA_A};${MA_B} ,  ${MA_A}\n`)).toEqual([MA_A, MA_B])
  })
})

describe('Mã vạch & giá — API', () => {
  it('kiểm tra (không ghi): mã hợp lệ, mã sai số kiểm tra, trùng mặt hàng khác, trùng giữa 2 dòng, giá mâu thuẫn, dưới biên', async () => {
    const coca = await sp('SP000580')
    const r = await kiemTra([
      d('SP000001', { maVach: `${MA_A}; ${coca.maVach}` }), // 0: mã nội bộ của mặt hàng khác
      d('SP000002', { maVach: '8934567000019' }), // 1: sai số kiểm tra
      d('SP000003', { maVach: MA_B }), // 2
      d('SP000004', { maVach: MA_B }), // 3: trùng dòng 3 (mặt hàng khác)
      d('SP000005', { giaBan: 30_000 }), // 4
      d('SP000005', { giaBan: 31_000 }), // 5: khác giá dòng 5
      d('SP000006', { giaBan: 100 }), // 6: dưới biên lãi
      d('SP999999', { giaBan: 10_000 }), // 7
      d('SP000007', { giaBan: -1 }), // 8: giá không đọc được
      d('SP000580', { maDonVi: 'Thùng', giaBan: coca.donViQuyDoi[0]!.giaBan }), // 9: đơn vị theo tên, giá không đổi
    ])
    expect(r.map((x) => Object.keys(x.loi))).toEqual([
      ['maVach'],
      ['maVach'],
      [],
      ['maVach'],
      [],
      ['giaBan'],
      ['giaBan'],
      ['maHang'],
      ['giaBan'],
      [],
    ])
    expect(r[0]!.loi.maVach).toContain('SP000580')
    expect(r[0]!.maVachThem).toEqual([MA_A])
    expect(r[3]!.loi.maVach).toContain('dòng 3')
    expect(r[5]!.loi.maVach ?? r[5]!.loi.giaBan).toContain('dòng 5')
    expect(r[6]!.loi.giaBan).toContain('Biên lãi gộp')
    expect(r[9]).toMatchObject({ maDonVi: 'THUNG', giaCu: coca.donViQuyDoi[0]!.giaBan })
    expect((await sp('SP000003')).maVachPhu).toEqual([]) // kiểm tra không ghi
  })

  it('ghi tất cả hoặc không; mã thật → mã vạch phụ (POS tìm được); giá → lịch sử giá; giá đã xác minh; nhật ký', async () => {
    const e = await loi(ghi([d('SP000003', { maVach: MA_C }), d('SP999999', { giaBan: 1 })]))
    expect(e).toMatchObject({ status: 400, code: 'DU_LIEU_KHONG_HOP_LE' })
    expect((await sp('SP000003')).maVachPhu).toEqual([])

    const truoc = await sp('SP000001')
    const lsTruoc = (await collection('Lich_su_gia')).length
    const out = await ghi([
      d('SP000003', { maVach: MA_C }),
      d('SP000003', { maVach: MA_C }), // nhiều lô cùng mặt hàng — không thêm 2 lần
      d('SP000001', { giaBan: truoc.giaBan + 1_000 }),
      d('SP000002', { giaBan: (await sp('SP000002')).giaBan }), // giá không đổi → chỉ xác minh
    ])
    expect(out).toEqual({ soMatHang: 3, soMaVachThem: 1, soGiaDoi: 1, soGiaXacMinh: 2 })
    expect((await sp('SP000003')).maVachPhu).toEqual([MA_C])
    expect((await sp('SP000001')).giaBan).toBe(truoc.giaBan + 1_000)
    expect((await collection('Lich_su_gia')).length).toBe(lsTruoc + 1)
    const docs = await collection('San_pham')
    const by = (m: string) => docs.find((s) => s.maSKU === m)
    expect([
      by('SP000001')?.giaDaXacMinh,
      by('SP000002')?.giaDaXacMinh,
      by('SP000003')?.giaDaXacMinh,
    ]).toEqual([true, true, false])
    expect((await collection('Audit_log')).some((a) => a.hanhDong === 'NHAP_MA_VACH_GIA')).toBe(true)
    // POS: quét mã thật tìm ra mặt hàng
    const tim = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', { q: MA_C })
    expect(tim.data.map((s) => s.maSKU)).toEqual(['SP000003'])
    // Ghi lại cùng file: mã đã có → không thêm, không lỗi
    expect((await kiemTra([d('SP000003', { maVach: MA_C })]))[0]).toMatchObject({ maVachThem: [], loi: {} })
  })

  it('quyền: thủ kho không sửa hàng hóa; quản lý ghi được', async () => {
    setDemoVaiTro('THU_KHO')
    expect((await loi(kiemTra([d('SP000001', { maVach: MA_A })]))).status).toBe(403)
    setDemoVaiTro('QUAN_LY')
    expect((await ghi([d('SP000001', { maVach: MA_A })])).soMaVachThem).toBe(1)
  })
})

describe('Sửa giá tay cũng là giá đã xác minh (chủ dự án chốt 18/11/2026)', () => {
  const xacMinh = async (ma: string) =>
    (await collection('San_pham')).find((s) => s.maSKU === ma)?.giaDaXacMinh

  it('Thiết lập giá và form hàng hóa đổi giá → đã xác minh; sửa form không đổi giá → giữ nguyên', async () => {
    expect(await xacMinh('SP000001')).toBe(false)
    await apiSend('PATCH', '/bang-gia', { thayDoi: [{ maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 23_000 }] })
    expect(await xacMinh('SP000001')).toBe(true)

    const sua = async (ma: string, doiGia: boolean) => {
      const s = await sp(ma)
      return apiSend('PUT', `/san-pham/${ma}`, {
        ...s,
        donViQuyDoi: s.donViQuyDoi.map(({ maDonVi, heSoQuyDoi, giaBan, maVach }) => ({
          maDonVi,
          heSoQuyDoi,
          giaBan,
          maVach,
        })),
        giaVonThamKhao: s.giaVonThamKhao!,
        mucTonToiThieu: null,
        mucTonToiDa: null,
        moTa: 'sửa mô tả',
        giaBan: doiGia ? s.giaBan + 500 : s.giaBan,
        phienBan: s.ngayCapNhat,
      })
    }
    await sua('SP000002', false)
    expect(await xacMinh('SP000002')).toBe(false)
    await sua('SP000003', true)
    expect(await xacMinh('SP000003')).toBe(true)
    const doc = (await collection('San_pham')).find((s) => s.maSKU === 'SP000003')
    expect(doc?.nguonGia).toBe('Sửa tay — form hàng hóa')
  })
})
