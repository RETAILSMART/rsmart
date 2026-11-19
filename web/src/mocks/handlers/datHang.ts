/** Đơn đặt hàng của khách (DMC-26): danh sách, chi tiết, tạo (giữ hàng + cọc), hủy, nhắc việc — quyền bán hàng. */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  DatHang,
  DatHangBody,
  DatHangListMeta,
  DatHangNhacViec,
  DatHangTomTat,
  HuyDatHangBody,
  ItemResponse,
  ListResponse,
  PhuongThucThanhToan,
} from '../../api/types.ts'
import { normalizeVi } from '../../domain/text.ts'
import { collection, find } from '../db.ts'
import type { DatHangRecord } from '../records.ts'
import {
  type DatHangLookup,
  createDatHang,
  huyDatHang,
  nhacViec,
  phamViHuyDatHang,
  phamViTaoDatHang,
  quaHen,
  toDatHang,
  toDatHangTomTat,
} from '../services/datHang.ts'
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
  serverNow,
  serverToday,
  simulateLatency,
} from './http.ts'

const PT: readonly PhuongThucThanhToan[] = ['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU']
const int = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v)
const strOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'

function parseDatHangBody(b: Record<string, unknown> | null): DatHangBody | { error: string } {
  if (!b) return { error: 'Body cần là JSON' }
  if (typeof b.idempotencyKey !== 'string') return { error: 'Thiếu idempotencyKey' }
  if (typeof b.maKhachHang !== 'string' || !/^KH\d{6}$/.test(b.maKhachHang))
    return { error: 'maKhachHang không hợp lệ' }
  if (!Array.isArray(b.chiTiet)) return { error: 'chiTiet phải là mảng' }
  for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
    const o = c as Record<string, unknown> | null
    if (
      !o ||
      typeof o.maSKU !== 'string' ||
      typeof o.maDonVi !== 'string' ||
      typeof o.soLuong !== 'string' ||
      !int(o.giamGiaDong)
    )
      return { error: `Trường "chiTiet.${i}" sai kiểu dữ liệu` }
  }
  if (!int(b.tienCoc)) return { error: 'tienCoc là số nguyên' }
  if (!(
    b.phuongThucCoc === null ||
    b.phuongThucCoc === undefined ||
    PT.includes(b.phuongThucCoc as PhuongThucThanhToan)
  ))
    return { error: 'phuongThucCoc không hợp lệ' }
  if (!strOrNull(b.maGiaoDichCoc) || !strOrNull(b.ngayHenGiao) || !strOrNull(b.ghiChu))
    return { error: 'maGiaoDichCoc / ngayHenGiao / ghiChu là chuỗi hoặc null' }
  const d = b as unknown as DatHangBody
  return {
    idempotencyKey: d.idempotencyKey,
    maKhachHang: d.maKhachHang,
    chiTiet: d.chiTiet.map((c) => ({
      maSKU: c.maSKU,
      maDonVi: c.maDonVi,
      soLuong: c.soLuong,
      giamGiaDong: c.giamGiaDong,
    })),
    tienCoc: d.tienCoc,
    phuongThucCoc: d.phuongThucCoc ?? null,
    maGiaoDichCoc: d.maGiaoDichCoc ?? null,
    ngayHenGiao: d.ngayHenGiao || null,
    ghiChu: d.ghiChu ?? null,
  }
}

async function lookup(rows: readonly DatHangRecord[]): Promise<DatHangLookup> {
  const ma = [...new Set(rows.map((r) => r.maKhachHang).filter((x): x is string => x !== null))]
  const [khach, users] = await Promise.all([
    ma.length ? find('Khach_hang', { maKhachHang: ma }) : Promise.resolve([]),
    collection('Nguoi_dung'),
  ])
  return {
    khach: new Map(khach.map((k) => [k.maKhachHang, k])),
    nguoiDung: new Map(users.map((u) => [u.maNguoiDung, u.hoTen])),
    now: serverNow(),
  }
}

async function detail(d: DatHangRecord): Promise<DatHang> {
  const [l, sanPham, donVi, soQuy] = await Promise.all([
    lookup([d]),
    find('San_pham', { maSKU: d.chiTiet.map((c) => c.maSKU) }),
    collection('Don_vi_tinh'),
    find('So_quy', { maChungTuLienQuan: d.maDatHang }),
  ])
  const ten = new Map(sanPham.map((s) => [s.maSKU, s.tenSanPham]))
  const dv = new Map(donVi.map((x) => [x.maDonVi, x.tenDonVi]))
  return toDatHang(d, {
    ...l,
    tenSanPham: (m) => ten.get(m) ?? m,
    tenDonVi: (m) => dv.get(m) ?? m,
    soQuy,
  })
}

const TRANG_THAI = ['DA_XAC_NHAN', 'HOAN_THANH', 'DA_HUY'] as const

export const datHangHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<DatHangNhacViec> | ApiErrorBody>(
    apiPath('/dat-hang/nhac-viec'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const rows = await find('Dat_hang', { trangThai: 'DA_XAC_NHAN' })
      return HttpResponse.json<ItemResponse<DatHangNhacViec>>({
        data: nhacViec(rows, serverNow(), serverToday()),
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<DatHangTomTat, DatHangListMeta> | ApiErrorBody>(
    apiPath('/dat-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const trangThai = parseEnumParam(search, 'trangThai', TRANG_THAI)
      if (isParamError(trangThai)) return badRequest(trangThai.error)
      const chiQuaHen = search.get('quaHen') === 'true'
      const q = normalizeVi((search.get('q') ?? '').trim())
      // Đơn đang giữ ít; đơn đã xong / đã hủy lọc theo trạng thái (index {trangThai, ngayHenGiao})
      const [active, rows0] = await Promise.all([
        find('Dat_hang', { trangThai: 'DA_XAC_NHAN' }),
        trangThai && trangThai !== 'DA_XAC_NHAN' ? find('Dat_hang', { trangThai }) : Promise.resolve(null),
      ])
      const now = serverNow()
      const base =
        rows0 ??
        (trangThai
          ? active
          : [...active, ...(await find('Dat_hang', { trangThai: ['HOAN_THANH', 'DA_HUY'] }))])
      const l = await lookup(base)
      const rows = base
        .filter((d) => !chiQuaHen || quaHen(d, now))
        .map((d) => toDatHangTomTat(d, l))
        .filter(
          (d) =>
            !q ||
            normalizeVi(
              `${d.maDatHang} ${d.tenKhachHang} ${d.soDienThoai ?? ''} ${d.maHoaDon ?? ''}`,
            ).includes(q),
        )
        .sort((a, b) =>
          a.trangThai === 'DA_XAC_NHAN' && b.trangThai === 'DA_XAC_NHAN'
            ? (a.ngayHenGiao ?? '9999').localeCompare(b.ngayHenGiao ?? '9999') ||
              a.maDatHang.localeCompare(b.maDatHang)
            : (a.trangThai === 'DA_XAC_NHAN' ? -1 : 0) - (b.trangThai === 'DA_XAC_NHAN' ? -1 : 0) ||
              b.thoiDiemTao.localeCompare(a.thoiDiemTao),
        )
      const nv = nhacViec(active, now, serverToday())
      return HttpResponse.json<ListResponse<DatHangTomTat, DatHangListMeta>>({
        data: rows.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: {
          total: rows.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: { dangGiu: nv.dangGiu, quaHen: nv.quaHen, denHanHomNay: nv.denHanHomNay },
        },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<DatHang> | ApiErrorBody>(
    apiPath('/dat-hang/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const [d] = await find('Dat_hang', { maDatHang: params.ma })
      if (!d) return errorResponse(404, 'KHONG_TIM_THAY_DAT_HANG', `Không tìm thấy đơn đặt ${params.ma}`)
      return HttpResponse.json<ItemResponse<DatHang>>({ data: await detail(d) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<DatHang> | ApiErrorBody>(
    apiPath('/dat-hang'),
    async ({ request }) => {
      await simulateLatency()
      const input = parseDatHangBody(await readJsonBody(request))
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'BAN_HANG', phamViTaoDatHang(input), (tx, ctx) =>
        createDatHang(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHang>>(
        { data: await detail(out.result.doc) },
        { status: out.result.trung ? 200 : 201 },
      )
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<DatHang> | ApiErrorBody>(
    apiPath('/dat-hang/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body || typeof body.lyDo !== 'string') return badRequest('Thiếu "lyDo"')
      if (body.xuLyCoc !== undefined && body.xuLyCoc !== 'HOAN_COC' && body.xuLyCoc !== 'GIU_COC')
        return badRequest('xuLyCoc là HOAN_COC hoặc GIU_COC')
      const input: HuyDatHangBody = {
        lyDo: body.lyDo,
        xuLyCoc: (body.xuLyCoc as HuyDatHangBody['xuLyCoc']) ?? 'HOAN_COC',
      }
      // Khách của đơn không đổi → đọc trước để giao dịch chỉ nạp đúng khách đó
      const [goc] = await find('Dat_hang', { maDatHang: params.ma })
      const out = await runWrite(
        request,
        'BAN_HANG',
        phamViHuyDatHang(params.ma, goc?.maKhachHang ?? null),
        (tx, ctx) => huyDatHang(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHang>>({ data: await detail(out.result) })
    },
  ),
]
