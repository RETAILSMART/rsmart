import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import {
  type ApiErrorBody,
  BAO_CAO_HANG_HOA_ORDER,
  type BaoCaoBanHang,
  type BaoCaoHangHoaDong,
  type BaoCaoHangHoaMeta,
  type BaoCaoHanSuDung,
  type CuoiNgay,
  type ItemResponse,
  type ListResponse,
  type TongQuan,
  type XuatNhapTonDong,
  type XuatNhapTonMeta,
} from '../../api/types.ts'
import { addDays, diffDays, isValidLocalDate } from '../../domain/date.ts'
import { matchesQuery } from '../../domain/text.ts'
import { loadCatalog } from '../catalog.ts'
import { collection } from '../db.ts'
import { loadSalesHistory } from '../extraData.ts'
import type { SanPhamRecord } from '../records.ts'
import {
  type ReportData,
  baoCaoBanHang,
  baoCaoHangHoa,
  baoCaoHanSuDung,
  cuoiNgay,
  tongQuan,
  xuatNhapTon,
} from '../services/baoCao.ts'
import { aiTongQuan } from './ai.ts'
import {
  apiPath,
  authorize,
  badRequest,
  isParamError,
  parseEnumParam,
  parseListParams,
  serverToday,
  simulateLatency,
} from './http.ts'

export async function loadReportData(): Promise<ReportData> {
  const [
    cfg,
    sanPham,
    danhMuc,
    donVi,
    tonKho,
    loHang,
    theKho,
    hoaDon,
    traHang,
    soQuy,
    caLamViec,
    nguoiDung,
    lichSu,
  ] = await Promise.all([
    collection('Cau_hinh'),
    collection('San_pham'),
    collection('Danh_muc'),
    collection('Don_vi_tinh'),
    collection('Ton_kho'),
    collection('Lo_hang'),
    collection('The_kho'),
    collection('Hoa_don'),
    collection('Tra_hang'),
    collection('So_quy'),
    collection('Ca_lam_viec'),
    collection('Nguoi_dung'),
    loadSalesHistory(),
  ])
  const cauHinh = cfg[0]
  if (!cauHinh) throw new Error('Thiếu Cau_hinh')
  return {
    today: serverToday(),
    cauHinh,
    sanPham,
    danhMuc,
    donVi,
    tonKho,
    loHang,
    theKho,
    hoaDon,
    traHang,
    soQuy,
    caLamViec,
    nguoiDung,
    lichSu,
  }
}

/** Khoảng ngày từ query; mặc định theo `fallback`, tối đa 400 ngày. */
function dateRange(
  search: URLSearchParams,
  fallback: [string, string],
): [string, string] | { error: string } {
  const tu = search.get('tuNgay') || fallback[0]
  const den = search.get('denNgay') || fallback[1]
  for (const d of [tu, den]) if (!isValidLocalDate(d)) return { error: `Ngày không hợp lệ: ${d}` }
  if (den < tu) return { error: 'denNgay trước tuNgay' }
  if (diffDays(den, tu) > 400) return { error: 'Khoảng ngày tối đa 400 ngày' }
  return [tu, den]
}

async function productFilter(search: URLSearchParams) {
  const maDanhMuc = search.get('maDanhMuc') || undefined
  const q = (search.get('q') ?? '').trim()
  const ctx = maDanhMuc ? await loadCatalog(serverToday()) : null
  return {
    maDanhMuc: maDanhMuc && ctx ? ctx.danhMucDescendants(maDanhMuc) : undefined,
    q: q ? (sp: SanPhamRecord) => matchesQuery(`${sp.maSKU} ${sp.tenSanPham} ${sp.maVach}`, q) : undefined,
  }
}

export const baoCaoHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<TongQuan> | ApiErrorBody>(
    apiPath('/bao-cao/tong-quan'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const d = await loadReportData()
      return HttpResponse.json<ItemResponse<TongQuan>>({
        data: {
          ...tongQuan(d, session.can('BAO_CAO_LOI_NHUAN')),
          ai: session.can('AI_XEM') ? await aiTongQuan(session) : null,
        },
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<CuoiNgay> | ApiErrorBody>(
    apiPath('/bao-cao/cuoi-ngay'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const ngay = new URL(request.url).searchParams.get('ngay') || serverToday()
      if (!isValidLocalDate(ngay)) return badRequest(`Ngày không hợp lệ: ${ngay}`)
      return HttpResponse.json<ItemResponse<CuoiNgay>>({
        data: cuoiNgay(await loadReportData(), ngay, session.can('BAO_CAO_LOI_NHUAN')),
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<BaoCaoBanHang> | ApiErrorBody>(
    apiPath('/bao-cao/ban-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const today = serverToday()
      const range = dateRange(search, [addDays(today, -29), today])
      if ('error' in range) return badRequest(range.error)
      const nhom = parseEnumParam(search, 'nhom', ['ngay', 'tuan', 'thang'] as const)
      if (isParamError(nhom)) return badRequest(nhom.error)
      return HttpResponse.json<ItemResponse<BaoCaoBanHang>>({
        data: baoCaoBanHang(
          await loadReportData(),
          range[0],
          range[1],
          nhom ?? 'ngay',
          session.can('BAO_CAO_LOI_NHUAN'),
        ),
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta> | ApiErrorBody>(
    apiPath('/bao-cao/hang-hoa'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const today = serverToday()
      const range = dateRange(search, [addDays(today, -29), today])
      if ('error' in range) return badRequest(range.error)
      const orderBy = parseEnumParam(search, 'orderBy', BAO_CAO_HANG_HOA_ORDER)
      if (isParamError(orderBy)) return badRequest(orderBy.error)
      const withProfit = session.can('BAO_CAO_LOI_NHUAN')
      if (orderBy === 'laiGop' && !withProfit)
        return badRequest('Sắp theo lãi gộp cần quyền BAO_CAO_LOI_NHUAN')
      const rows = baoCaoHangHoa(
        await loadReportData(),
        range[0],
        range[1],
        await productFilter(search),
        withProfit,
      )
      const key = orderBy ?? 'doanhThu'
      rows.sort((a, b) =>
        key === 'soLuong'
          ? Number(b.soLuong) - Number(a.soLuong) || a.maSKU.localeCompare(b.maSKU)
          : ((b[key] ?? 0) as number) - ((a[key] ?? 0) as number) || a.maSKU.localeCompare(b.maSKU),
      )
      const tongHop: BaoCaoHangHoaMeta['tongHop'] = {
        soLuongMatHang: rows.length,
        doanhThu: rows.reduce((s, r) => s + r.doanhThu, 0),
        coMoPhong: rows.some((r) => r.coMoPhong),
      }
      if (withProfit) {
        tongHop.giaVon = rows.reduce((s, r) => s + (r.giaVon ?? 0), 0)
        tongHop.laiGop = rows.reduce((s, r) => s + (r.laiGop ?? 0), 0)
      }
      return HttpResponse.json<ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta>>({
        data: rows.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem, tongHop },
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<XuatNhapTonDong, XuatNhapTonMeta> | ApiErrorBody>(
    apiPath('/bao-cao/xuat-nhap-ton'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const d = await loadReportData()
      const range = dateRange(search, [d.cauHinh.ngayKhoiTao, d.today])
      if ('error' in range) return badRequest(range.error)
      const withCost = session.can('GIA_VON_XEM')
      const coPhatSinh = search.get('coPhatSinh') === 'true'
      const rows = xuatNhapTon(d, range[0], range[1], await productFilter(search), withCost).filter(
        (r) =>
          !coPhatSinh ||
          r.tonDauKy !== r.tonCuoiKy ||
          [r.nhap, r.xuatBan, r.khachTra, r.traNcc, r.xuatHuy, r.kiemKho].some((x) => x !== '0'),
      )
      const tongHop: XuatNhapTonMeta['tongHop'] = { soMatHang: rows.length }
      if (withCost) {
        tongHop.giaTriDauKy = rows.reduce((s, r) => s + (r.giaTriDauKy ?? 0), 0)
        tongHop.giaTriNhap = rows.reduce((s, r) => s + (r.giaTriNhap ?? 0), 0)
        tongHop.giaTriXuat = rows.reduce((s, r) => s + (r.giaTriXuat ?? 0), 0)
        tongHop.giaTriCuoiKy = rows.reduce((s, r) => s + (r.giaTriCuoiKy ?? 0), 0)
      }
      return HttpResponse.json<ListResponse<XuatNhapTonDong, XuatNhapTonMeta>>({
        data: rows.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem, tongHop },
      })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<BaoCaoHanSuDung> | ApiErrorBody>(
    apiPath('/bao-cao/han-su-dung'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      return HttpResponse.json<ItemResponse<BaoCaoHanSuDung>>({
        data: baoCaoHanSuDung(await loadReportData(), session.can('GIA_VON_XEM')),
      })
    },
  ),
]
