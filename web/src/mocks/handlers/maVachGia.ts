/** Mã vạch thật & giá bán từ file (Phase 7) — POST kiểm tra (không ghi), POST ghi (tất cả hoặc không). */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  ItemResponse,
  MaVachGiaDong,
  MaVachGiaDongKetQua,
  MaVachGiaKetQua,
} from '../../api/types.ts'
import { SAN_PHAM_COLLECTIONS, ghiMaVachGia, kiemTraMaVachGia } from '../services/sanPham.ts'
import { apiPath, badRequest, readJsonBody, runWrite, simulateLatency } from './http.ts'

const isStrOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'

function parseRows(body: Record<string, unknown> | null): MaVachGiaDong[] | { error: string } {
  const dong = body?.dong
  if (!Array.isArray(dong)) return { error: 'Body cần dong[]' }
  const out: MaVachGiaDong[] = []
  for (const [i, d] of dong.entries()) {
    if (!d || typeof d !== 'object') return { error: `dong.${i} phải là object` }
    const r = d as Record<string, unknown>
    if (typeof r.maHang !== 'string') return { error: `dong.${i}: cần maHang (chuỗi)` }
    if (!isStrOrNull(r.maDonVi) || !isStrOrNull(r.maVach))
      return { error: `dong.${i}: maDonVi / maVach là chuỗi hoặc null` }
    if (!(r.giaBan === null || r.giaBan === undefined || typeof r.giaBan === 'number'))
      return { error: `dong.${i}: giaBan là số hoặc null` }
    out.push({
      maHang: r.maHang,
      maDonVi: (r.maDonVi as string | null | undefined) ?? null,
      maVach: (r.maVach as string | null | undefined) ?? null,
      giaBan: (r.giaBan as number | null | undefined) ?? null,
    })
  }
  return out
}

export const maVachGiaHandlers = [
  http.post<PathParams, DefaultBodyType, ItemResponse<MaVachGiaDongKetQua[]> | ApiErrorBody>(
    apiPath('/san-pham/ma-vach-gia/kiem-tra'),
    async ({ request }) => {
      await simulateLatency()
      const rows = parseRows(await readJsonBody(request))
      if ('error' in rows) return badRequest(rows.error)
      // giao dịch chỉ đọc (không ghi gì) — cùng quy tắc với lúc ghi
      const out = await runWrite(request, 'HANG_HOA_SUA', SAN_PHAM_COLLECTIONS, (tx, ctx) =>
        kiemTraMaVachGia(tx, ctx, rows),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<MaVachGiaDongKetQua[]>>({ data: out.result })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<MaVachGiaKetQua> | ApiErrorBody>(
    apiPath('/san-pham/ma-vach-gia'),
    async ({ request }) => {
      await simulateLatency()
      const rows = parseRows(await readJsonBody(request))
      if ('error' in rows) return badRequest(rows.error)
      const out = await runWrite(request, 'HANG_HOA_SUA', SAN_PHAM_COLLECTIONS, (tx, ctx) =>
        ghiMaVachGia(tx, ctx, rows),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<MaVachGiaKetQua>>({ data: out.result })
    },
  ),
]
