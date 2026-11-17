import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type {
  ApiErrorBody,
  DatHangNhap,
  DatHangNhapTomTat,
  DonViHienThi,
  ItemResponse,
  ListResponse,
  PhieuNhap,
  PhieuNhapTomTat,
  TraHangNhap,
} from '../../api/types.ts'
import { type CatalogContext, loadCatalog } from '../catalog.ts'
import { collection, find } from '../db.ts'
import type { DatHangNhapRecord, PhieuNhapRecord, TraHangNhapRecord } from '../records.ts'
import {
  MUA_HANG_COLLECTIONS,
  MUA_HANG_TX,
  cancelDatHangNhap,
  cancelPhieuNhap,
  createDatHangNhap,
  createTraHangNhap,
  finishDatHangNhap,
  savePhieuNhap,
  updateDatHangNhap,
} from '../services/muaHang.ts'
import { parseDatHangNhapBody, parsePhieuNhapBody, parseTraHangNhapBody } from './bodies.ts'
import {
  type MockSession,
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

const unitOf = (ctx: CatalogContext, ma: string): DonViHienThi =>
  ctx.donViBy.get(ma) ?? { maDonVi: ma, tenDonVi: ma, choPhepSoLe: false, soChuSoThapPhan: 0 }

function listOf<T extends { trangThai: string; maNhaCungCap: string | null }>(
  docs: readonly T[],
  search: URLSearchParams,
  code: (d: T) => string,
  time: (d: T) => string,
  allowed: readonly string[],
) {
  const page = parseListParams(search)
  if ('error' in page) return page
  const trangThai = parseEnumParam(search, 'trangThai', allowed)
  if (isParamError(trangThai)) return trangThai
  const ncc = search.get('maNhaCungCap') || undefined
  const q = (search.get('q') ?? '').trim().toUpperCase()
  const rows = docs
    .filter(
      (d) =>
        (!trangThai || d.trangThai === trangThai) &&
        (!ncc || d.maNhaCungCap === ncc) &&
        (!q || code(d).includes(q)),
    )
    .sort((a, b) => time(b).localeCompare(time(a)) || code(b).localeCompare(code(a)))
  return { page, rows }
}

// ---------------------------------------------------------------- Đặt hàng nhập
function poSummary(d: DatHangNhapRecord, ctx: CatalogContext, s: MockSession): DatHangNhapTomTat {
  const out: DatHangNhapTomTat = {
    maDatHangNhap: d.maDatHangNhap,
    maNhaCungCap: d.maNhaCungCap,
    tenNhaCungCap: ctx.nccBy.get(d.maNhaCungCap) ?? d.maNhaCungCap,
    trangThai: d.trangThai,
    nguonDeXuat: d.nguonDeXuat,
    ngayDatHang: d.ngayDatHang,
    ngayDuKienGiao: d.ngayDuKienGiao,
    soDong: d.chiTiet.length,
    ghiChu: d.ghiChu,
    nguoiTao: d.nguoiTao,
    thoiDiemTao: d.thoiDiemTao,
  }
  if (s.can('GIA_VON_XEM')) out.tongTienDuKien = d.tongTienDuKien
  return out
}

async function poDetail(d: DatHangNhapRecord, s: MockSession): Promise<DatHangNhap> {
  const [ctx, pn] = await Promise.all([loadCatalog(serverToday()), collection('Phieu_nhap')])
  const products = new Map(ctx.sanPham.map((p) => [p.maSKU, p]))
  return {
    ...poSummary(d, ctx, s),
    chiTiet: d.chiTiet.map((l) => {
      const sp = products.get(l.maSKU)
      const row: DatHangNhap['chiTiet'][number] = {
        dong: l.dong,
        maSKU: l.maSKU,
        tenSanPham: sp?.tenSanPham ?? l.maSKU,
        donViCoBan: unitOf(ctx, sp?.maDonVi ?? ''),
        maDonVi: l.maDonVi,
        tenDonVi: unitOf(ctx, l.maDonVi).tenDonVi,
        heSoQuyDoi: l.heSoQuyDoi,
        soLuong: l.soLuong,
        soLuongQuyDoi: l.soLuongQuyDoi,
        soLuongQuyDoiDaNhan: l.soLuongQuyDoiDaNhan,
      }
      if (s.can('GIA_VON_XEM')) row.donGiaDuKien = l.donGiaDuKien
      return row
    }),
    phieuNhap: pn
      .filter((p) => p.maDatHangNhap === d.maDatHangNhap)
      .map((p) => ({ maPhieuNhap: p.maPhieuNhap, trangThai: p.trangThai, thoiDiemNhap: p.thoiDiemNhap })),
  }
}

// ---------------------------------------------------------------- Phiếu nhập
function pnSummary(p: PhieuNhapRecord, ctx: CatalogContext, s: MockSession): PhieuNhapTomTat {
  const out: PhieuNhapTomTat = {
    maPhieuNhap: p.maPhieuNhap,
    loaiPhieu: p.loaiPhieu,
    maNhaCungCap: p.maNhaCungCap,
    tenNhaCungCap: p.maNhaCungCap ? (ctx.nccBy.get(p.maNhaCungCap) ?? p.maNhaCungCap) : null,
    maPhieuKiemKho: p.maPhieuKiemKho,
    maDatHangNhap: p.maDatHangNhap,
    trangThai: p.trangThai,
    thoiDiemNhap: p.thoiDiemNhap,
    ngayNghiepVu: p.ngayNghiepVu,
    soDong: p.chiTiet.length,
    ghiChu: p.ghiChu,
    nguoiTao: p.nguoiTao,
    thoiDiemTao: p.thoiDiemTao,
  }
  if (s.can('GIA_VON_XEM')) Object.assign(out, { tongCong: p.tongCong, daTra: p.daTra, conNo: p.conNo })
  return out
}

async function pnDetail(p: PhieuNhapRecord, s: MockSession): Promise<PhieuNhap> {
  const [ctx, soQuy] = await Promise.all([
    loadCatalog(serverToday()),
    find('So_quy', { maChungTuLienQuan: p.maPhieuNhap }),
  ])
  const products = new Map(ctx.sanPham.map((x) => [x.maSKU, x]))
  const withCost = s.can('GIA_VON_XEM')
  const out: PhieuNhap = {
    ...pnSummary(p, ctx, s),
    chiTiet: p.chiTiet.map((l) => {
      const sp = products.get(l.maSKU)
      const row: PhieuNhap['chiTiet'][number] = {
        dong: l.dong,
        maSKU: l.maSKU,
        tenSanPham: sp?.tenSanPham ?? l.maSKU,
        donViCoBan: unitOf(ctx, sp?.maDonVi ?? ''),
        theoDoiHanSuDung: sp?.theoDoiHanSuDung ?? false,
        maDonVi: l.maDonVi,
        tenDonVi: unitOf(ctx, l.maDonVi).tenDonVi,
        heSoQuyDoi: l.heSoQuyDoi,
        soLuong: l.soLuong,
        soLuongQuyDoi: l.soLuongQuyDoi,
        maLoHang: l.maLoHang,
        ngaySanXuat: l.ngaySanXuat,
        hanSuDung: l.hanSuDung,
        soLoNhaSanXuat: l.soLoNhaSanXuat,
      }
      if (withCost) Object.assign(row, { donGia: l.donGia, giamGia: l.giamGia, thanhTien: l.thanhTien })
      return row
    }),
    lyDoHuy: p.lyDoHuy,
    phieuChi: soQuy
      .filter((q) => q.maChungTuLienQuan === p.maPhieuNhap && q.trangThai === 'HOAN_THANH')
      .map((q) => ({ maPhieu: q.maPhieu, soTien: q.soTien, phuongThuc: q.phuongThuc })),
  }
  if (withCost)
    Object.assign(out, {
      tongTienHang: p.tongTienHang,
      giamGiaPhieu: p.giamGiaPhieu,
      chiPhiNhap: p.chiPhiNhap,
    })
  return out
}

// ---------------------------------------------------------------- Trả hàng nhập
async function thnView(t: TraHangNhapRecord, s: MockSession): Promise<TraHangNhap> {
  const ctx = await loadCatalog(serverToday())
  const products = new Map(ctx.sanPham.map((x) => [x.maSKU, x]))
  const lots = new Map([...ctx.lotsBy.values()].flat().map((l) => [l.maLoHang, l]))
  const withCost = s.can('GIA_VON_XEM')
  const out: TraHangNhap = {
    maTraHangNhap: t.maTraHangNhap,
    maNhaCungCap: t.maNhaCungCap,
    tenNhaCungCap: ctx.nccBy.get(t.maNhaCungCap) ?? t.maNhaCungCap,
    maPhieuNhapGoc: t.maPhieuNhapGoc,
    trangThai: t.trangThai,
    thoiDiem: t.thoiDiem,
    ngayNghiepVu: t.ngayNghiepVu,
    ghiChu: t.ghiChu,
    nguoiTao: t.nguoiTao,
    chiTiet: t.chiTiet.map((l) => {
      const row: TraHangNhap['chiTiet'][number] = {
        dong: l.dong,
        maSKU: l.maSKU,
        tenSanPham: products.get(l.maSKU)?.tenSanPham ?? l.maSKU,
        tenDonVi: unitOf(ctx, l.maDonVi).tenDonVi,
        soLuong: l.soLuong,
        maLoHang: l.maLoHang,
        hanSuDung: lots.get(l.maLoHang)?.hanSuDung ?? null,
      }
      if (withCost) Object.assign(row, { donGiaTra: l.donGiaTra, thanhTien: l.thanhTien })
      return row
    }),
  }
  if (withCost) Object.assign(out, { tongTien: t.tongTien, nccDaHoanTien: t.nccDaHoanTien })
  return out
}

export const muaHangHandlers = [
  // ===== Đặt hàng nhập
  http.get<PathParams, DefaultBodyType, ListResponse<DatHangNhapTomTat> | ApiErrorBody>(
    apiPath('/dat-hang-nhap'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'DAT_HANG_NHAP' })
      if (session instanceof Response) return session
      const r = listOf(
        await collection('Dat_hang_nhap'),
        new URL(request.url).searchParams,
        (d) => d.maDatHangNhap,
        (d) => d.thoiDiemTao,
        ['NHAP', 'DA_GUI', 'NHAN_MOT_PHAN', 'HOAN_THANH', 'DA_HUY'],
      )
      if ('error' in r) return badRequest(r.error)
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ListResponse<DatHangNhapTomTat>>({
        data: r.rows
          .slice(r.page.currentItem, r.page.currentItem + r.page.pageSize)
          .map((d) => poSummary(d, ctx, session)),
        meta: { total: r.rows.length, pageSize: r.page.pageSize, currentItem: r.page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<DatHangNhap> | ApiErrorBody>(
    apiPath('/dat-hang-nhap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      // Người nhập hàng cần đọc đơn để nhập theo đơn
      const session = await authorize(request, { quyen: 'NHAP_HANG' })
      if (session instanceof Response) return session
      const d = (await collection('Dat_hang_nhap')).find((x) => x.maDatHangNhap === params.ma)
      if (!d) return errorResponse(404, 'KHONG_TIM_THAY_DON', `Không tìm thấy đơn ${params.ma}`)
      return HttpResponse.json<ItemResponse<DatHangNhap>>({ data: await poDetail(d, session) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<DatHangNhap> | ApiErrorBody>(
    apiPath('/dat-hang-nhap'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseDatHangNhapBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'DAT_HANG_NHAP', MUA_HANG_COLLECTIONS, (tx, ctx) =>
        createDatHangNhap(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHangNhap>>(
        { data: await poDetail(out.result, out.session) },
        { status: 201 },
      )
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<DatHangNhap> | ApiErrorBody>(
    apiPath('/dat-hang-nhap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseDatHangNhapBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'DAT_HANG_NHAP', MUA_HANG_COLLECTIONS, (tx, ctx) =>
        updateDatHangNhap(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHangNhap>>({ data: await poDetail(out.result, out.session) })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<DatHangNhap> | ApiErrorBody>(
    apiPath('/dat-hang-nhap/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body || typeof body.lyDo !== 'string') return badRequest('Thiếu "lyDo"')
      const lyDo = body.lyDo
      const out = await runWrite(request, 'DAT_HANG_NHAP', MUA_HANG_COLLECTIONS, (tx, ctx) =>
        cancelDatHangNhap(tx, ctx, params.ma, lyDo),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHangNhap>>({ data: await poDetail(out.result, out.session) })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<DatHangNhap> | ApiErrorBody>(
    apiPath('/dat-hang-nhap/:ma/ket-thuc'),
    async ({ request, params }) => {
      await simulateLatency()
      const out = await runWrite(request, 'DAT_HANG_NHAP', MUA_HANG_COLLECTIONS, (tx, ctx) =>
        finishDatHangNhap(tx, ctx, params.ma),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DatHangNhap>>({ data: await poDetail(out.result, out.session) })
    },
  ),

  // ===== Phiếu nhập
  http.get<PathParams, DefaultBodyType, ListResponse<PhieuNhapTomTat> | ApiErrorBody>(
    apiPath('/phieu-nhap'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHAP_HANG' })
      if (session instanceof Response) return session
      const r = listOf(
        await collection('Phieu_nhap'),
        new URL(request.url).searchParams,
        (d) => d.maPhieuNhap,
        (d) => d.thoiDiemTao,
        ['PHIEU_TAM', 'HOAN_THANH', 'DA_HUY'],
      )
      if ('error' in r) return badRequest(r.error)
      const ctx = await loadCatalog(serverToday())
      return HttpResponse.json<ListResponse<PhieuNhapTomTat>>({
        data: r.rows
          .slice(r.page.currentItem, r.page.currentItem + r.page.pageSize)
          .map((d) => pnSummary(d, ctx, session)),
        meta: { total: r.rows.length, pageSize: r.page.pageSize, currentItem: r.page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<PhieuNhap> | ApiErrorBody>(
    apiPath('/phieu-nhap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHAP_HANG' })
      if (session instanceof Response) return session
      const p = (await collection('Phieu_nhap')).find((x) => x.maPhieuNhap === params.ma)
      if (!p) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${params.ma}`)
      return HttpResponse.json<ItemResponse<PhieuNhap>>({ data: await pnDetail(p, session) })
    },
  ),
  ...(['post', 'put'] as const).map((method) =>
    http[method]<{ ma?: string }, DefaultBodyType, ItemResponse<PhieuNhap> | ApiErrorBody>(
      apiPath(method === 'post' ? '/phieu-nhap' : '/phieu-nhap/:ma'),
      async ({ request, params }) => {
        await simulateLatency()
        const body = await readJsonBody(request)
        if (!body) return badRequest('Body phải là JSON object')
        const input = parsePhieuNhapBody(body)
        if ('error' in input) return badRequest(input.error)
        const out = await runWrite(request, 'NHAP_HANG', MUA_HANG_TX, (tx, ctx) =>
          savePhieuNhap(tx, ctx, params.ma ?? null, input),
        )
        if (out instanceof Response) return out
        return HttpResponse.json<ItemResponse<PhieuNhap>>(
          { data: await pnDetail(out.result, out.session) },
          { status: method === 'post' ? 201 : 200 },
        )
      },
    ),
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<PhieuNhap> | ApiErrorBody>(
    apiPath('/phieu-nhap/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      const lyDo = typeof body?.lyDo === 'string' ? body.lyDo : ''
      const out = await runWrite(request, 'NHAP_HANG', MUA_HANG_TX, (tx, ctx) =>
        cancelPhieuNhap(tx, ctx, params.ma, lyDo),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<PhieuNhap>>({ data: await pnDetail(out.result, out.session) })
    },
  ),

  // ===== Trả hàng nhập
  http.get<PathParams, DefaultBodyType, ListResponse<TraHangNhap> | ApiErrorBody>(
    apiPath('/tra-hang-nhap'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'TRA_HANG_NHAP' })
      if (session instanceof Response) return session
      const r = listOf(
        await collection('Tra_hang_nhap'),
        new URL(request.url).searchParams,
        (d) => d.maTraHangNhap,
        (d) => d.thoiDiem,
        ['HOAN_THANH', 'DA_HUY'],
      )
      if ('error' in r) return badRequest(r.error)
      const data = await Promise.all(
        r.rows
          .slice(r.page.currentItem, r.page.currentItem + r.page.pageSize)
          .map((t) => thnView(t, session)),
      )
      return HttpResponse.json<ListResponse<TraHangNhap>>({
        data,
        meta: { total: r.rows.length, pageSize: r.page.pageSize, currentItem: r.page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<TraHangNhap> | ApiErrorBody>(
    apiPath('/tra-hang-nhap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'TRA_HANG_NHAP' })
      if (session instanceof Response) return session
      const t = (await collection('Tra_hang_nhap')).find((x) => x.maTraHangNhap === params.ma)
      if (!t) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${params.ma}`)
      return HttpResponse.json<ItemResponse<TraHangNhap>>({ data: await thnView(t, session) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<TraHangNhap> | ApiErrorBody>(
    apiPath('/tra-hang-nhap'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseTraHangNhapBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'TRA_HANG_NHAP', MUA_HANG_TX, (tx, ctx) =>
        createTraHangNhap(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<TraHangNhap>>(
        { data: await thnView(out.result, out.session) },
        { status: 201 },
      )
    },
  ),
]
