/**
 * Tồn đầu kỳ khi bắt đầu bán thật (chủ dự án chốt 18/11/2026): kiểm từng dòng, giá vốn mặc định có nguồn, ghi phiếu
 * TON_DAU_KY tạo lô THẬT + sổ kho + tồn + giá vốn bình quân; khóa khi đã có hóa đơn. Mọi document ghi được kiểm theo schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../api/client.ts'
import type { ItemResponse, TonDauKyDongKetQua, TonDauKyTrangThai } from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { collection } from './db.ts'

afterEach(() => resetDemoSession())

const row = (o: Partial<Record<string, unknown>>) => ({
  maHang: 'SP000007',
  maDonVi: null,
  soLuong: '2',
  hanSuDung: null,
  ngaySanXuat: null,
  giaVon: null,
  ...o,
})
const kiemTra = async (dong: unknown[]) =>
  (await apiSend<ItemResponse<TonDauKyDongKetQua[]>>('POST', '/ton-dau-ky/kiem-tra', { dong })).data

describe('Tồn đầu kỳ', () => {
  it('kiểm từng dòng: mã lạ, thiếu / quá HSD, số lẻ với đơn vị rời, đơn vị quy đổi, mã vạch, giá vốn mặc định', async () => {
    const r = await kiemTra([
      row({ maHang: 'KHONG_CO' }),
      row({ maHang: 'SP000001', soLuong: '5' }), // theo dõi HSD, thiếu HSD
      row({ maHang: 'SP000001', soLuong: '5', hanSuDung: '01/01/2020' }), // đã hết hạn
      row({ maHang: 'SP000001', soLuong: '1.5', hanSuDung: '31/12/2027' }), // gói không cho số lẻ
      row({ maHang: 'SP000193', maDonVi: 'THUNG', soLuong: '2', hanSuDung: '2027-06-30' }), // thùng 24 lon
      row({ maHang: '2000000000077', soLuong: '3', giaVon: 240000 }), // mã vạch + giá nhập tay
      row({ maHang: 'SP000007', soLuong: '1', hanSuDung: '31/12/2027' }), // không theo dõi HSD
    ])
    expect(r[0]?.loi.maHang).toContain('Không có hàng')
    expect(r[1]?.loi.hanSuDung).toContain('nhập HSD')
    expect(r[2]?.loi.hanSuDung).toContain('hết hạn')
    expect(r[3]?.loi.soLuong).toContain('không cho số lẻ')
    expect(r[4]).toMatchObject({
      maSKU: 'SP000193',
      heSoQuyDoi: '24',
      soLuongQuyDoi: '48',
      hanSuDung: '2027-06-30',
      loi: {},
    })
    expect(r[4]?.giaVon).toBe(r[4]?.thanhTien ? r[4].thanhTien / 2 : -1)
    expect(['GIA_NHAP_NCC_CHINH', 'GIA_VON_THAM_KHAO']).toContain(r[4]?.nguonGiaVon)
    expect(r[5]).toMatchObject({
      maSKU: 'SP000007',
      giaVon: 240000,
      nguonGiaVon: 'NHAP_TAY',
      thanhTien: 720000,
      loi: {},
    })
    expect(r[6]?.loi.hanSuDung).toContain('không theo dõi HSD')
  })

  it('ghi: một phiếu TON_DAU_KY, lô THẬT có HSD, sổ kho, tồn tăng, giá vốn; không công nợ / sổ quỹ', async () => {
    const before = (await collection('Ton_kho')).find((t) => t.maSKU === 'SP000007')
    const st0 = (await apiGet<ItemResponse<TonDauKyTrangThai>>('/ton-dau-ky')).data
    expect(st0.duocNhap).toBe(true)
    const out = (
      await apiSend<ItemResponse<{ maPhieuNhap: string; soLo: number }>>('POST', '/ton-dau-ky', {
        dong: [
          row({ maHang: 'SP000007', soLuong: '3', giaVon: 240000 }),
          row({ maHang: 'SP000001', soLuong: '10', hanSuDung: '31/12/2027', ngaySanXuat: '01/11/2026' }),
          row({ maHang: 'SP000001', soLuong: '4', hanSuDung: '30/06/2027' }),
        ],
        ghiChu: 'Kệ bánh kẹo',
      })
    ).data
    expect(out.soLo).toBe(3)
    const pn = (await collection('Phieu_nhap')).find((p) => p.maPhieuNhap === out.maPhieuNhap)
    expect(pn).toMatchObject({
      loaiPhieu: 'TON_DAU_KY',
      trangThai: 'HOAN_THANH',
      conNo: 0,
      daTra: 0,
      ghiNhanCongNo: false,
      ghiChu: 'Kệ bánh kẹo',
    })
    const lots = (await collection('Lo_hang')).filter((l) => l.maChungTuNhap === out.maPhieuNhap)
    expect(lots.map((l) => [l.maSKU, l.soLuongTon, l.hanSuDung, l.loaiDuLieu])).toEqual([
      ['SP000007', '3', null, 'THAT'],
      ['SP000001', '10', '2027-12-31', 'THAT'],
      ['SP000001', '4', '2027-06-30', 'THAT'],
    ])
    const ledger = (await collection('The_kho')).filter((k) => k.maChungTu === out.maPhieuNhap)
    expect(ledger.every((k) => k.loaiGiaoDich === 'TON_DAU_KY')).toBe(true)
    const after = (await collection('Ton_kho')).find((t) => t.maSKU === 'SP000007')
    expect(Number(after?.soLuongTon)).toBe(Number(before?.soLuongTon) + 3)
    expect((await collection('So_quy')).some((q) => q.maChungTuLienQuan === out.maPhieuNhap)).toBe(false)
    const st1 = (await apiGet<ItemResponse<TonDauKyTrangThai>>('/ton-dau-ky')).data
    expect(st1.phieu[0]?.maPhieuNhap).toBe(out.maPhieuNhap)
  })

  it('còn dòng lỗi → không ghi gì; đã có hóa đơn → khóa', async () => {
    const n = (await collection('Lo_hang')).length
    await expect(apiSend('POST', '/ton-dau-ky', { dong: [row({ maHang: 'X' })] })).rejects.toMatchObject({
      code: 'DU_LIEU_KHONG_HOP_LE',
    })
    expect((await collection('Lo_hang')).length).toBe(n)
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await apiSend('POST', '/hoa-don', {
      idempotencyKey: 'ton-dau-ky-test-0001',
      maKhachHang: null,
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000, maGiaoDich: null }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
    })
    expect((await apiGet<ItemResponse<TonDauKyTrangThai>>('/ton-dau-ky')).data.duocNhap).toBe(false)
    await expect(apiSend('POST', '/ton-dau-ky', { dong: [row({ soLuong: '1' })] })).rejects.toMatchObject({
      code: 'DA_CO_HOA_DON',
    })
  })
})
