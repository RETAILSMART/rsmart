import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, CapNhatGiaKetQua, ItemResponse, SanPhamChiTiet } from '../../api/types.ts'
import { loadCatalog, toDetail } from '../catalog.ts'
import { SAN_PHAM_COLLECTIONS, createSanPham, updatePrices, updateSanPham } from '../services/sanPham.ts'
import { parseCapNhatGia, parseSanPhamInput, parseSanPhamUpdate } from './bodies.ts'
import { apiPath, badRequest, readJsonBody, runWrite, serverToday, simulateLatency } from './http.ts'

async function detailResponse(maSKU: string, withCost: boolean, status = 200) {
  const ctx = await loadCatalog(serverToday())
  const sp = ctx.sanPham.find((s) => s.maSKU === maSKU)
  if (!sp) throw new Error(`Vừa ghi ${maSKU} nhưng không đọc lại được`)
  return HttpResponse.json<ItemResponse<SanPhamChiTiet>>({ data: toDetail(ctx, sp, withCost) }, { status })
}

export const sanPhamWriteHandlers = [
  /** Thêm hàng hóa. Mã hàng (SP + 6 số) và mã vạch nội bộ do hệ thống cấp. */
  http.post<PathParams, DefaultBodyType, ItemResponse<SanPhamChiTiet> | ApiErrorBody>(
    apiPath('/san-pham'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseSanPhamInput(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'HANG_HOA_SUA', SAN_PHAM_COLLECTIONS, (tx, ctx) =>
        createSanPham(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return detailResponse(out.result.maSKU, out.session.can('GIA_VON_XEM'), 201)
    },
  ),

  /** Sửa hàng hóa (toàn bộ field cho phép sửa). Đổi giá cần thêm quyền GIA_BAN_SUA. */
  http.put<{ maSKU: string }, DefaultBodyType, ItemResponse<SanPhamChiTiet> | ApiErrorBody>(
    apiPath('/san-pham/:maSKU'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseSanPhamUpdate(body)
      if ('error' in input) return badRequest(input.error)
      const { phienBan, ...fields } = input
      const out = await runWrite(request, 'HANG_HOA_SUA', SAN_PHAM_COLLECTIONS, (tx, ctx) =>
        updateSanPham(tx, ctx, params.maSKU, fields, phienBan),
      )
      if (out instanceof Response) return out
      return detailResponse(out.result.maSKU, out.session.can('GIA_VON_XEM'))
    },
  ),

  /** Bảng giá chung: đổi giá hàng loạt (Thiết lập giá). Tất cả hợp lệ mới lưu. */
  http.patch<PathParams, DefaultBodyType, ItemResponse<CapNhatGiaKetQua> | ApiErrorBody>(
    apiPath('/bang-gia'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseCapNhatGia(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'GIA_BAN_SUA', SAN_PHAM_COLLECTIONS, (tx, ctx) =>
        updatePrices(tx, ctx, input.thayDoi, input.ghiChu),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CapNhatGiaKetQua>>({ data: { soThayDoi: out.result } })
    },
  ),
]
