import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  ItemResponse,
  ListResponse,
  NhomThuChi,
  PhieuThuChi,
  SoQuyListMeta,
} from '../../api/types.ts'
import { isValidLocalDate } from '../../domain/date.ts'
import { matchesQuery } from '../../domain/text.ts'
import { collection } from '../db.ts'
import type { SoQuyRecord } from '../records.ts'
import { SO_QUY_COLLECTIONS, cancelPhieuThuChi, createPhieuThuChi, isManual } from '../services/soQuy.ts'
import { parsePhieuThuChiBody } from './bodies.ts'
import {
  apiPath,
  authorize,
  badRequest,
  errorResponse,
  isParamError,
  parseEnumParam,
  parseListParams,
  readJsonBody,
  runWrite,
  simulateLatency,
} from './http.ts'

const NHOM: readonly NhomThuChi[] = [
  'BAN_HANG',
  'THU_NO_KHACH',
  'THU_KHAC',
  'TRA_HANG_KHACH',
  'NHAP_HANG',
  'TRA_NO_NCC',
  'NCC_HOAN_TIEN',
  'CHI_PHI_VAN_HANH',
  'CHI_KHAC',
]

const inFund = (p: SoQuyRecord, loaiQuy: 'TIEN_MAT' | 'NGAN_HANG' | undefined) =>
  !loaiQuy || (loaiQuy === 'TIEN_MAT' ? p.phuongThuc === 'TIEN_MAT' : p.phuongThuc !== 'TIEN_MAT')
const signed = (p: SoQuyRecord) => (p.loaiPhieu === 'THU' ? p.soTien : -p.soTien)

async function view(p: SoQuyRecord): Promise<PhieuThuChi> {
  const users = await collection('Nguoi_dung')
  const { _id: _omit, maCuaHang: _store, ...rest } = p
  void _omit
  void _store
  return {
    ...rest,
    tenNguoiTao: users.find((u) => u.maNguoiDung === p.nguoiTao)?.hoTen ?? p.nguoiTao,
    nhapTay: isManual(p),
  }
}

export const soQuyHandlers = [
  http.get<PathParams, DefaultBodyType, ListResponse<PhieuThuChi, SoQuyListMeta> | ApiErrorBody>(
    apiPath('/so-quy'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'SO_QUY_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const loaiQuy = parseEnumParam(search, 'loaiQuy', ['TIEN_MAT', 'NGAN_HANG'] as const)
      if (isParamError(loaiQuy)) return badRequest(loaiQuy.error)
      const loaiPhieu = parseEnumParam(search, 'loaiPhieu', ['THU', 'CHI'] as const)
      if (isParamError(loaiPhieu)) return badRequest(loaiPhieu.error)
      const nhomThuChi = parseEnumParam(search, 'nhomThuChi', NHOM)
      if (isParamError(nhomThuChi)) return badRequest(nhomThuChi.error)
      const trangThai = parseEnumParam(search, 'trangThai', ['HOAN_THANH', 'DA_HUY'] as const)
      if (isParamError(trangThai)) return badRequest(trangThai.error)
      const tuNgay = search.get('tuNgay') || undefined
      const denNgay = search.get('denNgay') || undefined
      for (const d of [tuNgay, denNgay])
        if (d && !isValidLocalDate(d)) return badRequest(`Ngày không hợp lệ: ${d}`)
      const q = (search.get('q') ?? '').trim()
      const all = await collection('So_quy')
      const inRange = (p: SoQuyRecord) =>
        (!tuNgay || p.ngayNghiepVu >= tuNgay) && (!denNgay || p.ngayNghiepVu <= denNgay)
      const rows = all
        .filter(
          (p) =>
            inRange(p) &&
            inFund(p, loaiQuy) &&
            (!loaiPhieu || p.loaiPhieu === loaiPhieu) &&
            (!nhomThuChi || p.nhomThuChi === nhomThuChi) &&
            (!trangThai || p.trangThai === trangThai) &&
            (!q ||
              matchesQuery(
                `${p.maPhieu} ${p.maChungTuLienQuan ?? ''} ${p.doiTac?.ten ?? ''} ${p.ghiChu ?? ''}`,
                q,
              )),
        )
        .sort((a, b) => b.thoiDiem.localeCompare(a.thoiDiem) || b.maPhieu.localeCompare(a.maPhieu))
      // Tồn quỹ: chỉ phiếu hoàn thành của quỹ đang xem; không phụ thuộc bộ lọc loại/nhóm phiếu
      const fund = all.filter((p) => p.trangThai === 'HOAN_THANH' && inFund(p, loaiQuy))
      const quyDauKy = fund
        .filter((p) => tuNgay && p.ngayNghiepVu < tuNgay)
        .reduce((s, p) => s + signed(p), 0)
      const period = fund.filter(inRange)
      const tongThu = period.filter((p) => p.loaiPhieu === 'THU').reduce((s, p) => s + p.soTien, 0)
      const tongChi = period.filter((p) => p.loaiPhieu === 'CHI').reduce((s, p) => s + p.soTien, 0)
      return HttpResponse.json<ListResponse<PhieuThuChi, SoQuyListMeta>>({
        data: await Promise.all(rows.slice(page.currentItem, page.currentItem + page.pageSize).map(view)),
        meta: {
          total: rows.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: { quyDauKy, tongThu, tongChi, tonCuoiKy: quyDauKy + tongThu - tongChi },
        },
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<PhieuThuChi> | ApiErrorBody>(
    apiPath('/so-quy'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parsePhieuThuChiBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'SO_QUY_GHI', SO_QUY_COLLECTIONS, (tx, ctx) =>
        createPhieuThuChi(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<PhieuThuChi>>({ data: await view(out.result) }, { status: 201 })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<PhieuThuChi> | ApiErrorBody>(
    apiPath('/so-quy/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'SO_QUY_XEM' })
      if (session instanceof Response) return session
      const p = (await collection('So_quy')).find((x) => x.maPhieu === params.ma)
      if (!p) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${params.ma}`)
      return HttpResponse.json<ItemResponse<PhieuThuChi>>({ data: await view(p) })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<PhieuThuChi> | ApiErrorBody>(
    apiPath('/so-quy/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body || typeof body.lyDo !== 'string') return badRequest('Thiếu "lyDo"')
      const lyDo = body.lyDo
      const out = await runWrite(request, 'SO_QUY_GHI', SO_QUY_COLLECTIONS, (tx, ctx) =>
        cancelPhieuThuChi(tx, ctx, params.ma, lyDo),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<PhieuThuChi>>({ data: await view(out.result) })
    },
  ),
]
