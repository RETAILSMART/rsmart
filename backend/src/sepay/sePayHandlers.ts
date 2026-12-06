/**
 * SePay — API của máy chủ (chỉ có ở backend), viết theo kiểu handler của tầng nghiệp vụ để đi qua cùng bộ định tuyến,
 * kiểm nguồn yêu cầu ghi, giới hạn tần suất và bộ sinh hợp đồng API:
 *
 * - GET  /sepay/trang-thai            đã đăng nhập — bật chưa, tài khoản theo dõi, lần đồng bộ cuối (KHÔNG có khóa).
 * - GET  /sepay/tien-ve?ma=&soTien=   quyền BAN_HANG — POS hỏi tiền mã "RSM xxxxxxxx" đã về chưa.
 * - POST /sepay/dong-bo               quyền SO_QUY_GHI — đồng bộ ngay + tự đối soát.
 * - GET  /sepay/giao-dich?tuNgay=&denNgay=  quyền SO_QUY_GHI — dòng tiền vào cho màn Đối soát (luồng xem trước có sẵn).
 * - POST /sepay/webhook               KHÔNG cần phiên; SePay gửi kèm "Authorization: Apikey <SEPAY_WEBHOOK_KEY>".
 */
import type {
  ApiErrorBody,
  DongBoSePayKetQua,
  DongSaoKeBody,
  ItemResponse,
  TienVeSePay,
  TrangThaiSePay,
} from '../../../frontend/src/api/types.ts'
import { isValidLocalDate } from '../../../frontend/src/domain/date.ts'
import {
  apiPath,
  authorize,
  badRequest,
  errorResponse,
  readJsonBody,
  serverToday,
} from '../../../frontend/src/nghiep-vu/handlers/http.ts'
import {
  type DefaultBodyType,
  HttpResponse,
  type PathParams,
  http,
} from '../../../frontend/src/nghiep-vu/handlers/runtime.ts'
import { LoiSePay } from './client.ts'
import { type SePay, khoangLayHopLe } from './sePay.ts'

const chuaBat = () =>
  errorResponse(
    409,
    'SEPAY_CHUA_BAT',
    'Máy chủ chưa bật SePay (npm run sepay:khoa / ./deploy/rsmart.sh sepay).',
  )

function loiSePay(e: unknown): Response {
  if (!(e instanceof LoiSePay)) throw e
  const res = errorResponse(e.code === 'KHOA_SAI' ? 502 : 503, `SEPAY_${e.code}`, e.message)
  if (e.retryAfterSec) res.headers.set('retry-after', String(e.retryAfterSec))
  return res
}

export function sePayHandlers(sePay: SePay) {
  return [
    http.get<PathParams, DefaultBodyType, ItemResponse<TrangThaiSePay> | ApiErrorBody>(
      apiPath('/sepay/trang-thai'),
      async ({ request }) => {
        const session = await authorize(request)
        if (session instanceof Response) return session
        return HttpResponse.json({ data: await sePay.trangThai() })
      },
    ),
    http.get<PathParams, DefaultBodyType, ItemResponse<TienVeSePay> | ApiErrorBody>(
      apiPath('/sepay/tien-ve'),
      async ({ request }) => {
        const session = await authorize(request, { quyen: 'BAN_HANG' })
        if (session instanceof Response) return session
        const q = new URL(request.url).searchParams
        const ma = (q.get('ma') ?? '').toUpperCase()
        const soTien = Number(q.get('soTien'))
        if (!/^[0-9A-F]{8}$/.test(ma)) return badRequest('ma gồm 8 ký tự 0-9 / A-F (mã RSM của hóa đơn)')
        if (!Number.isSafeInteger(soTien) || soTien < 1) return badRequest('soTien là số nguyên > 0')
        return HttpResponse.json({ data: await sePay.tienVe(ma, soTien) })
      },
    ),
    http.post<PathParams, DefaultBodyType, ItemResponse<DongBoSePayKetQua> | ApiErrorBody>(
      apiPath('/sepay/dong-bo'),
      async ({ request }) => {
        const session = await authorize(request, { quyen: 'SO_QUY_GHI' })
        if (session instanceof Response) return session
        if (!sePay.bat) return chuaBat()
        try {
          const { giaoDichMoi } = await sePay.dongBo({ batBuoc: true })
          return HttpResponse.json({ data: { giaoDichMoi, daDoiSoat: await sePay.doiSoat() } })
        } catch (e) {
          return loiSePay(e)
        }
      },
    ),
    http.get<PathParams, DefaultBodyType, ItemResponse<DongSaoKeBody[]> | ApiErrorBody>(
      apiPath('/sepay/giao-dich'),
      async ({ request }) => {
        const session = await authorize(request, { quyen: 'SO_QUY_GHI' })
        if (session instanceof Response) return session
        if (!sePay.bat) return chuaBat()
        const q = new URL(request.url).searchParams
        const tu = q.get('tuNgay') ?? ''
        const den = q.get('denNgay') ?? ''
        for (const d of [tu, den]) if (!isValidLocalDate(d)) return badRequest(`Ngày không hợp lệ: ${d}`)
        const loi = khoangLayHopLe(tu, den, serverToday())
        if (loi) return badRequest(loi)
        try {
          const data = await sePay.dongTrongKhoang(tu, den)
          return HttpResponse.json({ data })
        } catch (e) {
          return loiSePay(e)
        }
      },
    ),
    http.post<PathParams, DefaultBodyType, { success: boolean; message?: string }>(
      apiPath('/sepay/webhook'),
      async ({ request }) => {
        const body = await readJsonBody(request)
        const r = await sePay.nhanWebhook(request.headers.get('authorization'), body)
        return HttpResponse.json(r.body, { status: r.status })
      },
    ),
  ]
}
