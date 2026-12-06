/** Đối soát chuyển khoản từ sao kê (DMC-28): xem trước, ghi quyết định, tình trạng theo ngày, nhắc việc. */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  DoiSoatGhiBody,
  DoiSoatGhiKetQua,
  DoiSoatKiemTra,
  DoiSoatNhacViec,
  DoiSoatTinhTrang,
  DongSaoKeBody,
  ItemResponse,
  QuyetDinhDoiSoat,
} from '../../api/types.ts'
import { type LocalDate, addDays, diffDays, isValidLocalDate } from '../../domain/date.ts'
import { khoaDongSaoKe } from '../../domain/saoKe.ts'
import { find } from '../db.ts'
import {
  type DuLieuDoiSoat,
  NGAY_NHAC,
  ghiDoiSoat,
  khoangNgay,
  kiemTraSaoKe,
  nhacViecDoiSoat,
  phamViDoiSoat,
  tinhTrangDoiSoat,
} from '../services/doiSoatChuyenKhoan.ts'
import {
  apiPath,
  authorize,
  badRequest,
  businessErrorResponse,
  readJsonBody,
  runWrite,
  serverToday,
  simulateLatency,
} from './http.ts'

const QUYET_DINH: readonly QuyetDinhDoiSoat[] = ['KHOP', 'KHOP_TAY', 'KHONG_KHOP', 'BO_QUA']
const strOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'

function parseDong(
  raw: unknown,
  ghi: boolean,
): Array<DongSaoKeBody & Record<string, unknown>> | { error: string } {
  if (!Array.isArray(raw)) return { error: 'dong phải là mảng' }
  const out: Array<DongSaoKeBody & Record<string, unknown>> = []
  for (const [i, x] of raw.entries()) {
    const o = x as Record<string, unknown> | null
    if (
      !o ||
      typeof o.hang !== 'number' ||
      typeof o.ngay !== 'string' ||
      !strOrNull(o.thoiDiem) ||
      typeof o.soTien !== 'number' ||
      typeof o.noiDung !== 'string' ||
      !strOrNull(o.maThamChieu)
    )
      return { error: `Trường "dong.${i}" sai kiểu dữ liệu` }
    if (
      ghi &&
      (!QUYET_DINH.includes(o.quyetDinh as QuyetDinhDoiSoat) || !strOrNull(o.maPhieu) || !strOrNull(o.ghiChu))
    )
      return { error: `Trường "dong.${i}.quyetDinh / maPhieu / ghiChu" sai kiểu dữ liệu` }
    out.push({
      hang: o.hang,
      ngay: o.ngay,
      thoiDiem: (o.thoiDiem as string | null | undefined) ?? null,
      soTien: o.soTien,
      noiDung: o.noiDung,
      maThamChieu: (o.maThamChieu as string | null | undefined) ?? null,
      ...(ghi
        ? {
            quyetDinh: o.quyetDinh,
            maPhieu: (o.maPhieu as string | null | undefined) ?? null,
            ghiChu: (o.ghiChu as string | null | undefined) ?? null,
          }
        : {}),
    })
  }
  return out
}

async function napDuLieu(
  tu: LocalDate,
  den: LocalDate,
  khoa: readonly string[] = [],
): Promise<DuLieuDoiSoat> {
  const [soQuy, hoaDon, doiSoat] = await Promise.all([
    find('So_quy', { ngayNghiepVu: { gte: tu, lte: den }, phuongThuc: 'CHUYEN_KHOAN', loaiPhieu: 'THU' }),
    find('Hoa_don', { ngayNghiepVu: { gte: tu, lte: den } }),
    find('Doi_soat_chuyen_khoan', [
      { ngayGiaoDich: { gte: addDays(tu, -7), lte: addDays(den, 7) } },
      ...(khoa.length ? [{ khoaGiaoDich: [...khoa] }] : []),
    ]),
  ])
  return { soQuy, hoaDon, doiSoat }
}

export const doiSoatChuyenKhoanHandlers = [
  http.post<PathParams, DefaultBodyType, ItemResponse<DoiSoatKiemTra> | ApiErrorBody>(
    apiPath('/doi-soat-chuyen-khoan/kiem-tra'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'SO_QUY_GHI' })
      if (session instanceof Response) return session
      const body = await readJsonBody(request)
      const dong = parseDong(body?.dong, false)
      if ('error' in dong) return badRequest(dong.error)
      if (!dong.length) return badRequest('File không có dòng tiền vào nào')
      if (dong.some((d) => !isValidLocalDate(d.ngay))) return badRequest('Ngày giao dịch không hợp lệ')
      const { tu, den } = khoangNgay(dong)
      const data = await napDuLieu(tu, den, dong.map(khoaDongSaoKe))
      try {
        return HttpResponse.json<ItemResponse<DoiSoatKiemTra>>({ data: kiemTraSaoKe(data, dong) })
      } catch (e) {
        return businessErrorResponse(e)
      }
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<DoiSoatGhiKetQua> | ApiErrorBody>(
    apiPath('/doi-soat-chuyen-khoan'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      const dong = parseDong(body?.dong, true)
      if ('error' in dong) return badRequest(dong.error)
      if (!strOrNull(body?.tenFile)) return badRequest('tenFile là chuỗi hoặc null')
      if (!dong.length) return badRequest('Không có dòng nào')
      if (dong.some((d) => !isValidLocalDate(d.ngay))) return badRequest('Ngày giao dịch không hợp lệ')
      const input = {
        tenFile: (body?.tenFile as string | null | undefined) ?? null,
        nguon: body?.nguon === 'SEPAY' ? 'SEPAY' : 'SAO_KE',
        dong,
      } as unknown as DoiSoatGhiBody
      const { tu, den } = khoangNgay(dong)
      const out = await runWrite(
        request,
        'SO_QUY_GHI',
        phamViDoiSoat(tu, den, dong.map(khoaDongSaoKe)),
        (tx, ctx) => ghiDoiSoat(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DoiSoatGhiKetQua>>({ data: out.result }, { status: 201 })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<DoiSoatNhacViec> | ApiErrorBody>(
    apiPath('/doi-soat-chuyen-khoan/nhac-viec'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'SO_QUY_XEM' })
      if (session instanceof Response) return session
      const today = serverToday()
      const data = await napDuLieu(addDays(today, -NGAY_NHAC), addDays(today, -1))
      return HttpResponse.json<ItemResponse<DoiSoatNhacViec>>({ data: nhacViecDoiSoat(data, today) })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<DoiSoatTinhTrang> | ApiErrorBody>(
    apiPath('/doi-soat-chuyen-khoan'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'SO_QUY_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const today = serverToday()
      const tu = search.get('tuNgay') || addDays(today, -6)
      const den = search.get('denNgay') || today
      for (const d of [tu, den]) if (!isValidLocalDate(d)) return badRequest(`Ngày không hợp lệ: ${d}`)
      if (den < tu) return badRequest('denNgay trước tuNgay')
      if (diffDays(den, tu) > 92) return badRequest('Khoảng ngày tối đa 92 ngày')
      const data = await napDuLieu(tu, den)
      return HttpResponse.json<ItemResponse<DoiSoatTinhTrang>>({ data: tinhTrangDoiSoat(data, tu, den) })
    },
  ),
]
