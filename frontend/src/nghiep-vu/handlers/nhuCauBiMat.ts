/** Khách hỏi mà hết hàng — POST ghi từ POS (quyền bán hàng), GET báo cáo theo khoảng ngày (quyền xem báo cáo). */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, BaoCaoKhachHoi, ItemResponse, NhuCauBiMat } from '../../api/types.ts'
import { addDays, diffDays, isValidLocalDate } from '../../domain/date.ts'
import { availableQuantity } from '../../domain/fefo.ts'
import { loadCatalog } from '../catalog.ts'
import { collection, find } from '../db.ts'
import {
  type NhuCauBiMatInput,
  baoCaoKhachHoi,
  ghiNhuCauBiMat,
  phamViNhuCauBiMat,
} from '../services/nhuCauBiMat.ts'
import {
  apiPath,
  authorize,
  badRequest,
  readJsonBody,
  runWrite,
  serverToday,
  simulateLatency,
} from './http.ts'

const isStrOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'

function parseBody(b: Record<string, unknown> | null): NhuCauBiMatInput | { error: string } {
  if (!b) return { error: 'Body cần là JSON' }
  if (!isStrOrNull(b.maSKU) || !isStrOrNull(b.moTaHangHoa) || !isStrOrNull(b.soLuongUocTinh))
    return { error: 'maSKU / moTaHangHoa / soLuongUocTinh là chuỗi hoặc null' }
  const maSKU = (b.maSKU as string | null | undefined) || null
  if (maSKU !== null && !/^SP\d{6}$/.test(maSKU)) return { error: `Mã hàng không hợp lệ: ${maSKU}` }
  const soLuong = (b.soLuongUocTinh as string | null | undefined) ?? null
  return {
    maSKU,
    moTaHangHoa: (b.moTaHangHoa as string | null | undefined) ?? null,
    soLuongUocTinh: soLuong === null || soLuong.trim() === '' ? null : soLuong,
  }
}

export const nhuCauBiMatHandlers = [
  http.post<PathParams, DefaultBodyType, ItemResponse<NhuCauBiMat> | ApiErrorBody>(
    apiPath('/nhu-cau-bi-mat'),
    async ({ request }) => {
      await simulateLatency()
      const input = parseBody(await readJsonBody(request))
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'BAN_HANG', phamViNhuCauBiMat(input, serverToday()), (tx, ctx) =>
        ghiNhuCauBiMat(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json({ data: out.result }, { status: out.result.trung ? 200 : 201 })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<BaoCaoKhachHoi> | ApiErrorBody>(
    apiPath('/bao-cao/khach-hoi-het-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const today = serverToday()
      const tu = search.get('tuNgay') || addDays(today, -6)
      const den = search.get('denNgay') || today
      for (const d of [tu, den]) if (!isValidLocalDate(d)) return badRequest(`Ngày không hợp lệ: ${d}`)
      if (den < tu) return badRequest('denNgay trước tuNgay')
      if (diffDays(den, tu) > 400) return badRequest('Khoảng ngày tối đa 400 ngày')
      const [records, ctx, users] = await Promise.all([
        find('Nhu_cau_bi_mat', { ngayNghiepVu: { gte: tu, lte: den } }),
        loadCatalog(today),
        collection('Nguoi_dung'),
      ])
      const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
      return HttpResponse.json<ItemResponse<BaoCaoKhachHoi>>({
        data: baoCaoKhachHoi(
          {
            records,
            sanPham: new Map(ctx.sanPham.map((s) => [s.maSKU, s])),
            tenDonVi: (ma) => ctx.donViBy.get(ma)?.tenDonVi,
            nguoiDung: new Map(users.map((u) => [u.maNguoiDung, u])),
            soLuongCoTheBan: (maSKU) =>
              availableQuantity(
                ctx.lotsBy.get(maSKU) ?? [],
                ctx.tonBy.get(maSKU)?.soLuongDaGiuCho ?? '0',
                today,
                rules,
              ),
          },
          tu,
          den,
        ),
      })
    },
  ),
]
