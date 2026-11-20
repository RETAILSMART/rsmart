import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  ItemResponse,
  ListResponse,
  LoHangListItem,
  LoHangListMeta,
  LocHanLo,
  PhieuKiemKho,
  PhieuKiemKhoTomTat,
  PhieuXuatHuy,
  PhieuXuatHuyTomTat,
} from '../../api/types.ts'
import { isPositiveDecimal, isZeroDecimal } from '../../domain/decimal.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { compareFefo, isLotExpired, isLotSellable } from '../../domain/fefo.ts'
import { lineAmount } from '../../domain/money.ts'
import { matchesQuery } from '../../domain/text.ts'
import { type CatalogContext, loadCatalog } from '../catalog.ts'
import { collection } from '../db.ts'
import type { PhieuKiemKhoRecord, PhieuXuatHuyRecord } from '../records.ts'
import { KIEM_KHO_COLLECTIONS, cancelKiemKho, createKiemKho, updateKiemKho } from '../services/kiemKho.ts'
import { XUAT_HUY_COLLECTIONS, cancelXuatHuy, createXuatHuy, updateXuatHuy } from '../services/xuatHuy.ts'
import { parseKiemKhoBody, parseXuatHuyBody } from './bodies.ts'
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
  serverToday,
  simulateLatency,
} from './http.ts'

const unitOf = (ctx: CatalogContext, ma: string) =>
  ctx.donViBy.get(ma) ?? { maDonVi: ma, tenDonVi: ma, choPhepSoLe: false, soChuSoThapPhan: 0 }

// ---------- Phiếu kiểm kho: hiển thị ----------
function kiemKhoSummary(doc: PhieuKiemKhoRecord, withCost: boolean): PhieuKiemKhoTomTat {
  const out: PhieuKiemKhoTomTat = {
    maPhieuKiemKho: doc.maPhieuKiemKho,
    trangThai: doc.trangThai,
    soDong: doc.chiTiet.length,
    soDongLech: doc.chiTiet.filter((l) => l.chenhLech !== null && !isZeroDecimal(l.chenhLech)).length,
    tongChenhLechTang: doc.tongChenhLechTang,
    tongChenhLechGiam: doc.tongChenhLechGiam,
    ngayNghiepVu: doc.ngayNghiepVu,
    maPhieuNhapThua: doc.maPhieuNhapThua,
    thoiDiemCanBang: doc.thoiDiemCanBang,
    ghiChu: doc.ghiChu,
    nguoiTao: doc.nguoiTao,
    thoiDiemTao: doc.thoiDiemTao,
  }
  if (withCost) out.tongGiaTriChenhLech = doc.tongGiaTriChenhLech
  return out
}

function kiemKhoDetail(ctx: CatalogContext, doc: PhieuKiemKhoRecord, withCost: boolean): PhieuKiemKho {
  const products = new Map(ctx.sanPham.map((s) => [s.maSKU, s]))
  const lots = new Map([...ctx.lotsBy.values()].flat().map((l) => [l.maLoHang, l]))
  return {
    ...kiemKhoSummary(doc, withCost),
    chiTiet: doc.chiTiet.map((l) => {
      const sp = products.get(l.maSKU)
      const row: PhieuKiemKho['chiTiet'][number] = {
        maSKU: l.maSKU,
        tenSanPham: sp?.tenSanPham ?? l.maSKU,
        donVi: unitOf(ctx, sp?.maDonVi ?? ''),
        maLoHang: l.maLoHang,
        hanSuDung: lots.get(l.maLoHang)?.hanSuDung ?? null,
        tonHeThong: l.tonHeThong,
        tonThucTe: l.tonThucTe,
        chenhLech: l.chenhLech,
        maLoHangThua: l.maLoHangThua,
      }
      if (withCost) {
        row.giaVonDonVi = l.giaVonDonVi
        row.giaTriChenhLech = l.giaTriChenhLech
      }
      return row
    }),
  }
}

// ---------- Phiếu xuất hủy: hiển thị ----------
function xuatHuySummary(doc: PhieuXuatHuyRecord, withCost: boolean): PhieuXuatHuyTomTat {
  const out: PhieuXuatHuyTomTat = {
    maPhieuXuatHuy: doc.maPhieuXuatHuy,
    lyDo: doc.lyDo,
    trangThai: doc.trangThai,
    soDong: doc.chiTiet.length,
    ngayNghiepVu: doc.ngayNghiepVu,
    ghiChu: doc.ghiChu,
    nguoiTao: doc.nguoiTao,
    thoiDiemTao: doc.thoiDiemTao,
  }
  if (withCost) out.tongGiaTri = doc.tongGiaTri
  return out
}

function xuatHuyDetail(ctx: CatalogContext, doc: PhieuXuatHuyRecord, withCost: boolean): PhieuXuatHuy {
  const products = new Map(ctx.sanPham.map((s) => [s.maSKU, s]))
  const lots = new Map([...ctx.lotsBy.values()].flat().map((l) => [l.maLoHang, l]))
  return {
    ...xuatHuySummary(doc, withCost),
    chiTiet: doc.chiTiet.map((l) => {
      const sp = products.get(l.maSKU)
      const row: PhieuXuatHuy['chiTiet'][number] = {
        maSKU: l.maSKU,
        tenSanPham: sp?.tenSanPham ?? l.maSKU,
        donVi: unitOf(ctx, sp?.maDonVi ?? ''),
        maLoHang: l.maLoHang,
        hanSuDung: lots.get(l.maLoHang)?.hanSuDung ?? null,
        soLuongQuyDoi: l.soLuongQuyDoi,
      }
      if (withCost) {
        row.giaVonDonVi = l.giaVonDonVi
        row.giaTri = l.giaTri
      }
      return row
    }),
  }
}

/** Danh sách phiếu: lọc trạng thái / mã phiếu, mới nhất trước, phân trang. */
function pageOf<T extends { thoiDiemTao: string; trangThai: string }>(
  docs: readonly T[],
  search: URLSearchParams,
  code: (d: T) => string,
  allowed: readonly string[],
) {
  const page = parseListParams(search)
  if ('error' in page) return page
  const trangThai = parseEnumParam(search, 'trangThai', allowed)
  if (isParamError(trangThai)) return trangThai
  const q = (search.get('q') ?? '').trim().toUpperCase()
  const rows = docs
    .filter((d) => (!trangThai || d.trangThai === trangThai) && (!q || code(d).includes(q)))
    .sort((a, b) => b.thoiDiemTao.localeCompare(a.thoiDiemTao) || code(b).localeCompare(code(a)))
  return { page, rows }
}

export const khoHandlers = [
  /** Lô hàng (để kiểm kho, gợi ý xuất hủy). Lọc theo SKU, nhóm hàng, tình trạng hạn, còn tồn. Thứ tự FEFO. */
  http.get<PathParams, DefaultBodyType, ListResponse<LoHangListItem, LoHangListMeta> | ApiErrorBody>(
    apiPath('/lo-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const hanDung = parseEnumParam<LocHanLo>(search, 'hanDung', ['HET_HAN', 'SAP_HET_HAN', 'CON_HAN'])
      if (isParamError(hanDung)) return badRequest(hanDung.error)
      const conTon = parseEnumParam(search, 'conTon', ['true', 'false'])
      if (isParamError(conTon)) return badRequest(conTon.error)
      const skus = (search.get('maSKU') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (skus.length > 100) return badRequest('Tối đa 100 mã hàng mỗi lần')
      const ctx = await loadCatalog(serverToday())
      const maDanhMuc = search.get('maDanhMuc') || undefined
      if (maDanhMuc && !ctx.danhMucBy.has(maDanhMuc)) return badRequest(`Không có nhóm hàng ${maDanhMuc}`)
      const inCategory = maDanhMuc ? ctx.danhMucDescendants(maDanhMuc) : null
      const q = (search.get('q') ?? '').trim()
      const maNhaCungCap = search.get('maNhaCungCap') || undefined
      const maChungTuNhap = search.get('maChungTuNhap') || undefined
      const withCost = session.can('GIA_VON_XEM')
      const baseRules = {
        soNgayCanhBaoHetHan: ctx.cauHinh.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD,
      }
      const products = ctx.sanPham.filter(
        (sp) =>
          (!skus.length || skus.includes(sp.maSKU)) &&
          (!inCategory || inCategory.has(sp.maDanhMuc)) &&
          (!q || matchesQuery(`${sp.tenSanPham} ${sp.maSKU} ${sp.maVach}`, q)),
      )
      const rows: LoHangListItem[] = []
      for (const sp of products) {
        const rules = expiryRulesForSku(baseRules, sp.soNgayCanhBaoHSD)
        const ton = ctx.tonBy.get(sp.maSKU)
        for (const l of ctx.lotsBy.get(sp.maSKU) ?? []) {
          if (maNhaCungCap && l.maNhaCungCap !== maNhaCungCap) continue
          if (maChungTuNhap && l.maChungTuNhap !== maChungTuNhap) continue
          if (conTon === 'true' && !isPositiveDecimal(l.soLuongTon)) continue
          if (conTon === 'false' && isPositiveDecimal(l.soLuongTon)) continue
          const status = expiryStatus(l.hanSuDung, ctx.today, rules)
          if (hanDung === 'HET_HAN' && status !== 'HET_HAN') continue
          if (hanDung === 'SAP_HET_HAN' && status !== 'SAP_HET_HAN') continue
          if (hanDung === 'CON_HAN' && (status === 'HET_HAN' || status === 'SAP_HET_HAN')) continue
          const row: LoHangListItem = {
            maLoHang: l.maLoHang,
            maSKU: sp.maSKU,
            tenSanPham: sp.tenSanPham,
            donVi: unitOf(ctx, sp.maDonVi),
            theoDoiHanSuDung: sp.theoDoiHanSuDung,
            soNgayCanhBaoHSD: sp.soNgayCanhBaoHSD,
            maNhaCungCap: l.maNhaCungCap,
            tenNhaCungCap: l.maNhaCungCap ? (ctx.nccBy.get(l.maNhaCungCap) ?? null) : null,
            ngayNhap: l.ngayNhap,
            ngaySanXuat: l.ngaySanXuat,
            hanSuDung: l.hanSuDung,
            soLuongNhap: l.soLuongNhap,
            soLuongTon: l.soLuongTon,
            trangThai: l.trangThai,
            banDuoc: isLotSellable(l, ctx.today, rules),
            hetHan: isLotExpired(l, ctx.today, rules),
            maChungTuNhap: l.maChungTuNhap,
            loaiDuLieu: l.loaiDuLieu,
          }
          if (withCost) {
            row.giaVonBinhQuan = ton?.giaVonBinhQuan ?? null
            row.giaNhap = l.giaNhap
          }
          rows.push(row)
        }
      }
      rows.sort((a, b) => compareFefo(a, b) || a.maSKU.localeCompare(b.maSKU))
      const tongHop: LoHangListMeta['tongHop'] = { soLo: rows.length }
      if (withCost) {
        tongHop.giaTriTheoGiaVon = rows.reduce(
          (s, r) => s + lineAmount(r.soLuongTon, r.giaVonBinhQuan ?? 0),
          0,
        )
      }
      return HttpResponse.json<ListResponse<LoHangListItem, LoHangListMeta>>({
        data: rows.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem, tongHop },
      })
    },
  ),

  // ===== Kiểm kho
  http.get<PathParams, DefaultBodyType, ListResponse<PhieuKiemKhoTomTat> | ApiErrorBody>(
    apiPath('/phieu-kiem-kho'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KIEM_KHO' })
      if (session instanceof Response) return session
      const r = pageOf(
        await collection('Phieu_kiem_kho'),
        new URL(request.url).searchParams,
        (d) => d.maPhieuKiemKho,
        ['PHIEU_TAM', 'DA_CAN_BANG', 'DA_HUY'],
      )
      if ('error' in r) return badRequest(r.error)
      const withCost = session.can('GIA_VON_XEM')
      return HttpResponse.json<ListResponse<PhieuKiemKhoTomTat>>({
        data: r.rows
          .slice(r.page.currentItem, r.page.currentItem + r.page.pageSize)
          .map((d) => kiemKhoSummary(d, withCost)),
        meta: { total: r.rows.length, pageSize: r.page.pageSize, currentItem: r.page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<PhieuKiemKho> | ApiErrorBody>(
    apiPath('/phieu-kiem-kho/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KIEM_KHO' })
      if (session instanceof Response) return session
      const doc = (await collection('Phieu_kiem_kho')).find((d) => d.maPhieuKiemKho === params.ma)
      if (!doc) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${params.ma}`)
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuKiemKho>>({
        data: kiemKhoDetail(ctx, doc, session.can('GIA_VON_XEM')),
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<PhieuKiemKho> | ApiErrorBody>(
    apiPath('/phieu-kiem-kho'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKiemKhoBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'KIEM_KHO', KIEM_KHO_COLLECTIONS, (tx, ctx) =>
        createKiemKho(tx, ctx, input),
      )
      if (out instanceof Response) return out
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuKiemKho>>(
        { data: kiemKhoDetail(ctx, out.result, out.session.can('GIA_VON_XEM')) },
        { status: 201 },
      )
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<PhieuKiemKho> | ApiErrorBody>(
    apiPath('/phieu-kiem-kho/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKiemKhoBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'KIEM_KHO', KIEM_KHO_COLLECTIONS, (tx, ctx) =>
        updateKiemKho(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuKiemKho>>({
        data: kiemKhoDetail(ctx, out.result, out.session.can('GIA_VON_XEM')),
      })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<PhieuKiemKhoTomTat> | ApiErrorBody>(
    apiPath('/phieu-kiem-kho/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const out = await runWrite(request, 'KIEM_KHO', KIEM_KHO_COLLECTIONS, (tx, ctx) =>
        cancelKiemKho(tx, ctx, params.ma),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<PhieuKiemKhoTomTat>>({
        data: kiemKhoSummary(out.result, out.session.can('GIA_VON_XEM')),
      })
    },
  ),

  // ===== Xuất hủy
  http.get<PathParams, DefaultBodyType, ListResponse<PhieuXuatHuyTomTat> | ApiErrorBody>(
    apiPath('/phieu-xuat-huy'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'XUAT_HUY' })
      if (session instanceof Response) return session
      const r = pageOf(
        await collection('Phieu_xuat_huy'),
        new URL(request.url).searchParams,
        (d) => d.maPhieuXuatHuy,
        ['PHIEU_TAM', 'HOAN_THANH', 'DA_HUY'],
      )
      if ('error' in r) return badRequest(r.error)
      const withCost = session.can('GIA_VON_XEM')
      return HttpResponse.json<ListResponse<PhieuXuatHuyTomTat>>({
        data: r.rows
          .slice(r.page.currentItem, r.page.currentItem + r.page.pageSize)
          .map((d) => xuatHuySummary(d, withCost)),
        meta: { total: r.rows.length, pageSize: r.page.pageSize, currentItem: r.page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<PhieuXuatHuy> | ApiErrorBody>(
    apiPath('/phieu-xuat-huy/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'XUAT_HUY' })
      if (session instanceof Response) return session
      const doc = (await collection('Phieu_xuat_huy')).find((d) => d.maPhieuXuatHuy === params.ma)
      if (!doc) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${params.ma}`)
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuXuatHuy>>({
        data: xuatHuyDetail(ctx, doc, session.can('GIA_VON_XEM')),
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<PhieuXuatHuy> | ApiErrorBody>(
    apiPath('/phieu-xuat-huy'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseXuatHuyBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'XUAT_HUY', XUAT_HUY_COLLECTIONS, (tx, ctx) =>
        createXuatHuy(tx, ctx, input),
      )
      if (out instanceof Response) return out
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuXuatHuy>>(
        { data: xuatHuyDetail(ctx, out.result, out.session.can('GIA_VON_XEM')) },
        { status: 201 },
      )
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<PhieuXuatHuy> | ApiErrorBody>(
    apiPath('/phieu-xuat-huy/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseXuatHuyBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'XUAT_HUY', XUAT_HUY_COLLECTIONS, (tx, ctx) =>
        updateXuatHuy(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ItemResponse<PhieuXuatHuy>>({
        data: xuatHuyDetail(ctx, out.result, out.session.can('GIA_VON_XEM')),
      })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<PhieuXuatHuyTomTat> | ApiErrorBody>(
    apiPath('/phieu-xuat-huy/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const out = await runWrite(request, 'XUAT_HUY', XUAT_HUY_COLLECTIONS, (tx, ctx) =>
        cancelXuatHuy(tx, ctx, params.ma),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<PhieuXuatHuyTomTat>>({
        data: xuatHuySummary(out.result, out.session.can('GIA_VON_XEM')),
      })
    },
  ),
]
