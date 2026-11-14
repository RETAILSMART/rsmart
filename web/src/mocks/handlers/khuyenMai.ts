import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  ItemResponse,
  KhuyenMai,
  KhuyenMaiListMeta,
  KhuyenMaiXemTruoc,
  ListResponse,
  TinhTrangKhuyenMai,
} from '../../api/types.ts'
import { promotionPeriod } from '../../domain/promotion.ts'
import { matchesQuery } from '../../domain/text.ts'
import { collection, transaction } from '../db.ts'
import type { KhuyenMaiRecord } from '../records.ts'
import {
  KHUYEN_MAI_COLLECTIONS,
  changeKhuyenMaiStatus,
  dataFromTx,
  normalizeInput,
  previewKhuyenMai,
  saveKhuyenMai,
} from '../services/khuyenMai.ts'
import { parseKhuyenMaiBody } from './bodies.ts'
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

const TINH_TRANG: readonly TinhTrangKhuyenMai[] = [
  'NHAP',
  'CHUA_BAT_DAU',
  'DANG_CHAY',
  'TAM_DUNG',
  'HET_LUOT',
  'DA_HET_HAN',
  'KET_THUC',
]

export function tinhTrangOf(k: KhuyenMaiRecord, now: string): TinhTrangKhuyenMai {
  if (k.trangThai !== 'KICH_HOAT') return k.trangThai
  const p = promotionPeriod(k, now)
  if (p === 'CHUA_BAT_DAU') return 'CHUA_BAT_DAU'
  if (p === 'DA_HET_HAN') return 'DA_HET_HAN'
  if (k.tongLuotToiDa !== null && k.soLuotDaDung >= k.tongLuotToiDa) return 'HET_LUOT'
  return 'DANG_CHAY'
}

async function views(rows: readonly KhuyenMaiRecord[]): Promise<KhuyenMai[]> {
  const [sp, dv] = await Promise.all([collection('San_pham'), collection('Don_vi_tinh')])
  const products = new Map(sp.map((s) => [s.maSKU, s]))
  const unitName = new Map(dv.map((d) => [d.maDonVi, d.tenDonVi]))
  const now = serverNow()
  return rows.map((k) => {
    const { _id: _omit, uuDai, ...rest } = k
    void _omit
    return {
      ...rest,
      uuDai: {
        phanTramGiam: uuDai.phanTramGiam,
        soTienGiam: uuDai.soTienGiam,
        giamToiDaMoiDong: uuDai.giamToiDaMoiDong,
        giamToiDaHoaDon: uuDai.giamToiDaHoaDon,
        hangTang: uuDai.hangTang,
      },
      tinhTrang: tinhTrangOf(k, now),
      hangTangChiTiet: (uuDai.hangTang ?? []).flatMap((g) => {
        const p = products.get(g.maSKU)
        return p
          ? [
              {
                maSKU: g.maSKU,
                tenSanPham: p.tenSanPham,
                soLuong: g.soLuong,
                maDonVi: p.maDonVi,
                tenDonVi: unitName.get(p.maDonVi) ?? p.maDonVi,
                giaBan: p.giaBan,
                hanCheDoTuoi: p.hanCheDoTuoi,
              },
            ]
          : []
      }),
    }
  })
}

export const khuyenMaiHandlers = [
  /** KM đang kích hoạt (chưa quá ngày kết thúc) — POS tải về và tự tính bằng domain/promotion.ts. */
  http.get<PathParams, DefaultBodyType, ItemResponse<KhuyenMai[]> | ApiErrorBody>(
    apiPath('/khuyen-mai/dang-ap-dung'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const now = serverNow()
      const rows = (await collection('Khuyen_mai')).filter(
        (k) => k.trangThai === 'KICH_HOAT' && promotionPeriod(k, now) !== 'DA_HET_HAN',
      )
      return HttpResponse.json<ItemResponse<KhuyenMai[]>>({ data: await views(rows) })
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<KhuyenMai, KhuyenMaiListMeta> | ApiErrorBody>(
    apiPath('/khuyen-mai'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KHUYEN_MAI_QUAN_LY' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const tinhTrang = parseEnumParam(search, 'tinhTrang', TINH_TRANG)
      if (isParamError(tinhTrang)) return badRequest(tinhTrang.error)
      const hinhThuc = parseEnumParam(search, 'hinhThuc', [
        'GIAM_GIA_HANG',
        'GIAM_GIA_HOA_DON',
        'MUA_HANG_TANG_HANG',
        'GIA_THEO_SO_LUONG',
        'TANG_DIEM',
      ] as const)
      if (isParamError(hinhThuc)) return badRequest(hinhThuc.error)
      const q = (search.get('q') ?? '').trim()
      const now = serverNow()
      const all = await collection('Khuyen_mai')
      const rows = all
        .filter(
          (k) =>
            (!tinhTrang || tinhTrangOf(k, now) === tinhTrang) &&
            (!hinhThuc || k.hinhThuc === hinhThuc) &&
            (!q || matchesQuery(`${k.maKhuyenMai} ${k.tenKhuyenMai}`, q)),
        )
        .sort((a, b) => b.maKhuyenMai.localeCompare(a.maKhuyenMai))
      return HttpResponse.json<ListResponse<KhuyenMai, KhuyenMaiListMeta>>({
        data: await views(rows.slice(page.currentItem, page.currentItem + page.pageSize)),
        meta: {
          total: rows.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: {
            dangChay: all.filter((k) => tinhTrangOf(k, now) === 'DANG_CHAY').length,
            coDuLieuMoPhong: rows.some((k) => k.loaiDuLieu === 'MO_PHONG'),
          },
        },
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<KhuyenMaiXemTruoc> | ApiErrorBody>(
    apiPath('/khuyen-mai/xem-truoc'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KHUYEN_MAI_QUAN_LY' })
      if (session instanceof Response) return session
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKhuyenMaiBody(body, false)
      if ('error' in input) return badRequest(input.error)
      const [store] = await collection('Cua_hang')
      const result = await transaction(KHUYEN_MAI_COLLECTIONS, (tx) => {
        const data = dataFromTx(tx, {
          maCuaHang: store?.maCuaHang ?? 'CH001',
          maNguoiDung: session.nguoiDung.maNguoiDung,
          can: session.can,
          now: serverNow(),
          today: serverToday(),
        })
        return {
          ...previewKhuyenMai(data, normalizeInput(input)),
          bienToiThieuPhanTram: data.bienToiThieuPhanTram,
        }
      })
      return HttpResponse.json<ItemResponse<KhuyenMaiXemTruoc>>({ data: result })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<KhuyenMai> | ApiErrorBody>(
    apiPath('/khuyen-mai/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KHUYEN_MAI_QUAN_LY' })
      if (session instanceof Response) return session
      const k = (await collection('Khuyen_mai')).find((x) => x.maKhuyenMai === params.ma)
      if (!k) return errorResponse(404, 'KHONG_TIM_THAY_KM', `Không tìm thấy khuyến mại ${params.ma}`)
      const [v] = await views([k])
      return HttpResponse.json<ItemResponse<KhuyenMai>>({ data: v as KhuyenMai })
    },
  ),
  ...(['post', 'put'] as const).map((method) =>
    http[method]<{ ma?: string }, DefaultBodyType, ItemResponse<KhuyenMai> | ApiErrorBody>(
      apiPath(method === 'post' ? '/khuyen-mai' : '/khuyen-mai/:ma'),
      async ({ request, params }) => {
        await simulateLatency()
        const body = await readJsonBody(request)
        if (!body) return badRequest('Body phải là JSON object')
        const input = parseKhuyenMaiBody(body)
        if ('error' in input) return badRequest(input.error)
        const out = await runWrite(request, 'KHUYEN_MAI_QUAN_LY', KHUYEN_MAI_COLLECTIONS, (tx, ctx) =>
          saveKhuyenMai(tx, ctx, params.ma ?? null, input),
        )
        if (out instanceof Response) return out
        const [v] = await views([out.result])
        return HttpResponse.json<ItemResponse<KhuyenMai>>(
          { data: v as KhuyenMai },
          { status: method === 'post' ? 201 : 200 },
        )
      },
    ),
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<KhuyenMai> | ApiErrorBody>(
    apiPath('/khuyen-mai/:ma/trang-thai'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      const hanhDong = body?.hanhDong
      if (hanhDong !== 'KICH_HOAT' && hanhDong !== 'TAM_DUNG' && hanhDong !== 'KET_THUC')
        return badRequest('"hanhDong" phải là KICH_HOAT, TAM_DUNG hoặc KET_THUC')
      const out = await runWrite(request, 'KHUYEN_MAI_QUAN_LY', KHUYEN_MAI_COLLECTIONS, (tx, ctx) =>
        changeKhuyenMaiStatus(tx, ctx, params.ma, hanhDong),
      )
      if (out instanceof Response) return out
      const [v] = await views([out.result])
      return HttpResponse.json<ItemResponse<KhuyenMai>>({ data: v as KhuyenMai })
    },
  ),
]
