/**
 * Trợ lý RSMart · C3 — API của Claude dự phòng, viết theo cùng kiểu handler với tầng nghiệp vụ (đi qua cùng bộ định
 * tuyến, kiểm nguồn yêu cầu ghi, giới hạn tần suất, xác thực và bộ sinh hợp đồng API). Chỉ có ở backend.
 *
 * - GET /tro-ly/trang-thai: đã đăng nhập → Claude có bật không, còn bao nhiêu lượt hôm nay.
 * - POST /tro-ly/hoi: đã đăng nhập → hỏi Claude; Claude chỉ dùng công cụ ĐỌC theo quyền người hỏi (claude.ts, congCu.ts).
 *   Không cần quyền riêng: mỗi công cụ tự kiểm quyền ở API của nó.
 */
import type { ApiErrorBody, ItemResponse } from '../../../frontend/src/api/types.ts'
import {
  apiPath,
  authorize,
  errorResponse,
  readJsonBody,
} from '../../../frontend/src/nghiep-vu/handlers/http.ts'
import {
  type DefaultBodyType,
  HttpResponse,
  type PathParams,
  http,
} from '../../../frontend/src/nghiep-vu/handlers/runtime.ts'
import type { TraLoiClaude, TrangThaiClaude } from '../../../frontend/src/tro-ly/claude.ts'
import { type CauHoiClaude, LoiTroLy, type TroLyClaude } from './claude.ts'
import type { GoiApi } from './congCu.ts'

const DUONG_DAN = /^\/[\w\-/]{0,100}$/

export function troLyHandlers(troLy: TroLyClaude, goiNoiBo: (request: Request) => GoiApi) {
  return [
    http.get<PathParams, DefaultBodyType, ItemResponse<{ claude: TrangThaiClaude }> | ApiErrorBody>(
      apiPath('/tro-ly/trang-thai'),
      async ({ request }) => {
        const session = await authorize(request)
        if (session instanceof Response) return session
        return HttpResponse.json({
          data: {
            claude: {
              bat: troLy.bat,
              model: troLy.bat ? troLy.model : null,
              gioiHanNgay: troLy.gioiHanNgay(),
              conLaiHomNay: troLy.bat ? troLy.conLai() : 0,
            },
          },
        })
      },
    ),
    http.post<PathParams, DefaultBodyType, ItemResponse<TraLoiClaude> | ApiErrorBody>(
      apiPath('/tro-ly/hoi'),
      async ({ request }) => {
        const session = await authorize(request)
        if (session instanceof Response) return session
        const body = await readJsonBody(request)
        const cauHoi = typeof body?.cauHoi === 'string' ? body.cauHoi.trim() : ''
        if (!cauHoi || cauHoi.length > 500)
          return errorResponse(400, 'THAM_SO_KHONG_HOP_LE', 'Câu hỏi phải có 1–500 ký tự.')
        const lichSu: CauHoiClaude['lichSu'] = (Array.isArray(body?.lichSu) ? body.lichSu : [])
          .slice(-8)
          .flatMap((t: unknown) => {
            const x = t as { vai?: unknown; noiDung?: unknown } | null
            return x && (x.vai === 'nguoi' || x.vai === 'tro-ly') && typeof x.noiDung === 'string'
              ? [{ vai: x.vai, noiDung: x.noiDung.slice(0, 800) }]
              : []
          })
        const duongDan =
          typeof body?.duongDan === 'string' && DUONG_DAN.test(body.duongDan) ? body.duongDan : '/'
        try {
          const data = await troLy.hoi(
            {
              maNguoiDung: session.nguoiDung.maNguoiDung,
              tenVaiTro: session.vaiTro.tenVaiTro,
              quyen: session.vaiTro.quyen,
            },
            { cauHoi, lichSu, duongDan },
            goiNoiBo(request),
          )
          return HttpResponse.json({ data })
        } catch (e) {
          if (!(e instanceof LoiTroLy)) throw e
          const res = errorResponse(e.status, e.code, e.message)
          if (e.retryAfterSec) res.headers.set('retry-after', String(e.retryAfterSec))
          return res
        }
      },
    ),
  ]
}
