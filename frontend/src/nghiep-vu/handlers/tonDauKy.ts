/** Tồn đầu kỳ khi bắt đầu bán thật — GET trạng thái, POST kiểm tra (không ghi), POST ghi (một phiếu TON_DAU_KY). */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, ItemResponse, TonDauKyDongKetQua, TonDauKyTrangThai } from '../../api/types.ts'
import { collection } from '../db.ts'
import { MUA_HANG_TX } from '../services/muaHang.ts'
import { type TonDauKyDongInput, ghiTonDauKy, kiemTraTonDauKy } from '../services/tonDauKy.ts'
import { apiPath, authorize, badRequest, readJsonBody, runWrite, simulateLatency } from './http.ts'

const isStrOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'

function parseRows(body: Record<string, unknown> | null): TonDauKyDongInput[] | { error: string } {
  const dong = body?.dong
  if (!Array.isArray(dong)) return { error: 'Body cần dong[]' }
  const out: TonDauKyDongInput[] = []
  for (const [i, d] of dong.entries()) {
    if (!d || typeof d !== 'object') return { error: `dong.${i} phải là object` }
    const r = d as Record<string, unknown>
    if (typeof r.maHang !== 'string' || typeof r.soLuong !== 'string')
      return { error: `dong.${i}: cần maHang, soLuong (chuỗi)` }
    if (!isStrOrNull(r.maDonVi) || !isStrOrNull(r.hanSuDung) || !isStrOrNull(r.ngaySanXuat))
      return { error: `dong.${i}: maDonVi / hanSuDung / ngaySanXuat là chuỗi hoặc null` }
    if (!(r.giaVon === null || r.giaVon === undefined || typeof r.giaVon === 'number'))
      return { error: `dong.${i}: giaVon là số hoặc null` }
    out.push({
      maHang: r.maHang,
      maDonVi: (r.maDonVi as string | null | undefined) ?? null,
      soLuong: r.soLuong,
      hanSuDung: (r.hanSuDung as string | null | undefined) ?? null,
      ngaySanXuat: (r.ngaySanXuat as string | null | undefined) ?? null,
      giaVon: (r.giaVon as number | null | undefined) ?? null,
    })
  }
  return out
}

export const tonDauKyHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<TonDauKyTrangThai> | ApiErrorBody>(
    apiPath('/ton-dau-ky'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHAP_HANG' })
      if (session instanceof Response) return session
      const [boDem, lo, pn, sp, tk] = await Promise.all([
        collection('Bo_dem'),
        collection('Lo_hang'),
        collection('Phieu_nhap'),
        collection('San_pham'),
        collection('Ton_kho'),
      ])
      return HttpResponse.json<ItemResponse<TonDauKyTrangThai>>({
        data: {
          duocNhap: (boDem.find((b) => b._id === 'HD')?.giaTri ?? 0) === 0,
          soLoMoPhong: lo.filter((l) => l.loaiDuLieu === 'MO_PHONG').length,
          soMatHangCoTon: tk.filter((t) => Number(t.soLuongTon) > 0).length,
          soMatHangDangBan: sp.filter((s) => s.dangKinhDoanh && s.loaiHang === 'HANG_HOA').length,
          phieu: pn
            .filter((p) => p.loaiPhieu === 'TON_DAU_KY' && p.trangThai === 'HOAN_THANH')
            .sort((a, b) => (b.thoiDiemTao ?? '').localeCompare(a.thoiDiemTao ?? ''))
            .map((p) => ({
              maPhieuNhap: p.maPhieuNhap,
              thoiDiemNhap: p.thoiDiemNhap,
              soDong: p.chiTiet.length,
              tongCong: p.tongCong,
              nguoiTao: p.nguoiTao,
            })),
        },
      })
    },
  ),
  /** Dữ liệu file mẫu: mọi mặt hàng đang kinh doanh có quản lý tồn (mã, tên, đơn vị, theo dõi HSD, giá vốn mặc định, giá bán). */
  http.get<
    PathParams,
    DefaultBodyType,
    | ItemResponse<
        Array<{
          maSKU: string
          tenSanPham: string
          maDonVi: string
          theoDoiHanSuDung: boolean
          giaVonMacDinh: number | null
          giaBan: number
        }>
      >
    | ApiErrorBody
  >(apiPath('/ton-dau-ky/mau'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'NHAP_HANG' })
    if (session instanceof Response) return session
    const [sp, ncsp] = await Promise.all([collection('San_pham'), collection('NCC_San_pham')])
    const main = new Map(
      ncsp.filter((r) => r.laNhaCungCapChinh && r.giaNhapGanNhat).map((r) => [r.maSKU, r.giaNhapGanNhat]),
    )
    return HttpResponse.json({
      data: sp
        .filter((s) => s.dangKinhDoanh && s.loaiHang === 'HANG_HOA')
        .sort((a, b) => a.maSKU.localeCompare(b.maSKU))
        .map((s) => ({
          maSKU: s.maSKU,
          tenSanPham: s.tenSanPham,
          maDonVi: s.maDonVi,
          theoDoiHanSuDung: s.theoDoiHanSuDung,
          giaVonMacDinh: main.get(s.maSKU) ?? s.giaVonThamKhao ?? null,
          giaBan: s.giaBan,
        })),
    })
  }),
  http.post<PathParams, DefaultBodyType, ItemResponse<TonDauKyDongKetQua[]> | ApiErrorBody>(
    apiPath('/ton-dau-ky/kiem-tra'),
    async ({ request }) => {
      await simulateLatency()
      const rows = parseRows(await readJsonBody(request))
      if ('error' in rows) return badRequest(rows.error)
      // giao dịch chỉ đọc (không ghi gì) — cùng quy tắc với lúc ghi
      const out = await runWrite(request, 'NHAP_HANG', MUA_HANG_TX, (tx, ctx) =>
        kiemTraTonDauKy(tx, ctx, rows),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<TonDauKyDongKetQua[]>>({ data: out.result })
    },
  ),
  http.post<
    PathParams,
    DefaultBodyType,
    ItemResponse<{ maPhieuNhap: string; soLo: number; tongCong: number }> | ApiErrorBody
  >(apiPath('/ton-dau-ky'), async ({ request }) => {
    await simulateLatency()
    const body = await readJsonBody(request)
    const rows = parseRows(body)
    if ('error' in rows) return badRequest(rows.error)
    const ghiChu = typeof body?.ghiChu === 'string' ? body.ghiChu : null
    const out = await runWrite(request, 'NHAP_HANG', MUA_HANG_TX, (tx, ctx) =>
      ghiTonDauKy(tx, ctx, rows, ghiChu),
    )
    if (out instanceof Response) return out
    return HttpResponse.json(
      {
        data: {
          maPhieuNhap: out.result.maPhieuNhap,
          soLo: out.result.chiTiet.length,
          tongCong: out.result.tongCong,
        },
      },
      { status: 201 },
    )
  }),
]
