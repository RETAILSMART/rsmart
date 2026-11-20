/**
 * Báo cáo & Tổng quan (plan.md 2.18–2.19, CLAUDE.md §6.6) — hàm thuần trên dữ liệu đọc (backend Phase 5 port lại thành
 * aggregation MongoDB). Quy ước:
 * - Doanh thu = khách trả của hóa đơn HOÀN THÀNH (đã trừ giảm giá & KM), theo ngày nghiệp vụ giờ VN.
 * - Doanh thu thuần = doanh thu − tiền hoàn trả hàng. Giá vốn = SL quy đổi × giá vốn BQ lúc bán (dòng hóa đơn);
 *   hàng khách trả trừ lại giá vốn của dòng gốc. Lãi gộp = doanh thu thuần − giá vốn.
 * - Ngày TRƯỚC ngày khởi tạo hệ thống chỉ có số liệu MÔ PHỎNG (lịch sử bán theo ngày × SKU, không phải hóa đơn):
 *   không có số đơn, giá vốn tính theo giá vốn tham khảo hiện tại. Mọi dòng có phần mô phỏng mang cờ.
 * - KPI hôm nay, Cuối ngày, Xuất nhập tồn chỉ dùng giao dịch thật → Tổng quan luôn khớp Cuối ngày (DoD UI-4).
 * - Xuất nhập tồn lấy từ sổ kho The_kho (nguồn sự thật tồn kho, INV-07): tồn cuối kỳ = Σ bút toán tới hết kỳ — cộng theo
 *   nhóm (`groupSum`), không tải từng bút toán.
 * - Phase 5 · B5: hóa đơn / phiếu trả / sổ quỹ chỉ nạp trong khoảng báo cáo (handlers/baoCao.ts › loadReportData).
 */
import type {
  BaoCaoBanHang,
  BaoCaoBanHangDong,
  BaoCaoHangHoaDong,
  BaoCaoHanSuDung,
  CuoiNgay,
  DoanhThuNgay,
  KpiNgay,
  LoaiGiaoDichKho,
  NhomThuChi,
  PhuongThucThanhToan,
  TongQuan,
  XuatNhapTonDong,
} from '../../api/types.ts'
import { addDays, diffDays } from '../../domain/date.ts'
import {
  addDecimal,
  compareDecimal,
  isPositiveDecimal,
  isZeroDecimal,
  subDecimal,
} from '../../domain/decimal.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { availableQuantity, compareFefo, isLotExpired, isLotSellable } from '../../domain/fefo.ts'
import { lineAmount } from '../../domain/money.ts'
import type { GroupRow, ScopeFilter } from '../db.ts'
import type { SalesHistory } from '../extraData.ts'
import type {
  CaLamViecRecord,
  CauHinhRecord,
  DanhMucRecord,
  DonViTinhRecord,
  HoaDonRecord,
  LoHangRecord,
  NguoiDungRecord,
  SanPhamRecord,
  SoQuyRecord,
  TonKhoRecord,
  TraHangRecord,
} from '../records.ts'

export interface ReportData {
  today: string
  cauHinh: CauHinhRecord
  sanPham: readonly SanPhamRecord[]
  danhMuc: readonly DanhMucRecord[]
  donVi: readonly DonViTinhRecord[]
  tonKho: readonly TonKhoRecord[]
  loHang: readonly LoHangRecord[]
  /** Hóa đơn / phiếu trả / sổ quỹ TRONG KHOẢNG báo cáo (+ hóa đơn gốc của phiếu trả) — không phải toàn bộ (Phase 5 · B5). */
  hoaDon: readonly HoaDonRecord[]
  traHang: readonly TraHangRecord[]
  soQuy: readonly SoQuyRecord[]
  caLamViec: readonly CaLamViecRecord[]
  nguoiDung: readonly NguoiDungRecord[]
  lichSu: SalesHistory | null
  /** Doanh thu hóa đơn hoàn thành theo ngày, cộng sẵn (Tổng quan 30 ngày) — vắng thì cộng từ `hoaDon`. */
  doanhThuNgay?: ReadonlyMap<string, number>
}

const PT: readonly PhuongThucThanhToan[] = ['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU']

function index(d: ReportData) {
  const product = new Map(d.sanPham.map((s) => [s.maSKU, s]))
  const unitName = new Map(d.donVi.map((u) => [u.maDonVi, u.tenDonVi]))
  const users = new Map(d.nguoiDung.map((u) => [u.maNguoiDung, u.hoTen]))
  const done = d.hoaDon.filter((h) => h.trangThai === 'HOAN_THANH')
  const returns = d.traHang.filter((t) => t.trangThai === 'HOAN_THANH')
  const invoiceBy = new Map(d.hoaDon.map((h) => [h.maHoaDon, h]))
  const history = new Map((d.lichSu?.ngay ?? []).map((x) => [x.ngay, x.dong]))
  return { product, unitName, users, done, returns, invoiceBy, history }
}

/** Giá vốn của phần hàng khách trả = SL trả quy đổi × giá vốn của dòng hóa đơn gốc. */
function returnCost(t: TraHangRecord, invoiceBy: Map<string, HoaDonRecord>): number {
  const goc = t.maHoaDonGoc ? invoiceBy.get(t.maHoaDonGoc) : undefined
  return t.chiTiet.reduce((s, l) => {
    const line = goc?.chiTiet.find((x) => x.dong === l.dongHoaDonGoc)
    return s + (line ? lineAmount(l.soLuongQuyDoi, line.giaVonDonVi) : 0)
  }, 0)
}

const invoiceCost = (h: HoaDonRecord) =>
  h.chiTiet.reduce((s, l) => s + lineAmount(l.soLuongQuyDoi, l.giaVonDonVi), 0)

/** KPI một ngày — chỉ giao dịch thật. */
export function kpiNgay(d: ReportData, ngay: string, withProfit: boolean): KpiNgay {
  const ix = index(d)
  const inv = ix.done.filter((h) => h.ngayNghiepVu === ngay)
  const ret = ix.returns.filter((t) => t.ngayNghiepVu === ngay)
  const doanhThu = inv.reduce((s, h) => s + h.tongThanhToan, 0)
  const traHang = ret.reduce((s, t) => s + t.tongTienHoan, 0)
  const out: KpiNgay = { ngay, soDon: inv.length, doanhThu, traHang, doanhThuThuan: doanhThu - traHang }
  if (withProfit) {
    const cost =
      inv.reduce((s, h) => s + invoiceCost(h), 0) - ret.reduce((s, t) => s + returnCost(t, ix.invoiceBy), 0)
    out.laiGop = out.doanhThuThuan - cost
  }
  return out
}

/** Doanh thu theo ngày: trước ngày khởi tạo = lịch sử mô phỏng, từ ngày khởi tạo = hóa đơn thật. */
export function doanhThuTheoNgay(d: ReportData, tuNgay: string, denNgay: string): DoanhThuNgay[] {
  const ix = index(d)
  const init = d.cauHinh.ngayKhoiTao
  const out: DoanhThuNgay[] = []
  for (let n = tuNgay; n <= denNgay; n = addDays(n, 1)) {
    if (n < init) {
      const rows = ix.history.get(n)
      out.push({ ngay: n, doanhThu: rows ? rows.reduce((s, r) => s + r[2], 0) : 0, moPhong: true })
    } else {
      out.push({
        ngay: n,
        doanhThu:
          d.doanhThuNgay?.get(n) ??
          (d.doanhThuNgay
            ? 0
            : ix.done.filter((h) => h.ngayNghiepVu === n).reduce((s, h) => s + h.tongThanhToan, 0)),
        moPhong: false,
      })
    }
  }
  return out
}

interface SkuAgg {
  soLuong: string
  doanhThu: number
  giaVon: number
  moPhong: boolean
}

/** Bán theo SKU trong khoảng ngày (thật + mô phỏng trước ngày khởi tạo). Số lượng theo đơn vị cơ bản. */
export function banTheoSku(d: ReportData, tuNgay: string, denNgay: string): Map<string, SkuAgg> {
  const ix = index(d)
  const out = new Map<string, SkuAgg>()
  const add = (maSKU: string, soLuong: string, doanhThu: number, giaVon: number, moPhong: boolean) => {
    const cur = out.get(maSKU) ?? { soLuong: '0', doanhThu: 0, giaVon: 0, moPhong: false }
    out.set(maSKU, {
      soLuong: addDecimal(cur.soLuong, soLuong),
      doanhThu: cur.doanhThu + doanhThu,
      giaVon: cur.giaVon + giaVon,
      moPhong: cur.moPhong || moPhong,
    })
  }
  for (const h of ix.done) {
    if (h.ngayNghiepVu < tuNgay || h.ngayNghiepVu > denNgay) continue
    for (const l of h.chiTiet)
      add(
        l.maSKU,
        l.soLuongQuyDoi,
        l.thanhTien - l.giamGiaHoaDonPhanBo,
        lineAmount(l.soLuongQuyDoi, l.giaVonDonVi),
        false,
      )
  }
  for (const t of ix.returns) {
    if (t.ngayNghiepVu < tuNgay || t.ngayNghiepVu > denNgay) continue
    const goc = t.maHoaDonGoc ? ix.invoiceBy.get(t.maHoaDonGoc) : undefined
    for (const l of t.chiTiet) {
      const line = goc?.chiTiet.find((x) => x.dong === l.dongHoaDonGoc)
      add(
        l.maSKU,
        `-${l.soLuongQuyDoi}`,
        -l.thanhTienHoan,
        -(line ? lineAmount(l.soLuongQuyDoi, line.giaVonDonVi) : 0),
        false,
      )
    }
  }
  const init = d.cauHinh.ngayKhoiTao
  for (let n = tuNgay; n <= denNgay && n < init; n = addDays(n, 1)) {
    for (const [maSKU, q, doanhThu] of ix.history.get(n) ?? []) {
      const sp = ix.product.get(maSKU)
      add(maSKU, q, doanhThu, sp ? lineAmount(q, sp.giaVonThamKhao) : 0, true)
    }
  }
  return out
}

// ---------------------------------------------------------------- Tổng quan
export function tongQuan(d: ReportData, withProfit: boolean): Omit<TongQuan, 'ai' | 'khachHoiHetHang'> {
  const ix = index(d)
  const homQua = addDays(d.today, -1)
  const top = [...banTheoSku(d, addDays(d.today, -6), d.today)]
    .filter(([, v]) => compareDecimal(v.soLuong, '0') > 0)
    .sort(([, a], [, b]) => b.doanhThu - a.doanhThu)
    .slice(0, 10)
  const rules = {
    soNgayCanhBaoHetHan: d.cauHinh.tonKho.soNgayCanhBaoHetHan,
    soNgayNgungBanTruocHSD: d.cauHinh.tonKho.soNgayNgungBanTruocHSD,
  }
  const lotsBy = new Map<string, LoHangRecord[]>()
  for (const l of d.loHang) lotsBy.set(l.maSKU, [...(lotsBy.get(l.maSKU) ?? []), l])
  const ton = new Map(d.tonKho.map((t) => [t.maSKU, t]))
  const hetHang = d.sanPham.filter(
    (s) =>
      s.dangKinhDoanh &&
      s.loaiHang === 'HANG_HOA' &&
      isZeroDecimal(
        availableQuantity(
          lotsBy.get(s.maSKU) ?? [],
          ton.get(s.maSKU)?.soLuongDaGiuCho ?? '0',
          d.today,
          rules,
        ),
      ),
  )
  const sapHetHan = d.loHang
    .filter((l) => {
      const sp = ix.product.get(l.maSKU)
      return (
        isPositiveDecimal(l.soLuongTon) &&
        isLotSellable(l, d.today, rules) &&
        expiryStatus(l.hanSuDung, d.today, expiryRulesForSku(rules, sp?.soNgayCanhBaoHSD ?? null)) ===
          'SAP_HET_HAN'
      )
    })
    .sort(compareFefo)
  const hetHanChoHuy = d.loHang.filter(
    (l) => isPositiveDecimal(l.soLuongTon) && isLotExpired(l, d.today, rules),
  )
  return {
    homNay: kpiNgay(d, d.today, withProfit),
    homQua: kpiNgay(d, homQua, withProfit),
    doanhThu30Ngay: doanhThuTheoNgay(d, addDays(d.today, -29), d.today),
    top7Ngay: top.map(([maSKU, v]) => {
      const sp = ix.product.get(maSKU)
      return {
        maSKU,
        tenSanPham: sp?.tenSanPham ?? maSKU,
        soLuong: v.soLuong,
        tenDonVi: sp ? (ix.unitName.get(sp.maDonVi) ?? sp.maDonVi) : '',
        doanhThu: v.doanhThu,
      }
    }),
    top7NgayCoMoPhong: addDays(d.today, -6) < d.cauHinh.ngayKhoiTao && Boolean(d.lichSu),
    canhBao: {
      soHetHang: hetHang.length,
      hetHang: hetHang.slice(0, 5).map((s) => ({ maSKU: s.maSKU, tenSanPham: s.tenSanPham })),
      soLoSapHetHan: sapHetHan.length,
      sapHetHan: sapHetHan.slice(0, 5).map((l) => ({
        maLoHang: l.maLoHang,
        maSKU: l.maSKU,
        tenSanPham: ix.product.get(l.maSKU)?.tenSanPham ?? l.maSKU,
        hanSuDung: l.hanSuDung as string,
        soLuongTon: l.soLuongTon,
      })),
      soLoHetHanChoHuy: hetHanChoHuy.length,
    },
  }
}

// ---------------------------------------------------------------- Cuối ngày
export function cuoiNgay(d: ReportData, ngay: string, withProfit: boolean): CuoiNgay {
  const ix = index(d)
  const inv = ix.done.filter((h) => h.ngayNghiepVu === ngay)
  const theoPhuongThuc = Object.fromEntries(PT.map((p) => [p, 0])) as Record<PhuongThucThanhToan, number>
  for (const h of inv) for (const t of h.thanhToan) theoPhuongThuc[t.phuongThuc] += t.soTien
  const caIds = new Set([
    ...inv.map((h) => h.maCa).filter((x): x is string => Boolean(x)),
    ...d.caLamViec.filter((c) => c.thoiDiemMo.length && dayOf(c.thoiDiemMo) === ngay).map((c) => c.maCa),
  ])
  const byUser = new Map<string, { soHoaDon: number; doanhThu: number }>()
  for (const h of inv) {
    const cur = byUser.get(h.maNguoiBan) ?? { soHoaDon: 0, doanhThu: 0 }
    byUser.set(h.maNguoiBan, { soHoaDon: cur.soHoaDon + 1, doanhThu: cur.doanhThu + h.tongThanhToan })
  }
  const sku = banTheoSku(d, ngay, ngay)
  const thuChi = new Map<
    string,
    { nhomThuChi: NhomThuChi; loaiPhieu: 'THU' | 'CHI'; soPhieu: number; soTien: number }
  >()
  for (const q of d.soQuy) {
    if (q.ngayNghiepVu !== ngay || q.trangThai !== 'HOAN_THANH') continue
    const k = `${q.loaiPhieu}:${q.nhomThuChi}`
    const cur = thuChi.get(k) ?? { nhomThuChi: q.nhomThuChi, loaiPhieu: q.loaiPhieu, soPhieu: 0, soTien: 0 }
    thuChi.set(k, { ...cur, soPhieu: cur.soPhieu + 1, soTien: cur.soTien + q.soTien })
  }
  return {
    ngay,
    kpi: kpiNgay(d, ngay, withProfit),
    soHoaDonHuy: d.hoaDon.filter((h) => h.ngayNghiepVu === ngay && h.trangThai === 'DA_HUY').length,
    theoPhuongThuc,
    theoCa: [...caIds].sort().flatMap((maCa) => {
      const ca = d.caLamViec.find((c) => c.maCa === maCa)
      if (!ca) return []
      const mine = inv.filter((h) => h.maCa === maCa)
      return [
        {
          maCa,
          tenNguoiDung: ix.users.get(ca.maNguoiDung) ?? ca.maNguoiDung,
          trangThai: ca.trangThai,
          soHoaDon: mine.length,
          doanhThu: mine.reduce((s, h) => s + h.tongThanhToan, 0),
          tienMatThu: ca.tienMatThuTrongCa,
          tienMatChi: ca.tienMatChiTrongCa,
          chenhLech: ca.chenhLech,
        },
      ]
    }),
    theoNhanVien: [...byUser].map(([ma, v]) => ({
      maNguoiDung: ma,
      tenNguoiDung: ix.users.get(ma) ?? ma,
      ...v,
    })),
    hangBan: [...sku]
      .sort(([, a], [, b]) => b.doanhThu - a.doanhThu)
      .map(([maSKU, v]) => {
        const sp = ix.product.get(maSKU)
        const row: CuoiNgay['hangBan'][number] = {
          maSKU,
          tenSanPham: sp?.tenSanPham ?? maSKU,
          tenDonVi: sp ? (ix.unitName.get(sp.maDonVi) ?? '') : '',
          soLuong: v.soLuong,
          doanhThu: v.doanhThu,
        }
        if (withProfit) row.laiGop = v.doanhThu - v.giaVon
        return row
      }),
    thuChi: [...thuChi.values()].sort(
      (a, b) => a.loaiPhieu.localeCompare(b.loaiPhieu) || b.soTien - a.soTien,
    ),
  }
}

const dayOf = (instant: string) => new Date(Date.parse(instant) + 7 * 3_600_000).toISOString().slice(0, 10)

// ---------------------------------------------------------------- Bán hàng theo thời gian
function periodKey(ngay: string, nhom: BaoCaoBanHang['nhom']): { ky: string; tu: string } {
  if (nhom === 'ngay') return { ky: ngay, tu: ngay }
  if (nhom === 'thang') return { ky: ngay.slice(0, 7), tu: `${ngay.slice(0, 7)}-01` }
  // Tuần bắt đầu Thứ Hai
  const dow = (new Date(`${ngay}T00:00:00Z`).getUTCDay() + 6) % 7
  const tu = addDays(ngay, -dow)
  return { ky: tu, tu }
}

export function baoCaoBanHang(
  d: ReportData,
  tuNgay: string,
  denNgay: string,
  nhom: BaoCaoBanHang['nhom'],
  withProfit: boolean,
): BaoCaoBanHang {
  const ix = index(d)
  const init = d.cauHinh.ngayKhoiTao
  const rows = new Map<string, BaoCaoBanHangDong>()
  for (let n = tuNgay; n <= denNgay; n = addDays(n, 1)) {
    const { ky, tu } = periodKey(n, nhom)
    const cur =
      rows.get(ky) ??
      ({
        ky,
        tuNgay: n < tu ? tu : n,
        denNgay: n,
        soDon: null,
        doanhThu: 0,
        traHang: 0,
        doanhThuThuan: 0,
        coMoPhong: false,
      } as BaoCaoBanHangDong)
    cur.denNgay = n
    if (cur.tuNgay > n) cur.tuNgay = n
    let doanhThu = 0
    let traHang = 0
    let giaVon = 0
    if (n < init) {
      const hist = ix.history.get(n)
      if (hist) {
        cur.coMoPhong = true
        for (const [maSKU, q, dt] of hist) {
          doanhThu += dt
          const sp = ix.product.get(maSKU)
          giaVon += sp ? lineAmount(q, sp.giaVonThamKhao) : 0
        }
      }
    } else {
      const inv = ix.done.filter((h) => h.ngayNghiepVu === n)
      const ret = ix.returns.filter((t) => t.ngayNghiepVu === n)
      cur.soDon = (cur.soDon ?? 0) + inv.length
      doanhThu = inv.reduce((s, h) => s + h.tongThanhToan, 0)
      traHang = ret.reduce((s, t) => s + t.tongTienHoan, 0)
      giaVon =
        inv.reduce((s, h) => s + invoiceCost(h), 0) - ret.reduce((s, t) => s + returnCost(t, ix.invoiceBy), 0)
    }
    cur.doanhThu += doanhThu
    cur.traHang += traHang
    cur.doanhThuThuan += doanhThu - traHang
    if (withProfit) cur.laiGop = (cur.laiGop ?? 0) + doanhThu - traHang - giaVon
    rows.set(ky, cur)
  }
  const dong = [...rows.values()]
  const tongHop: BaoCaoBanHang['tongHop'] = {
    soDon: dong.some((r) => r.soDon !== null) ? dong.reduce((s, r) => s + (r.soDon ?? 0), 0) : null,
    doanhThu: dong.reduce((s, r) => s + r.doanhThu, 0),
    traHang: dong.reduce((s, r) => s + r.traHang, 0),
    doanhThuThuan: dong.reduce((s, r) => s + r.doanhThuThuan, 0),
    coMoPhong: dong.some((r) => r.coMoPhong),
  }
  if (withProfit) tongHop.laiGop = dong.reduce((s, r) => s + (r.laiGop ?? 0), 0)
  return { nhom, dong, tongHop }
}

// ---------------------------------------------------------------- Hàng hóa (bán chạy, lợi nhuận)
export function baoCaoHangHoa(
  d: ReportData,
  tuNgay: string,
  denNgay: string,
  filter: { maDanhMuc?: Set<string>; q?: (sp: SanPhamRecord) => boolean },
  withProfit: boolean,
): BaoCaoHangHoaDong[] {
  const ix = index(d)
  const dm = new Map(d.danhMuc.map((x) => [x.maDanhMuc, x.tenDanhMuc]))
  return [...banTheoSku(d, tuNgay, denNgay)].flatMap(([maSKU, v]) => {
    const sp = ix.product.get(maSKU)
    if (!sp) return []
    if (filter.maDanhMuc && !filter.maDanhMuc.has(sp.maDanhMuc)) return []
    if (filter.q && !filter.q(sp)) return []
    if (isZeroDecimal(v.soLuong) && v.doanhThu === 0) return []
    const row: BaoCaoHangHoaDong = {
      maSKU,
      tenSanPham: sp.tenSanPham,
      tenDanhMuc: dm.get(sp.maDanhMuc) ?? sp.maDanhMuc,
      tenDonVi: ix.unitName.get(sp.maDonVi) ?? sp.maDonVi,
      soLuong: v.soLuong,
      doanhThu: v.doanhThu,
      coMoPhong: v.moPhong,
    }
    if (withProfit) {
      row.giaVon = v.giaVon
      row.laiGop = v.doanhThu - v.giaVon
      row.bienLai =
        v.doanhThu > 0 ? (Math.floor(((v.doanhThu - v.giaVon) * 1000) / v.doanhThu) / 10).toFixed(1) : '0.0'
    }
    return [row]
  })
}

// ---------------------------------------------------------------- Xuất nhập tồn (từ sổ kho)
/**
 * Sổ kho đã cộng theo nhóm (MongoDB aggregation ở backend — không tải từng bút toán): đầu kỳ theo mặt hàng; trong kỳ
 * theo mặt hàng × loại giao dịch, nhóm dương và nhóm âm riêng. Tạo bằng `xntGroupQueries` + `groupSum`.
 */
export interface XntGroups {
  dauKy: readonly GroupRow[]
  trongKy: readonly GroupRow[]
}

const LOAI_TRONG_KY: readonly LoaiGiaoDichKho[] = [
  'NHAP_HANG',
  'BAN_HANG',
  'TRA_HANG',
  'TRA_HANG_NHAP',
  'KIEM_KHO',
  'XUAT_HUY',
  'HUY_HOA_DON',
  'HUY_TRA_HANG',
  'DIEU_CHINH',
]

/** Điều kiện nhóm cho xuất nhập tồn kỳ [tuNgay, denNgay] — dùng chung bản demo / backend. */
export function xntGroupQueries(tuNgay: string, denNgay: string) {
  const fields = ['soLuongThayDoi', 'giaTriThayDoi'] as const
  const trongKy = (sign: '+' | '-'): ScopeFilter => ({
    ngayNghiepVu: { gte: tuNgay, lte: denNgay },
    loaiGiaoDich: LOAI_TRONG_KY,
    soLuongThayDoi: { sign },
  })
  return {
    fields,
    dauKy: {
      where: [
        { ngayNghiepVu: { lte: addDays(tuNgay, -1) } },
        { loaiGiaoDich: 'TON_DAU_KY', ngayNghiepVu: { lte: denNgay } },
      ] as ScopeFilter[],
      by: ['maSKU'] as const,
    },
    // Hai truy vấn riêng theo dấu: mỗi nhóm có tổng cùng dấu → tách được giá trị nhập / xuất (VD kiểm kho thừa và thiếu)
    trongKyDuong: { where: trongKy('+'), by: ['maSKU', 'loaiGiaoDich'] as const },
    trongKyAm: { where: trongKy('-'), by: ['maSKU', 'loaiGiaoDich'] as const },
  }
}

export function xuatNhapTon(
  d: ReportData,
  groups: XntGroups,
  filter: { maDanhMuc?: Set<string>; q?: (sp: SanPhamRecord) => boolean },
  withCost: boolean,
): XuatNhapTonDong[] {
  const ix = index(d)
  const rows = new Map<string, XuatNhapTonDong & { _gtDau: number; _gtNhap: number; _gtXuat: number }>()
  const zero = (maSKU: string, sp: SanPhamRecord) => ({
    maSKU,
    tenSanPham: sp.tenSanPham,
    tenDonVi: ix.unitName.get(sp.maDonVi) ?? sp.maDonVi,
    tonDauKy: '0',
    nhap: '0',
    xuatBan: '0',
    khachTra: '0',
    traNcc: '0',
    xuatHuy: '0',
    kiemKho: '0',
    tonCuoiKy: '0',
    _gtDau: 0,
    _gtNhap: 0,
    _gtXuat: 0,
  })
  const rowOf = (maSKU: string) => {
    const sp = ix.product.get(maSKU)
    if (!sp) return null
    if (filter.maDanhMuc && !filter.maDanhMuc.has(sp.maDanhMuc)) return null
    if (filter.q && !filter.q(sp)) return null
    const r = rows.get(maSKU) ?? zero(maSKU, sp)
    rows.set(maSKU, r)
    return r
  }
  // Đầu kỳ: mọi bút toán trước kỳ + tồn đầu kỳ khởi tạo hệ thống (hàng có sẵn trước khi dùng hệ thống)
  for (const g of groups.dauKy) {
    const r = rowOf(g.key.maSKU as string)
    if (!r) continue
    const q = g.sums.soLuongThayDoi as string
    r.tonDauKy = addDecimal(r.tonDauKy, q)
    r._gtDau += Number(g.sums.giaTriThayDoi)
    r.tonCuoiKy = addDecimal(r.tonCuoiKy, q)
  }
  // Trong kỳ: theo loại giao dịch × dấu (nhóm dương → giá trị nhập, nhóm âm → giá trị xuất)
  for (const g of groups.trongKy) {
    const r = rowOf(g.key.maSKU as string)
    if (!r) continue
    const q = g.sums.soLuongThayDoi as string
    const neg = q.startsWith('-') ? q.slice(1) : `-${q}`
    switch (g.key.loaiGiaoDich) {
      case 'NHAP_HANG':
        r.nhap = addDecimal(r.nhap, q)
        break
      case 'BAN_HANG':
      case 'HUY_HOA_DON':
        r.xuatBan = addDecimal(r.xuatBan, neg)
        break
      case 'TRA_HANG':
      case 'HUY_TRA_HANG':
        r.khachTra = addDecimal(r.khachTra, q)
        break
      case 'TRA_HANG_NHAP':
        r.traNcc = addDecimal(r.traNcc, neg)
        break
      case 'XUAT_HUY':
        r.xuatHuy = addDecimal(r.xuatHuy, neg)
        break
      default:
        r.kiemKho = addDecimal(r.kiemKho, q)
    }
    if (compareDecimal(q, '0') > 0) r._gtNhap += Number(g.sums.giaTriThayDoi)
    else r._gtXuat -= Number(g.sums.giaTriThayDoi)
    r.tonCuoiKy = addDecimal(r.tonCuoiKy, q)
  }
  return [...rows.values()]
    .sort((a, b) => a.maSKU.localeCompare(b.maSKU))
    .map(({ _gtDau, _gtNhap, _gtXuat, ...r }) =>
      withCost
        ? {
            ...r,
            giaTriDauKy: _gtDau,
            giaTriNhap: _gtNhap,
            giaTriXuat: _gtXuat,
            giaTriCuoiKy: _gtDau + _gtNhap - _gtXuat,
          }
        : r,
    )
}

/** Kiểm tra công thức XNT: tồn cuối = đầu + nhập − bán + khách trả − trả NCC − hủy ± kiểm kho. */
export function xntBalanced(r: XuatNhapTonDong): boolean {
  const calc = [r.nhap, r.khachTra, r.kiemKho].reduce(
    (s, x) => addDecimal(s, x),
    subDecimal(subDecimal(subDecimal(r.tonDauKy, r.xuatBan), r.traNcc), r.xuatHuy),
  )
  return compareDecimal(calc, r.tonCuoiKy) === 0
}

// ---------------------------------------------------------------- Hạn sử dụng
export function baoCaoHanSuDung(d: ReportData, withCost: boolean): BaoCaoHanSuDung {
  const rules = { soNgayNgungBanTruocHSD: d.cauHinh.tonKho.soNgayNgungBanTruocHSD }
  const ton = new Map(d.tonKho.map((t) => [t.maSKU, t]))
  const buckets = [
    { ma: 'HET_HAN', nhan: 'Đã hết hạn — chờ xuất hủy' },
    { ma: 'DUOI_3_NGAY', nhan: 'Còn ≤ 3 ngày' },
    { ma: 'TU_4_DEN_7', nhan: 'Còn 4–7 ngày' },
    { ma: 'TU_8_DEN_30', nhan: 'Còn 8–30 ngày' },
    { ma: 'TREN_30', nhan: 'Còn trên 30 ngày' },
    { ma: 'KHONG_THEO_DOI', nhan: 'Không theo dõi HSD' },
  ] as const
  const acc = new Map<string, { soLo: number; soLuongTon: string; giaTri: number }>(
    buckets.map((b) => [b.ma, { soLo: 0, soLuongTon: '0', giaTri: 0 }]),
  )
  for (const l of d.loHang) {
    if (!isPositiveDecimal(l.soLuongTon)) continue
    let ma: (typeof buckets)[number]['ma']
    if (!l.hanSuDung) ma = 'KHONG_THEO_DOI'
    else if (isLotExpired(l, d.today, rules)) ma = 'HET_HAN'
    else {
      const days = diffDays(l.hanSuDung, d.today)
      ma = days <= 3 ? 'DUOI_3_NGAY' : days <= 7 ? 'TU_4_DEN_7' : days <= 30 ? 'TU_8_DEN_30' : 'TREN_30'
    }
    const cur = acc.get(ma) as { soLo: number; soLuongTon: string; giaTri: number }
    cur.soLo++
    cur.soLuongTon = addDecimal(cur.soLuongTon, l.soLuongTon)
    cur.giaTri += lineAmount(l.soLuongTon, ton.get(l.maSKU)?.giaVonBinhQuan ?? l.giaNhap)
  }
  return {
    nhom: buckets.map((b) => {
      const v = acc.get(b.ma) as { soLo: number; soLuongTon: string; giaTri: number }
      return withCost ? { ...b, ...v } : { ...b, soLo: v.soLo, soLuongTon: v.soLuongTon }
    }),
  }
}
