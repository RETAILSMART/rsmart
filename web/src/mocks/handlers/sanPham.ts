import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import {
  type ApiErrorBody,
  type ItemResponse,
  type LichSuGiaDong,
  type ListResponse,
  type LocHanDung,
  type LocTonKho,
  type LoHangChiTiet,
  type OrderDirection,
  SAN_PHAM_ORDER_BY,
  type SanPhamChiTiet,
  type SanPhamListItem,
  type SanPhamListMeta,
  type SanPhamOrderBy,
  type TheKhoDong,
} from '../../api/types.ts'
import { compareDecimal, isPositiveDecimal } from '../../domain/decimal.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { compareFefo, isLotSellable, sellableLotsFefo } from '../../domain/fefo.ts'
import { lineAmount } from '../../domain/money.ts'
import { matchesQuery } from '../../domain/text.ts'
import { type CatalogContext, loadCatalog, toListItem } from '../catalog.ts'
import { collection } from '../db.ts'
import {
  apiPath,
  authorize,
  badRequest,
  errorResponse,
  isParamError,
  parseEnumParam,
  parseListParams,
  serverToday,
  simulateLatency,
} from './http.ts'

type Item = SanPhamListItem

const searchText = (sp: CatalogContext['sanPham'][number]) =>
  [
    sp.tenSanPham,
    sp.maSKU,
    sp.maVach,
    ...sp.maSKUCu,
    ...sp.maVachPhu,
    ...(sp.maPLU ? [sp.maPLU] : []),
    ...sp.donViQuyDoi.map((d) => d.maVach),
  ].join(' ')

const viCollator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

/** So sánh theo cột; giá trị rỗng (null) luôn xếp cuối, bất kể chiều sắp xếp. */
function comparator(orderBy: SanPhamOrderBy, direction: OrderDirection) {
  const sign = direction === 'asc' ? 1 : -1
  const byCode = (a: Item, b: Item) => a.maSKU.localeCompare(b.maSKU)
  const primary = (a: Item, b: Item): number => {
    switch (orderBy) {
      case 'maSKU':
        return a.maSKU.localeCompare(b.maSKU)
      case 'tenSanPham':
        return viCollator.compare(a.tenSanPham, b.tenSanPham)
      case 'giaBan':
        return a.giaBan - b.giaBan
      case 'soLuongTon':
        return compareDecimal(a.soLuongTon, b.soLuongTon)
      case 'soLuongCoTheBan':
        return compareDecimal(a.soLuongCoTheBan, b.soLuongCoTheBan)
      case 'hsdGanNhat':
        return (a.hsdGanNhat ?? '').localeCompare(b.hsdGanNhat ?? '')
    }
  }
  return (a: Item, b: Item) => {
    if (orderBy === 'hsdGanNhat' && (a.hsdGanNhat === null) !== (b.hsdGanNhat === null)) {
      return a.hsdGanNhat === null ? 1 : -1
    }
    return sign * primary(a, b) || byCode(a, b)
  }
}

export const sanPhamHandlers = [
  http.get<PathParams, DefaultBodyType, ListResponse<Item, SanPhamListMeta> | ApiErrorBody>(
    apiPath('/san-pham'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const tonKho = parseEnumParam<LocTonKho>(search, 'tonKho', ['CON_HANG', 'HET_HANG'])
      const hanDung = parseEnumParam<LocHanDung>(search, 'hanDung', [
        'CO_LO_HET_HAN',
        'SAP_HET_HAN',
        'KHONG_THEO_DOI',
      ])
      const dangKinhDoanh = parseEnumParam(search, 'dangKinhDoanh', ['true', 'false'])
      const orderBy = parseEnumParam<SanPhamOrderBy>(search, 'orderBy', SAN_PHAM_ORDER_BY)
      const orderDirection = parseEnumParam<OrderDirection>(search, 'orderDirection', ['asc', 'desc'])
      if (isParamError(tonKho)) return badRequest(tonKho.error)
      if (isParamError(hanDung)) return badRequest(hanDung.error)
      if (isParamError(dangKinhDoanh)) return badRequest(dangKinhDoanh.error)
      if (isParamError(orderBy)) return badRequest(orderBy.error)
      if (isParamError(orderDirection)) return badRequest(orderDirection.error)

      const ctx = await loadCatalog(serverToday())
      const maDanhMuc = search.get('maDanhMuc') || undefined
      const maThuongHieu = search.get('maThuongHieu') || undefined
      if (maDanhMuc && !ctx.danhMucBy.has(maDanhMuc)) return badRequest(`Không có nhóm hàng ${maDanhMuc}`)
      if (maThuongHieu && !ctx.thuongHieuBy.has(maThuongHieu)) {
        return badRequest(`Không có thương hiệu ${maThuongHieu}`)
      }
      const inCategory = maDanhMuc ? ctx.danhMucDescendants(maDanhMuc) : null
      const q = (search.get('q') ?? '').trim()
      const withCost = session.can('GIA_VON_XEM')
      const expiryRules = {
        soNgayCanhBaoHetHan: ctx.cauHinh.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD,
      }

      const items = ctx.sanPham
        .filter(
          (sp) =>
            (!inCategory || inCategory.has(sp.maDanhMuc)) &&
            (!maThuongHieu || sp.maThuongHieu === maThuongHieu) &&
            (dangKinhDoanh === undefined || String(sp.dangKinhDoanh) === dangKinhDoanh) &&
            (!q || matchesQuery(searchText(sp), q)),
        )
        .map((sp) => toListItem(ctx, sp, withCost))
        .filter((it) => {
          if (tonKho === 'CON_HANG' && !isPositiveDecimal(it.soLuongCoTheBan)) return false
          if (tonKho === 'HET_HANG' && isPositiveDecimal(it.soLuongCoTheBan)) return false
          if (hanDung === 'CO_LO_HET_HAN' && it.soLoHetHanConTon === 0) return false
          if (hanDung === 'KHONG_THEO_DOI' && it.theoDoiHanSuDung) return false
          if (hanDung === 'SAP_HET_HAN') {
            const soonest = it.hsdGanNhat
            const rules = expiryRulesForSku(expiryRules, it.soNgayCanhBaoHSD)
            if (!soonest || expiryStatus(soonest, ctx.today, rules) !== 'SAP_HET_HAN') return false
          }
          return true
        })
        .sort(comparator(orderBy ?? 'maSKU', orderDirection ?? 'asc'))

      const tongHop: SanPhamListMeta['tongHop'] = {
        giaTriTonTheoGiaBan: items.reduce((s, it) => s + lineAmount(it.soLuongTon, it.giaBan), 0),
        soHetHang: items.filter((it) => !isPositiveDecimal(it.soLuongCoTheBan)).length,
        soCoLoHetHan: items.filter((it) => it.soLoHetHanConTon > 0).length,
        coDuLieuMoPhong: items.some((it) => it.loaiDuLieu === 'MO_PHONG'),
      }
      if (withCost) {
        tongHop.giaTriTonTheoGiaVon = items.reduce(
          (s, it) => s + lineAmount(it.soLuongTon, it.giaVonBinhQuan ?? 0),
          0,
        )
      }

      return HttpResponse.json<ListResponse<Item, SanPhamListMeta>>({
        data: items.slice(page.currentItem, page.currentItem + page.pageSize),
        meta: { total: items.length, pageSize: page.pageSize, currentItem: page.currentItem, tongHop },
      })
    },
  ),

  http.get<{ maSKU: string }, DefaultBodyType, ItemResponse<SanPhamChiTiet> | ApiErrorBody>(
    apiPath('/san-pham/:maSKU'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const ctx = await loadCatalog(serverToday())
      const sp = ctx.sanPham.find((s) => s.maSKU === params.maSKU)
      if (!sp) return errorResponse(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không tìm thấy hàng hóa ${params.maSKU}`)
      const withCost = session.can('GIA_VON_XEM')
      const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
      const lots = ctx.lotsBy.get(sp.maSKU) ?? []
      const fefoOrder = new Map(sellableLotsFefo(lots, ctx.today, rules).map((l, i) => [l.maLoHang, i + 1]))
      const ton = ctx.tonBy.get(sp.maSKU)
      const base = toListItem(ctx, sp, withCost)
      const lo: LoHangChiTiet[] = [...lots].sort(compareFefo).map((l) => {
        const row: LoHangChiTiet = {
          maLoHang: l.maLoHang,
          maNhaCungCap: l.maNhaCungCap,
          tenNhaCungCap: l.maNhaCungCap ? (ctx.nccBy.get(l.maNhaCungCap) ?? null) : null,
          ngayNhap: l.ngayNhap,
          ngaySanXuat: l.ngaySanXuat,
          hanSuDung: l.hanSuDung,
          soLuongNhap: l.soLuongNhap,
          soLuongTon: l.soLuongTon,
          trangThai: l.trangThai,
          banDuoc: isLotSellable(l, ctx.today, rules),
          thuTuFefo: fefoOrder.get(l.maLoHang) ?? null,
          loaiDuLieu: l.loaiDuLieu,
        }
        if (withCost) row.giaNhap = l.giaNhap
        return row
      })
      const data: SanPhamChiTiet = {
        ...base,
        tonKho: {
          soLuongTon: ton?.soLuongTon ?? '0',
          soLuongDaGiuCho: ton?.soLuongDaGiuCho ?? '0',
          soLuongDatHangChoNhap: ton?.soLuongDatHangChoNhap ?? '0',
          soLuongCoTheBan: base.soLuongCoTheBan,
          mucTonToiThieu: ton?.mucTonToiThieu ?? null,
          mucTonToiDa: ton?.mucTonToiDa ?? null,
        },
        lo,
      }
      if (withCost) data.giaVonThamKhao = sp.giaVonThamKhao
      return HttpResponse.json<ItemResponse<SanPhamChiTiet>>({ data })
    },
  ),

  http.get<{ maSKU: string }, DefaultBodyType, ListResponse<TheKhoDong> | ApiErrorBody>(
    apiPath('/san-pham/:maSKU/the-kho'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const page = parseListParams(new URL(request.url).searchParams)
      if ('error' in page) return badRequest(page.error)
      const [sanPham, theKho] = await Promise.all([collection('San_pham'), collection('The_kho')])
      if (!sanPham.some((s) => s.maSKU === params.maSKU)) {
        return errorResponse(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không tìm thấy hàng hóa ${params.maSKU}`)
      }
      const withCost = session.can('GIA_VON_XEM')
      const rows = theKho.filter((t) => t.maSKU === params.maSKU).sort((a, b) => b.thuTu - a.thuTu)
      const data = rows.slice(page.currentItem, page.currentItem + page.pageSize).map((t): TheKhoDong => {
        const row: TheKhoDong = {
          thuTu: t.thuTu,
          maLoHang: t.maLoHang,
          loaiGiaoDich: t.loaiGiaoDich,
          maChungTu: t.maChungTu,
          soLuongThayDoi: t.soLuongThayDoi,
          tonSauGiaoDich: t.tonSauGiaoDich,
          thoiDiem: t.thoiDiem,
          ngayNghiepVu: t.ngayNghiepVu,
          nguoiThucHien: t.nguoiThucHien,
        }
        if (withCost) {
          row.giaVonDonVi = t.giaVonDonVi
          row.giaTriThayDoi = t.giaTriThayDoi
        }
        return row
      })
      return HttpResponse.json<ListResponse<TheKhoDong>>({
        data,
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem },
      })
    },
  ),

  http.get<{ maSKU: string }, DefaultBodyType, ListResponse<LichSuGiaDong> | ApiErrorBody>(
    apiPath('/san-pham/:maSKU/lich-su-gia'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const page = parseListParams(new URL(request.url).searchParams)
      if ('error' in page) return badRequest(page.error)
      const [sanPham, lichSu, donVi] = await Promise.all([
        collection('San_pham'),
        collection('Lich_su_gia'),
        collection('Don_vi_tinh'),
      ])
      if (!sanPham.some((s) => s.maSKU === params.maSKU)) {
        return errorResponse(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không tìm thấy hàng hóa ${params.maSKU}`)
      }
      const tenDonVi = new Map(donVi.map((d) => [d.maDonVi, d.tenDonVi]))
      const rows = lichSu
        .filter((r) => r.maSKU === params.maSKU)
        .sort((a, b) => b.hieuLucTu.localeCompare(a.hieuLucTu) || a.maDonVi.localeCompare(b.maDonVi))
      const data = rows
        .slice(page.currentItem, page.currentItem + page.pageSize)
        .map(({ _id, maSKU, ...r }): LichSuGiaDong => {
          void _id
          void maSKU
          return { ...r, tenDonVi: tenDonVi.get(r.maDonVi) ?? r.maDonVi }
        })
      return HttpResponse.json<ListResponse<LichSuGiaDong>>({
        data,
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem },
      })
    },
  ),
]
