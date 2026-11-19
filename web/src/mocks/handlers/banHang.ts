import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import {
  type ApiErrorBody,
  type CaLamViec,
  type HoaDon,
  type HoaDonListMeta,
  type HoaDonTomTat,
  type ItemResponse,
  type ListResponse,
  PHUONG_THUC_THANH_TOAN,
  type PhuongThucThanhToan,
  type TraHang,
  type PosHangHayBan,
} from '../../api/types.ts'
import { addDays, isValidLocalDate } from '../../domain/date.ts'
import { addDecimal } from '../../domain/decimal.ts'
import { collection, find, groupSum } from '../db.ts'
import { loadEnvelope } from '../extraData.ts'
import type { CaLamViecRecord, HoaDonRecord, TraHangRecord } from '../records.ts'
import {
  cancelHoaDon,
  closeShift,
  createHoaDon,
  createTraHang,
  openShift,
  phamViBan,
  phamViHuyHoaDon,
  phamViKetCa,
  phamViMoCa,
  phamViTraHang,
} from '../services/banHang.ts'
import { passwordHasher } from '../services/password.ts'
import { createThrottle } from '../services/throttle.ts'
import { parseHoaDonBody, parseKetCa, parseMoCa, parseTraHangBody } from './bodies.ts'
import {
  type MockSession,
  apiPath,
  authorize,
  badRequest,
  clientIp,
  errorResponse,
  isParamError,
  parseEnumParam,
  parseListParams,
  readJsonBody,
  requiresApproverPassword,
  runWrite,
  serverToday,
  simulateLatency,
} from './http.ts'

/** Sai mật khẩu người duyệt 5 lần / 15 phút (theo người duyệt + IP) → tạm khóa xác thực (chống dò mật khẩu). */
const approverThrottle = createThrottle()
export const resetApproverThrottleForTest = () => approverThrottle.reset()

/**
 * Người duyệt kết ca nhập mật khẩu của mình tại quầy (Phase 5 · B4). Chỉ kiểm khi người đó có quyền duyệt và đang
 * hoạt động (thiếu quyền → dịch vụ báo NGUOI_DUYET_KHONG_HOP_LE như cũ). Bản demo không có mật khẩu → coi như đã xác thực.
 * Trả true/false (đã xác thực chưa) hoặc Response lỗi (sai mật khẩu / tạm khóa).
 */
async function verifyApprover(
  request: Request,
  maNguoiDuyet: string | null,
  matKhau: string | null,
): Promise<boolean | Response> {
  if (!requiresApproverPassword()) return true
  if (!maNguoiDuyet) return false
  const [[user], roles] = await Promise.all([
    find('Nguoi_dung', { maNguoiDung: maNguoiDuyet }),
    collection('Vai_tro'),
  ])
  const coQuyen = roles.find((r) => r.maVaiTro === user?.maVaiTro)?.quyen.includes('KET_CA_DUYET')
  if (!user || user.trangThai !== 'HOAT_DONG' || !coQuyen || !matKhau) return false
  const key = `${maNguoiDuyet}|${clientIp(request) ?? '?'}`
  const phut = approverThrottle.lockedMinutes(key)
  if (phut)
    return errorResponse(
      429,
      'XAC_THUC_TAM_KHOA',
      `Nhập sai mật khẩu người duyệt quá nhiều lần — thử lại sau ${phut} phút.`,
    )
  const ok = user.matKhauHash !== null && (await passwordHasher().verify(user.matKhauHash, matKhau))
  if (!ok) {
    approverThrottle.fail(key)
    return errorResponse(403, 'SAI_MAT_KHAU_NGUOI_DUYET', 'Mật khẩu người duyệt không đúng.')
  }
  approverThrottle.success(key)
  return true
}

async function names() {
  return new Map((await collection('Nguoi_dung')).map((u) => [u.maNguoiDung, u.hoTen]))
}

async function shiftView(ca: CaLamViecRecord): Promise<CaLamViec> {
  const [hoaDon, traHang, ten] = await Promise.all([
    find('Hoa_don', { maCa: ca.maCa }),
    find('Tra_hang', { maCa: ca.maCa }),
    names(),
  ])
  const mine = hoaDon.filter((h) => h.trangThai === 'HOAN_THANH')
  const theoPhuongThuc = Object.fromEntries(PHUONG_THUC_THANH_TOAN.map((p) => [p, 0])) as Record<
    PhuongThucThanhToan,
    number
  >
  for (const h of mine) for (const t of h.thanhToan) theoPhuongThuc[t.phuongThuc] += t.soTien
  const returns = traHang.filter((t) => t.trangThai === 'HOAN_THANH')
  return {
    maCa: ca.maCa,
    maNguoiDung: ca.maNguoiDung,
    tenNguoiDung: ten.get(ca.maNguoiDung) ?? ca.maNguoiDung,
    thoiDiemMo: ca.thoiDiemMo,
    thoiDiemDong: ca.thoiDiemDong,
    tienDauCa: ca.tienDauCa,
    tienMatThuTrongCa: ca.tienMatThuTrongCa,
    tienMatChiTrongCa: ca.tienMatChiTrongCa,
    tienCuoiCaDuKien: ca.tienCuoiCaDuKien ?? ca.tienDauCa + ca.tienMatThuTrongCa - ca.tienMatChiTrongCa,
    tienCuoiCaThucTe: ca.tienCuoiCaThucTe,
    chenhLech: ca.chenhLech,
    trangThai: ca.trangThai,
    nguoiDuyet: ca.nguoiDuyet,
    ghiChu: ca.ghiChu,
    soHoaDon: mine.length,
    doanhThu: mine.reduce((s, h) => s + h.tongThanhToan, 0),
    theoPhuongThuc,
    soPhieuTra: returns.length,
    tienHoan: returns.reduce((s, t) => s + t.tongTienHoan, 0),
  }
}

/** Tên khách của các mã cần hiển thị (khách hàng lớn dần — không tải cả danh sách). */
async function customerNames(codes: ReadonlyArray<string | null>) {
  const wanted = [...new Set(codes.filter((c): c is string => c !== null))]
  const rows = wanted.length ? await find('Khach_hang', { maKhachHang: wanted }) : []
  return new Map(rows.map((k) => [k.maKhachHang, k.tenKhachHang]))
}

function hoaDonSummary(
  h: HoaDonRecord,
  ten: Map<string, string>,
  traHang: readonly TraHangRecord[],
  khach: Map<string, string>,
): HoaDonTomTat {
  return {
    maHoaDon: h.maHoaDon,
    thoiDiemBan: h.thoiDiemBan,
    ngayNghiepVu: h.ngayNghiepVu,
    maCa: h.maCa,
    maNguoiBan: h.maNguoiBan,
    tenNguoiBan: ten.get(h.maNguoiBan) ?? h.maNguoiBan,
    maKhachHang: h.maKhachHang,
    tenKhachHang: h.maKhachHang ? (khach.get(h.maKhachHang) ?? h.maKhachHang) : 'Khách lẻ',
    soDong: h.chiTiet.length,
    tongTienHang: h.tongTienHang,
    giamGiaHoaDon: h.giamGiaHoaDon,
    tongThanhToan: h.tongThanhToan,
    phuongThuc: [...new Set(h.thanhToan.map((t) => t.phuongThuc))],
    trangThai: h.trangThai,
    coTraHang: traHang.some((t) => t.maHoaDonGoc === h.maHoaDon && t.trangThai === 'HOAN_THANH'),
    banOffline: h.banOffline,
    maDatHang: h.maDatHang ?? null,
    tienCocTru: h.tienCocTru ?? 0,
  }
}

async function hoaDonDetail(h: HoaDonRecord, session: MockSession): Promise<HoaDon> {
  const lotCodes = [...new Set(h.chiTiet.flatMap((l) => l.lo.map((x) => x.maLoHang)))]
  const [ten, traHang, donVi, lots, khach, kmList] = await Promise.all([
    names(),
    find('Tra_hang', { maHoaDonGoc: h.maHoaDon }),
    collection('Don_vi_tinh'),
    lotCodes.length ? find('Lo_hang', { maLoHang: lotCodes }) : Promise.resolve([]),
    customerNames([h.maKhachHang]),
    collection('Khuyen_mai'),
  ])
  const km = new Map(kmList.map((k) => [k.maKhuyenMai, k]))
  const withName = (xs: Array<{ maKhuyenMai: string; soTienGiam: number }>) =>
    xs.map((x) => ({ ...x, tenKhuyenMai: km.get(x.maKhuyenMai)?.tenKhuyenMai ?? x.maKhuyenMai }))
  const tenDonVi = new Map(donVi.map((d) => [d.maDonVi, d.tenDonVi]))
  const hsd = new Map(lots.map((l) => [l.maLoHang, l.hanSuDung]))
  const mine = traHang.filter((t) => t.maHoaDonGoc === h.maHoaDon && t.trangThai === 'HOAN_THANH')
  const withCost = session.can('GIA_VON_XEM')
  return {
    ...hoaDonSummary(h, ten, traHang, khach),
    khuyenMaiHoaDon: withName(h.khuyenMaiHoaDon),
    chiTiet: h.chiTiet.map((l) => {
      const returned = mine.flatMap((t) => t.chiTiet.filter((x) => x.dongHoaDonGoc === l.dong))
      const row: HoaDon['chiTiet'][number] = {
        dong: l.dong,
        maSKU: l.maSKU,
        tenSanPham: l.tenSanPham,
        maDonVi: l.maDonVi,
        tenDonVi: tenDonVi.get(l.maDonVi) ?? l.maDonVi,
        heSoQuyDoi: l.heSoQuyDoi,
        soLuong: l.soLuong,
        soLuongQuyDoi: l.soLuongQuyDoi,
        donGia: l.donGia,
        giamGiaDong: l.giamGiaDong,
        khuyenMai: withName(l.khuyenMai),
        laHangTang: l.laHangTang,
        giamGiaHoaDonPhanBo: l.giamGiaHoaDonPhanBo,
        thanhTien: l.thanhTien,
        lo: l.lo.map((x) => ({ ...x, hanSuDung: hsd.get(x.maLoHang) ?? null })),
        soLuongDaTra: returned.reduce((s, x) => addDecimal(s, x.soLuong), '0'),
        daHoan: returned.reduce((s, x) => s + x.thanhTienHoan, 0),
      }
      if (withCost) row.giaVonDonVi = l.giaVonDonVi
      return row
    }),
    thanhToan: h.thanhToan,
    tienKhachDua: h.tienKhachDua,
    tienThua: h.tienThua,
    lyDoHuy: h.lyDoHuy,
    ghiChu: h.ghiChu,
    traHang: mine.map((t) => ({
      maTraHang: t.maTraHang,
      thoiDiem: t.thoiDiem,
      tongTienHoan: t.tongTienHoan,
    })),
  }
}

async function loadTraHangRef() {
  const [ten, sp, donVi] = await Promise.all([names(), collection('San_pham'), collection('Don_vi_tinh')])
  return {
    ten,
    tenSp: new Map(sp.map((s) => [s.maSKU, s.tenSanPham])),
    tenDonVi: new Map(donVi.map((d) => [d.maDonVi, d.tenDonVi])),
  }
}

/** `ref`: nạp sẵn một lần cho cả trang danh sách (tránh đọc lại hàng hóa / đơn vị cho từng phiếu). */
async function traHangView(
  t: TraHangRecord,
  ref?: Awaited<ReturnType<typeof loadTraHangRef>>,
): Promise<TraHang> {
  const { ten, tenSp, tenDonVi } = ref ?? (await loadTraHangRef())
  return {
    maTraHang: t.maTraHang,
    maHoaDonGoc: t.maHoaDonGoc,
    maCa: t.maCa,
    thoiDiem: t.thoiDiem,
    ngayNghiepVu: t.ngayNghiepVu,
    nguoiTao: t.nguoiTao,
    tenNguoiTao: ten.get(t.nguoiTao) ?? t.nguoiTao,
    tongTienHoan: t.tongTienHoan,
    phuongThucHoan: t.phuongThucHoan,
    trangThai: t.trangThai,
    ghiChu: t.ghiChu,
    chiTiet: t.chiTiet.map((l) => ({
      dong: l.dong,
      maSKU: l.maSKU,
      tenSanPham: tenSp.get(l.maSKU) ?? l.maSKU,
      tenDonVi: tenDonVi.get(l.maDonVi) ?? l.maDonVi,
      soLuong: l.soLuong,
      dongHoaDonGoc: l.dongHoaDonGoc,
      donGiaHoan: l.donGiaHoan,
      thanhTienHoan: l.thanhTienHoan,
      nhapLaiKho: l.nhapLaiKho,
      lo: l.lo,
    })),
  }
}

export const banHangHandlers = [
  // ===== Ca làm việc
  http.get<PathParams, DefaultBodyType, ItemResponse<CaLamViec | null> | ApiErrorBody>(
    apiPath('/ca-lam-viec/hien-tai'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KET_CA' })
      if (session instanceof Response) return session
      const [ca] = await find('Ca_lam_viec', {
        maNguoiDung: session.nguoiDung.maNguoiDung,
        trangThai: 'DANG_MO',
      })
      return HttpResponse.json<ItemResponse<CaLamViec | null>>({ data: ca ? await shiftView(ca) : null })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<CaLamViec> | ApiErrorBody>(
    apiPath('/ca-lam-viec/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'KET_CA' })
      if (session instanceof Response) return session
      const [ca] = await find('Ca_lam_viec', { maCa: params.ma })
      if (!ca) return errorResponse(404, 'KHONG_TIM_THAY_CA', `Không tìm thấy ca ${params.ma}`)
      if (ca.maNguoiDung !== session.nguoiDung.maNguoiDung && !session.can('KET_CA_DUYET')) {
        return errorResponse(403, 'KHONG_CO_QUYEN', 'Chỉ xem được ca của mình')
      }
      return HttpResponse.json<ItemResponse<CaLamViec>>({ data: await shiftView(ca) })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<CaLamViec> | ApiErrorBody>(
    apiPath('/ca-lam-viec'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseMoCa(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'KET_CA', phamViMoCa(), (tx, ctx) =>
        openShift(tx, ctx, input.tienDauCa, input.ghiChu),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CaLamViec>>(
        { data: await shiftView(out.result) },
        { status: 201 },
      )
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<CaLamViec> | ApiErrorBody>(
    apiPath('/ca-lam-viec/:ma/ket-ca'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseKetCa(body)
      if ('error' in input) return badRequest(input.error)
      const xacThuc = await verifyApprover(request, input.maNguoiDuyet, input.matKhauNguoiDuyet)
      if (xacThuc instanceof Response) return xacThuc
      const out = await runWrite(request, 'KET_CA', phamViKetCa(params.ma), (tx, ctx) =>
        closeShift(tx, ctx, params.ma, { ...input, nguoiDuyetDaXacThuc: xacThuc }),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CaLamViec>>({ data: await shiftView(out.result) })
    },
  ),
  /** Người có quyền duyệt chênh lệch kết ca (để chọn người duyệt). */
  http.get<
    PathParams,
    DefaultBodyType,
    ItemResponse<Array<{ maNguoiDung: string; hoTen: string }>> | ApiErrorBody
  >(apiPath('/nguoi-duyet-ket-ca'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'KET_CA' })
    if (session instanceof Response) return session
    const [users, roles] = await Promise.all([collection('Nguoi_dung'), collection('Vai_tro')])
    const ok = new Set(roles.filter((r) => r.quyen.includes('KET_CA_DUYET')).map((r) => r.maVaiTro))
    return HttpResponse.json({
      data: users
        .filter((u) => ok.has(u.maVaiTro))
        .map((u) => ({ maNguoiDung: u.maNguoiDung, hoTen: u.hoTen })),
    })
  }),

  // ===== Hóa đơn
  http.post<PathParams, DefaultBodyType, ItemResponse<HoaDon> | ApiErrorBody>(
    apiPath('/hoa-don'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseHoaDonBody(body)
      if ('error' in input) return badRequest(input.error)
      const out = await runWrite(request, 'BAN_HANG', phamViBan(input), (tx, ctx) =>
        createHoaDon(tx, ctx, input),
      )
      if (out instanceof Response) return out
      // Gửi lại cùng idempotencyKey → 200 kèm hóa đơn cũ; lần đầu → 201
      const detail = await hoaDonDetail(out.result.doc, out.session)
      if (out.result.canhBao.length) detail.canhBao = out.result.canhBao
      return HttpResponse.json<ItemResponse<HoaDon>>(
        { data: detail },
        { status: out.result.trung ? 200 : 201 },
      )
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<HoaDonTomTat, HoaDonListMeta> | ApiErrorBody>(
    apiPath('/hoa-don'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const trangThai = parseEnumParam(search, 'trangThai', ['HOAN_THANH', 'DA_HUY'])
      if (isParamError(trangThai)) return badRequest(trangThai.error)
      const phuongThuc = parseEnumParam(search, 'phuongThuc', PHUONG_THUC_THANH_TOAN)
      if (isParamError(phuongThuc)) return badRequest(phuongThuc.error)
      const tuNgay = search.get('tuNgay') || undefined
      const denNgay = search.get('denNgay') || undefined
      for (const d of [tuNgay, denNgay])
        if (d && !isValidLocalDate(d)) return badRequest(`Ngày không hợp lệ: ${d}`)
      const maNguoiBan = search.get('maNguoiBan') || undefined
      const maKhachHang = search.get('maKhachHang') || undefined
      const q = (search.get('q') ?? '').trim().toUpperCase()
      // Lọc ở MongoDB theo index (ngày, trạng thái, khách…) — hóa đơn lớn dần theo thời gian
      const [hoaDon, ten] = await Promise.all([
        find('Hoa_don', {
          ...(tuNgay || denNgay
            ? { ngayNghiepVu: { ...(tuNgay ? { gte: tuNgay } : {}), ...(denNgay ? { lte: denNgay } : {}) } }
            : {}),
          ...(trangThai ? { trangThai } : {}),
          ...(maNguoiBan ? { maNguoiBan } : {}),
          ...(maKhachHang ? { maKhachHang } : {}),
        }),
        names(),
      ])
      const rows = hoaDon
        .filter(
          (h) =>
            (!phuongThuc || h.thanhToan.some((t) => t.phuongThuc === phuongThuc)) &&
            (!q || h.maHoaDon.includes(q)),
        )
        .sort((a, b) => b.thoiDiemBan.localeCompare(a.thoiDiemBan) || b.maHoaDon.localeCompare(a.maHoaDon))
      const done = rows.filter((h) => h.trangThai === 'HOAN_THANH')
      const pageRows = rows.slice(page.currentItem, page.currentItem + page.pageSize)
      const [traHang, khach] = await Promise.all([
        pageRows.length
          ? find('Tra_hang', { maHoaDonGoc: pageRows.map((h) => h.maHoaDon) })
          : Promise.resolve([]),
        customerNames(pageRows.map((h) => h.maKhachHang)),
      ])
      return HttpResponse.json<ListResponse<HoaDonTomTat, HoaDonListMeta>>({
        data: pageRows.map((h) => hoaDonSummary(h, ten, traHang, khach)),
        meta: {
          total: rows.length,
          pageSize: page.pageSize,
          currentItem: page.currentItem,
          tongHop: {
            soHoaDon: done.length,
            doanhThu: done.reduce((s, h) => s + h.tongThanhToan, 0),
            giamGia: done.reduce(
              (s, h) => s + h.giamGiaHoaDon + h.chiTiet.reduce((x, l) => x + l.giamGiaDong, 0),
              0,
            ),
          },
        },
      })
    },
  ),
  // Lưới chọn hàng nhanh trên POS: hàng bán nhiều nhất 30 ngày (sổ kho, đọc theo index); < 10 mặt hàng → dự báo AI-01
  http.get<PathParams, DefaultBodyType, ItemResponse<PosHangHayBan> | ApiErrorBody>(
    apiPath('/pos/hang-hay-ban'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const SO_NGAY = 30
      const TOI_DA = 48
      const den = serverToday()
      const rows = await groupSum(
        'The_kho',
        { ngayNghiepVu: { gte: addDays(den, -SO_NGAY), lte: den }, loaiGiaoDich: ['BAN_HANG'] },
        ['maSKU'],
        ['soLuongThayDoi'],
      )
      const sold = rows
        .map((r) => ({ maSKU: String(r.key.maSKU), sl: -Number(r.sums.soLuongThayDoi) }))
        .filter((r) => r.sl > 0)
        .sort((a, b) => b.sl - a.sl || a.maSKU.localeCompare(b.maSKU))
      if (sold.length >= 10)
        return HttpResponse.json<ItemResponse<PosHangHayBan>>({
          data: { nguon: 'HOA_DON', soNgay: SO_NGAY, maSKU: sold.slice(0, TOI_DA).map((r) => r.maSKU) },
        })
      const [env, sanPham] = await Promise.all([loadEnvelope('AI-01'), collection('San_pham')])
      // envelope cũ còn mã cũ (SP_201) → đổi sang mã rsmart; chỉ gợi ý hàng thường đang kinh doanh
      const maMoi = new Map<string, string>()
      for (const sp of sanPham)
        if (sp.dangKinhDoanh && sp.loaiHang === 'HANG_HOA')
          for (const k of [sp.maSKU, ...sp.maSKUCu]) maMoi.set(k, sp.maSKU)
      const byForecast = new Map<string, number>()
      for (const r of (env?.records ?? []) as Array<{
        sku?: string
        horizon?: number
        expectedUnits?: number
      }>) {
        const m = r.sku ? maMoi.get(r.sku) : undefined
        if (m && r.horizon === 1 && typeof r.expectedUnits === 'number')
          byForecast.set(m, (byForecast.get(m) ?? 0) + r.expectedUnits)
      }
      const goiY = [...byForecast.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([sku]) => sku)
      const ds = [...new Set([...sold.map((r) => r.maSKU), ...goiY])].slice(0, TOI_DA)
      return HttpResponse.json<ItemResponse<PosHangHayBan>>({
        data: {
          nguon: ds.length ? (sold.length ? 'HOA_DON' : 'DU_BAO') : 'TRONG',
          soNgay: SO_NGAY,
          maSKU: ds,
        },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<HoaDon> | ApiErrorBody>(
    apiPath('/hoa-don/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAN_HANG' })
      if (session instanceof Response) return session
      const [h] = await find('Hoa_don', { maHoaDon: params.ma })
      if (!h) return errorResponse(404, 'KHONG_TIM_THAY_HOA_DON', `Không tìm thấy hóa đơn ${params.ma}`)
      return HttpResponse.json<ItemResponse<HoaDon>>({ data: await hoaDonDetail(h, session) })
    },
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<HoaDon> | ApiErrorBody>(
    apiPath('/hoa-don/:ma/huy'),
    async ({ request, params }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body || typeof body.lyDo !== 'string') return badRequest('Thiếu "lyDo"')
      const lyDo = body.lyDo
      // Mã khách của hóa đơn không bao giờ đổi → đọc trước để giao dịch chỉ nạp đúng khách đó
      const [goc] = await find('Hoa_don', { maHoaDon: params.ma })
      const out = await runWrite(
        request,
        'HOA_DON_HUY',
        phamViHuyHoaDon(params.ma, goc?.maKhachHang ?? null, goc?.maDatHang ?? null),
        (tx, ctx) => cancelHoaDon(tx, ctx, params.ma, lyDo),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<HoaDon>>({ data: await hoaDonDetail(out.result, out.session) })
    },
  ),

  // ===== Trả hàng
  http.post<PathParams, DefaultBodyType, ItemResponse<TraHang> | ApiErrorBody>(
    apiPath('/tra-hang'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (!body) return badRequest('Body phải là JSON object')
      const input = parseTraHangBody(body)
      if ('error' in input) return badRequest(input.error)
      const [goc] = await find('Hoa_don', { maHoaDon: input.maHoaDonGoc })
      const out = await runWrite(
        request,
        'TRA_HANG',
        phamViTraHang(input, goc?.maKhachHang ?? null),
        (tx, ctx) => createTraHang(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<TraHang>>(
        { data: await traHangView(out.result.doc) },
        { status: out.result.trung ? 200 : 201 },
      )
    },
  ),
  http.get<PathParams, DefaultBodyType, ListResponse<TraHang> | ApiErrorBody>(
    apiPath('/tra-hang'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'TRA_HANG' })
      if (session instanceof Response) return session
      const search = new URL(request.url).searchParams
      const page = parseListParams(search)
      if ('error' in page) return badRequest(page.error)
      const q = (search.get('q') ?? '').trim().toUpperCase()
      const rows = (await collection('Tra_hang'))
        .filter((t) => !q || t.maTraHang.includes(q) || (t.maHoaDonGoc ?? '').includes(q))
        .sort((a, b) => b.thoiDiem.localeCompare(a.thoiDiem))
      const ref = await loadTraHangRef()
      const data = await Promise.all(
        rows.slice(page.currentItem, page.currentItem + page.pageSize).map((t) => traHangView(t, ref)),
      )
      return HttpResponse.json<ListResponse<TraHang>>({
        data,
        meta: { total: rows.length, pageSize: page.pageSize, currentItem: page.currentItem },
      })
    },
  ),
  http.get<{ ma: string }, DefaultBodyType, ItemResponse<TraHang> | ApiErrorBody>(
    apiPath('/tra-hang/:ma'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'TRA_HANG' })
      if (session instanceof Response) return session
      const [t] = await find('Tra_hang', { maTraHang: params.ma })
      if (!t) return errorResponse(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu trả ${params.ma}`)
      return HttpResponse.json<ItemResponse<TraHang>>({ data: await traHangView(t) })
    },
  ),
]
