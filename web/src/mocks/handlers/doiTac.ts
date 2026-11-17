import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import {
  type ApiErrorBody,
  type CongNoNccDong,
  type ItemResponse,
  KHACH_HANG_ORDER_BY,
  type KhachHang,
  type KhachHangChiTiet,
  type KhachHangListMeta,
  type ListResponse,
  type NccSanPham,
  type NhaCungCap,
  type NhaCungCapListMeta,
  type NhomKhachHang,
} from '../../api/types.ts'
import { matchesQuery } from '../../domain/text.ts'
import { loadCatalog } from '../catalog.ts'
import { collection, find } from '../db.ts'
import type { KhachHangRecord, NccSanPhamRecord, NhaCungCapRecord } from '../records.ts'
import { promotionUsageOf } from '../services/banHang.ts'
import {
  DOI_TAC_COLLECTIONS,
  createKhachHang,
  createNhaCungCap,
  saveNccSanPham,
  saveNhomKhachHang,
  updateKhachHang,
  updateNhaCungCap,
} from '../services/doiTac.ts'
import { MUA_HANG_TX, payNhaCungCap } from '../services/muaHang.ts'
import {
  parseKhachHangBody,
  parseNccSanPhamBody,
  parseNhaCungCapBody,
  parseNhomKhachHangBody,
  parseThanhToanNcc,
} from './bodies.ts'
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
import { availableQuantity } from '../../domain/fefo.ts'
import { transaction } from '../db.ts'

const boolParam = (search: URLSearchParams, name: string) => {
  const v = parseEnumParam(search, name, ['true', 'false'])
  return isParamError(v) ? v : v === undefined ? undefined : v === 'true'
}

// ---------------------------------------------------------------- Nhà cung cấp: hiển thị
type NccViewData = {
  ncsp: Awaited<ReturnType<typeof collection<'NCC_San_pham'>>>
  phieuNhap: Awaited<ReturnType<typeof collection<'Phieu_nhap'>>>
}

const loadNccViewData = async (): Promise<NccViewData> => {
  const [ncsp, phieuNhap] = await Promise.all([collection('NCC_San_pham'), collection('Phieu_nhap')])
  return { ncsp, phieuNhap }
}

/** `data`: nạp sẵn một lần cho cả trang danh sách (backend: tránh đọc lại 2 collection cho từng dòng). */
async function nccView(n: NhaCungCapRecord, session: MockSession, data?: NccViewData): Promise<NhaCungCap> {
  const { ncsp, phieuNhap } = data ?? (await loadNccViewData())
  const mine = phieuNhap.filter(
    (p) => p.maNhaCungCap === n.maNhaCungCap && p.trangThai === 'HOAN_THANH' && p.loaiPhieu === 'NHAP_MUA',
  )
  const out: NhaCungCap = {
    maNhaCungCap: n.maNhaCungCap,
    tenNhaCungCap: n.tenNhaCungCap,
    soDienThoai: n.soDienThoai,
    email: n.email,
    diaChi: n.diaChi,
    maSoThue: n.maSoThue,
    congNo: n.congNo,
    dangHopTac: n.dangHopTac,
    ghiChu: n.ghiChu,
    loaiDuLieu: n.loaiDuLieu,
    soSanPham: ncsp.filter((r) => r.maNhaCungCap === n.maNhaCungCap).length,
    lanNhapCuoi:
      mine
        .map((p) => p.thoiDiemNhap)
        .sort()
        .at(-1) ?? null,
  }
  if (session.can('GIA_VON_XEM')) out.tongNhap = mine.reduce((s, p) => s + p.tongCong, 0)
  return out
}

/** Sổ công nợ NCC: nhập chưa trả (+), trả nợ (−), trả hàng chưa được hoàn tiền (−). */
export async function congNoRows(maNhaCungCap: string): Promise<CongNoNccDong[]> {
  const [phieuNhap, soQuy, traHangNhap] = await Promise.all([
    collection('Phieu_nhap'),
    find('So_quy', { nhomThuChi: 'TRA_NO_NCC', 'doiTac.ma': maNhaCungCap }), // sổ quỹ lớn dần: chỉ phiếu trả nợ NCC này
    collection('Tra_hang_nhap'),
  ])
  const raw: Array<Omit<CongNoNccDong, 'duNo'>> = [
    ...phieuNhap
      .filter(
        (p) => p.maNhaCungCap === maNhaCungCap && p.trangThai === 'HOAN_THANH' && p.ghiNhanCongNo && p.conNo,
      )
      .map((p) => ({
        thoiDiem: p.thoiDiemNhap,
        loai: 'NHAP_HANG' as const,
        maChungTu: p.maPhieuNhap,
        tang: p.conNo,
        giam: 0,
        ghiChu: `Tổng ${p.tongCong}, đã trả ${p.daTra}`,
      })),
    ...soQuy
      .filter(
        (q) => q.nhomThuChi === 'TRA_NO_NCC' && q.trangThai === 'HOAN_THANH' && q.doiTac?.ma === maNhaCungCap,
      )
      .map((q) => ({
        thoiDiem: q.thoiDiem,
        loai: 'TRA_NO' as const,
        maChungTu: q.maPhieu,
        tang: 0,
        giam: q.soTien,
        ghiChu: q.ghiChu,
      })),
    ...traHangNhap
      .filter(
        (t) =>
          t.maNhaCungCap === maNhaCungCap && t.trangThai === 'HOAN_THANH' && t.tongTien > t.nccDaHoanTien,
      )
      .map((t) => ({
        thoiDiem: t.thoiDiem,
        loai: 'TRA_HANG_NHAP' as const,
        maChungTu: t.maTraHangNhap,
        tang: 0,
        giam: t.tongTien - t.nccDaHoanTien,
        ghiChu: t.nccDaHoanTien ? `NCC đã hoàn ${t.nccDaHoanTien}` : 'Trừ vào công nợ',
      })),
  ].sort((a, b) => a.thoiDiem.localeCompare(b.thoiDiem) || a.maChungTu.localeCompare(b.maChungTu))
  let duNo = 0
  return raw.map((r) => ({ ...r, duNo: (duNo += r.tang - r.giam) }))
}

async function nccSanPhamView(
  rows: readonly NccSanPhamRecord[],
  session: MockSession,
): Promise<NccSanPham[]> {
  const ctx = await loadCatalog(serverToday())
  const products = new Map(ctx.sanPham.map((s) => [s.maSKU, s]))
  const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
  const unit = (ma: string) =>
    ctx.donViBy.get(ma) ?? { maDonVi: ma, tenDonVi: ma, choPhepSoLe: false, soChuSoThapPhan: 0 }
  return rows
    .map((r) => {
      const sp = products.get(r.maSKU)
      const out: NccSanPham = {
        maSKU: r.maSKU,
        tenSanPham: sp?.tenSanPham ?? r.maSKU,
        donViCoBan: unit(sp?.maDonVi ?? ''),
        maDonViNhap: r.maDonViNhap,
        tenDonViNhap: unit(r.maDonViNhap).tenDonVi,
        heSoQuyDoi: r.heSoQuyDoi,
        moq: r.moq,
        quyCachDongGoi: r.quyCachDongGoi,
        leadTimeNgay: r.leadTimeNgay,
        nguonLeadTime: r.nguonLeadTime,
        lichGiao: r.lichGiao,
        laNhaCungCapChinh: r.laNhaCungCapChinh,
        soLuongCoTheBan: availableQuantity(
          ctx.lotsBy.get(r.maSKU) ?? [],
          ctx.tonBy.get(r.maSKU)?.soLuongDaGiuCho ?? '0',
          ctx.today,
          rules,
        ),
        ngayCapNhat: r.ngayCapNhat,
      }
      if (session.can('GIA_VON_XEM')) out.giaNhapGanNhat = r.giaNhapGanNhat
      return out
    })
    .sort((a, b) => a.maSKU.localeCompare(b.maSKU))
}

// ---------------------------------------------------------------- Khách hàng: hiển thị
async function khachView(k: KhachHangRecord): Promise<KhachHang> {
  const [hoaDon, nhom] = await Promise.all([
    find('Hoa_don', { maKhachHang: k.maKhachHang }),
    collection('Nhom_khach_hang'),
  ])
  const mine = hoaDon.filter((h) => h.maKhachHang === k.maKhachHang && h.trangThai === 'HOAN_THANH')
  return {
    maKhachHang: k.maKhachHang,
    tenKhachHang: k.tenKhachHang,
    soDienThoai: k.soDienThoai,
    maNhom: k.maNhom,
    tenNhom: k.maNhom ? (nhom.find((n) => n.maNhom === k.maNhom)?.tenNhom ?? k.maNhom) : null,
    gioiTinh: k.gioiTinh,
    ngaySinh: k.ngaySinh,
    diaChi: k.diaChi,
    email: k.email,
    tongChiTieu: k.tongChiTieu,
    soHoaDon: mine.length,
    lanMuaCuoi:
      mine
        .map((h) => h.thoiDiemBan)
        .sort()
        .at(-1) ?? null,
    dangHoatDong: k.dangHoatDong,
    ghiChu: k.ghiChu,
    loaiDuLieu: k.loaiDuLieu,
    ngayTao: k.ngayTao,
    ngayCapNhat: k.ngayCapNhat,
  }
}

async function khachDetail(k: KhachHangRecord): Promise<KhachHangChiTiet> {
  const usage = await transaction([{ name: 'Hoa_don', where: { maKhachHang: k.maKhachHang } }], (tx) =>
    promotionUsageOf(tx, k.maKhachHang),
  )
  return { ...(await khachView(k)), luotDaDungKhuyenMai: usage }
}

export const doiTacHandlers = [
  // ===== Nhà cung cấp
  http.get<PathParams, DefaultBodyType, ListResponse<NhaCungCap, NhaCungCapListMeta> | ApiErrorBody>(
    apiPath('/nha-cung-cap'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHA_CUNG_CAP_QUAN_LY' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const dangHopTac = boolParam(search, 'dangHopTac')
      if (isParamError(dangHopTac)) return badRequest(dangHopTac.error)
      const conNo = boolParam(search, 'conNo')
      if (isParamError(conNo)) return badRequest(conNo.error)
      const q = (search.get('q') ?? '').trim()
      const rows = (await collection('Nha_cung_cap'))
        .filter(
          (n) =>
            (dangHopTac === undefined || n.dangHopTac === dangHopTac) &&
            (conNo === undefined || (n.congNo !== 0) === conNo) &&
            (!q || matchesQuery(`${n.maNhaCungCap} ${n.tenNhaCungCap} ${n.soDienThoai ?? ''}`, q)),
        )
        .sort((a, b) => a.maNhaCungCap.localeCompare(b.maNhaCungCap))
      const viewData = await loadNccViewData()
      const data = await Promise.all(
        rows
          .slice(page.currentItem, page.currentItem + page.pageSize)
          .map((n) => nccView(n, session, viewData)),
      )
      return HttpResponse.json<ListResponse<NhaCungCap, NhaCungCapListMeta>>({
        data,
        meta: {
          total: rows.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: {
            tongCongNo: rows.reduce((s, n) => s + n.congNo, 0),
            soConNo: rows.filter((n) => n.congNo > 0).length,
            coDuLieuMoPhong: rows.some((n) => n.loaiDuLieu === 'MO_PHONG'),
          },
        },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<NhaCungCap> | ApiErrorBody>(
    apiPath('/nha-cung-cap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHA_CUNG_CAP_QUAN_LY' })
      if (session instanceof Response) return session
      const n = (await collection('Nha_cung_cap')).find((x) => x.maNhaCungCap === params.ma)
      if (!n) return errorResponse(404, 'KHONG_TIM_THAY_NCC', `Không tìm thấy nhà cung cấp ${params.ma}`)
      return HttpResponse.json<ItemResponse<NhaCungCap>>({ data: await nccView(n, session) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<NhaCungCap> | ApiErrorBody>(
    apiPath('/nha-cung-cap'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseNhaCungCapBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'NHA_CUNG_CAP_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
        createNhaCungCap(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<NhaCungCap>>(
        { data: await nccView(out.result, out.session) },
        { status: 201 },
      )
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<NhaCungCap> | ApiErrorBody>(
    apiPath('/nha-cung-cap/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseNhaCungCapBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'NHA_CUNG_CAP_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
        updateNhaCungCap(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<NhaCungCap>>({ data: await nccView(out.result, out.session) })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<NccSanPham[]> | ApiErrorBody>(
    apiPath('/nha-cung-cap/:ma/san-pham'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHA_CUNG_CAP_QUAN_LY' })
      if (session instanceof Response) return session
      if (!(await collection('Nha_cung_cap')).some((n) => n.maNhaCungCap === params.ma))
        return errorResponse(404, 'KHONG_TIM_THAY_NCC', `Không tìm thấy nhà cung cấp ${params.ma}`)
      const rows = (await collection('NCC_San_pham')).filter((r) => r.maNhaCungCap === params.ma)
      return HttpResponse.json<ItemResponse<NccSanPham[]>>({ data: await nccSanPhamView(rows, session) })
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<NccSanPham> | ApiErrorBody>(
    apiPath('/nha-cung-cap/:ma/san-pham'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseNccSanPhamBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'NHA_CUNG_CAP_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
        saveNccSanPham(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      const [row] = await nccSanPhamView([out.result], out.session)
      return HttpResponse.json<ItemResponse<NccSanPham>>({ data: row as NccSanPham })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<CongNoNccDong[]> | ApiErrorBody>(
    apiPath('/nha-cung-cap/:ma/cong-no'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NHA_CUNG_CAP_QUAN_LY' })
      if (session instanceof Response) return session
      if (!(await collection('Nha_cung_cap')).some((n) => n.maNhaCungCap === params.ma))
        return errorResponse(404, 'KHONG_TIM_THAY_NCC', `Không tìm thấy nhà cung cấp ${params.ma}`)
      return HttpResponse.json<ItemResponse<CongNoNccDong[]>>({ data: await congNoRows(params.ma) })
    },
  ),
  http.post<
    { ma: string },
    DefaultBodyType,
    ItemResponse<{ nhaCungCap: NhaCungCap; maPhieu: string }> | ApiErrorBody
  >(apiPath('/nha-cung-cap/:ma/thanh-toan'), async ({ request, params }) => {
    await simulateLatency()
    const body = await readJsonBody(request)
    if (!body) return badRequest('Body phải là JSON object')
    const input = parseThanhToanNcc(body)
    if ('error' in input) return badRequest(input.error)
    // Chi tiền từ quỹ chung → cần quyền ghi sổ quỹ
    const out = await runWrite(request, 'SO_QUY_GHI', MUA_HANG_TX, (tx, ctx) =>
      payNhaCungCap(tx, ctx, params.ma, input),
    )
    if (out instanceof Response) return out
    return HttpResponse.json({
      data: { nhaCungCap: await nccView(out.result.ncc, out.session), maPhieu: out.result.phieu.maPhieu },
    })
  }),

  // ===== Khách hàng
  http.get<PathParams, DefaultBodyType, ListResponse<KhachHang, KhachHangListMeta> | ApiErrorBody>(
    apiPath('/khach-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KHACH_HANG_QUAN_LY' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const dangHoatDong = boolParam(search, 'dangHoatDong')
      if (isParamError(dangHoatDong)) return badRequest(dangHoatDong.error)
      const orderBy = parseEnumParam(search, 'orderBy', KHACH_HANG_ORDER_BY)
      if (isParamError(orderBy)) return badRequest(orderBy.error)
      const dir = parseEnumParam(search, 'orderDirection', ['asc', 'desc'])
      if (isParamError(dir)) return badRequest(dir.error)
      const maNhom = search.get('maNhom') || undefined
      const q = (search.get('q') ?? '').trim()
      const digits = q.replace(/[\s.]/g, '')
      const all = await Promise.all(
        (await collection('Khach_hang'))
          .filter(
            (k) =>
              (dangHoatDong === undefined || k.dangHoatDong === dangHoatDong) &&
              (!maNhom || (maNhom === 'KHONG_NHOM' ? k.maNhom === null : k.maNhom === maNhom)) &&
              (!q ||
                (/^\d{3,}$/.test(digits) && (k.soDienThoai ?? '').includes(digits)) ||
                matchesQuery(`${k.maKhachHang} ${k.tenKhachHang}`, q)),
          )
          .map(khachView),
      )
      const key = orderBy ?? 'maKhachHang'
      const sign = (dir ?? (orderBy ? 'desc' : 'asc')) === 'asc' ? 1 : -1
      all.sort((a, b) => {
        const x = a[key] ?? ''
        const y = b[key] ?? ''
        const c =
          typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi')
        return sign * c || a.maKhachHang.localeCompare(b.maKhachHang)
      })
      return HttpResponse.json<ListResponse<KhachHang, KhachHangListMeta>>({
        data: all.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: {
          total: all.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: {
            tongChiTieu: all.reduce((s, k) => s + k.tongChiTieu, 0),
            coDuLieuMoPhong: all.some((k) => k.loaiDuLieu === 'MO_PHONG'),
          },
        },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<KhachHangChiTiet> | ApiErrorBody>(
    apiPath('/khach-hang/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      // Thu ngân cần tra khách ở POS (quyền bán hàng) — KHACH_HANG_QUAN_LY: thu ngân cũng có
      const session = await authorize(request, { quyen: 'KHACH_HANG_QUAN_LY' })
      if (session instanceof Response) return session
      const k = (await collection('Khach_hang')).find((x) => x.maKhachHang === params.ma)
      if (!k) return errorResponse(404, 'KHONG_TIM_THAY_KHACH_HANG', `Không tìm thấy khách hàng ${params.ma}`)
      return HttpResponse.json<ItemResponse<KhachHangChiTiet>>({ data: await khachDetail(k) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<KhachHangChiTiet> | ApiErrorBody>(
    apiPath('/khach-hang'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKhachHangBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'KHACH_HANG_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
        createKhachHang(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<KhachHangChiTiet>>(
        { data: await khachDetail(out.result) },
        { status: 201 },
      )
    },
  ),
  http.put<{ ma: string }, DefaultBodyType, ItemResponse<KhachHangChiTiet> | ApiErrorBody>(
    apiPath('/khach-hang/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKhachHangBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'KHACH_HANG_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
        updateKhachHang(tx, ctx, params.ma, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<KhachHangChiTiet>>({ data: await khachDetail(out.result) })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<NhomKhachHang[]> | ApiErrorBody>(
    apiPath('/nhom-khach-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request)
      if (session instanceof Response) return session
      const [nhom, khach] = await Promise.all([collection('Nhom_khach_hang'), collection('Khach_hang')])
      return HttpResponse.json<ItemResponse<NhomKhachHang[]>>({
        data: nhom.map((n) => ({
          maNhom: n.maNhom,
          tenNhom: n.tenNhom,
          moTa: n.moTa,
          soKhachHang: khach.filter((k) => k.maNhom === n.maNhom).length,
        })),
      })
    },
  ),
  ...(['post', 'put'] as const).map((method) =>
    http[method]<{ ma?: string }, DefaultBodyType, ItemResponse<NhomKhachHang> | ApiErrorBody>(
      apiPath(method === 'post' ? '/nhom-khach-hang' : '/nhom-khach-hang/:ma'),
      async ({ request, params }) => {
        await simulateLatency()
        const body = await readJsonBody(request)
        if (!body) return badRequest('Body phải là JSON object')
        const input = parseNhomKhachHangBody(body)
        if ('error' in input) return badRequest(input.error)
        const out = await runWrite(request, 'KHACH_HANG_QUAN_LY', DOI_TAC_COLLECTIONS, (tx, ctx) =>
          saveNhomKhachHang(tx, ctx, params.ma ?? null, input),
        )
        if (out instanceof Response) return out
        const khach = await collection('Khach_hang')
        return HttpResponse.json<ItemResponse<NhomKhachHang>>(
          {
            data: {
              maNhom: out.result.maNhom,
              tenNhom: out.result.tenNhom,
              moTa: out.result.moTa,
              soKhachHang: khach.filter((k) => k.maNhom === out.result.maNhom).length,
            },
          },
          { status: method === 'post' ? 201 : 200 },
        )
      },
    ),
  ),
]
