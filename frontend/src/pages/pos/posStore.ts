/**
 * Trạng thái POS (thuần, không phụ thuộc React): nhiều tab hóa đơn, dòng hàng, giảm giá, xác nhận độ tuổi.
 * Lưu vào localStorage theo người dùng để tải lại trang / mất điện không mất giỏ hàng đang bán.
 * Mọi số tiền chỉ để HIỂN THỊ — máy chủ tự tính lại khi thanh toán (không tin số client).
 */
import type { DatHang, DonViHienThi, HoaDonBody, KhuyenMai, SanPhamListItem } from '../../api/types.ts'
import type { IsoInstant, LocalDate } from '../../domain/date.ts'
import { addDecimal, mulDecimal } from '../../domain/decimal.ts'
import { type FefoLot, type FefoRules, predictCartAllocation } from '../../domain/fefo.ts'
import { InvoiceError, type InvoiceTotals, computeInvoice } from '../../domain/invoice.ts'
import { lineAmount } from '../../domain/money.ts'
import { type AppliedPromotion, type PromotionResult, evaluatePromotions } from '../../domain/promotion.ts'
import { readJson, writeJson } from '../../lib/storage.ts'

export interface PosUnit {
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: string
  giaBan: number
}

export interface PosLine {
  key: string
  maSKU: string
  /** Nhóm hàng — để xét phạm vi khuyến mại. */
  maDanhMuc: string
  tenSanPham: string
  donViCoBan: DonViHienThi
  donViList: PosUnit[]
  maDonVi: string
  soLuong: string
  donGia: number
  giamGiaDong: number
  hanCheDoTuoi: 18 | null
  /** Tồn có thể bán (đơn vị cơ bản) lúc thêm vào giỏ — chỉ để cảnh báo; máy chủ kiểm lại khi thanh toán. */
  soLuongCoTheBan: string
  hsdGanNhat: string | null
  soNgayCanhBaoHSD: number | null
  /** Lô thu ngân chọn thay FEFO (null = FEFO tự động). */
  maLoThuCong: string | null
  /** Combo (DMC-27): mô tả thành phần để thu ngân đọc — lô theo thành phần, không đổi lô tay. */
  moTaCombo?: string | null
}

/** Khách trên hóa đơn (null = khách lẻ). */
export interface PosCustomer {
  maKhachHang: string
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  /** Số hóa đơn khách đã dùng từng KM (giới hạn lượt / khách). */
  luotDaDungKhuyenMai: Record<string, number>
}

export interface PosTab {
  id: string
  so: number
  idempotencyKey: string
  khachHang: PosCustomer | null
  lines: PosLine[]
  giamGiaHoaDon: number
  ghiChu: string
  xacNhanDoTuoi: boolean
  /** Lúc thêm món đầu tiên (ms) — đo thời gian bán cho màn theo dõi chạy thử (DMC-25). */
  batDauLuc?: number | null
  /**
   * Tab lấy hàng của đơn đặt (DMC-26): hàng, số lượng, giá đã chốt lúc đặt — không sửa dòng, không đổi khách, không áp
   * khuyến mại; khách trả phần còn lại sau tiền cọc. Vắng / null = hóa đơn bán thường.
   */
  datHang?: { maDatHang: string; tienCoc: number } | null
}

export interface PosState {
  tabs: PosTab[]
  activeId: string
}

export const MAX_TABS = 10
const uuid = () => crypto.randomUUID()

export function newTab(so: number): PosTab {
  return {
    id: uuid(),
    so,
    idempotencyKey: uuid(),
    khachHang: null,
    lines: [],
    giamGiaHoaDon: 0,
    ghiChu: '',
    xacNhanDoTuoi: false,
  }
}

export function initialState(): PosState {
  const tab = newTab(1)
  return { tabs: [tab], activeId: tab.id }
}

export const activeTab = (s: PosState): PosTab =>
  s.tabs.find((t) => t.id === s.activeId) ?? (s.tabs[0] as PosTab)

const updateTab = (s: PosState, fn: (t: PosTab) => PosTab): PosState => ({
  ...s,
  tabs: s.tabs.map((t) => (t.id === s.activeId ? fn(t) : t)),
})
/** Sửa giỏ hàng — tab đơn đặt giữ nguyên (hàng và giá đã chốt). */
const editCart = (s: PosState, fn: (t: PosTab) => PosTab): PosState =>
  activeTab(s).datHang ? s : updateTab(s, fn)

/** "2 Lon Trà bí đao + 1 Gói Bánh…" — thành phần combo để thu ngân đọc khi soạn hàng. */
export const moTaCombo = (sp: Pick<SanPhamListItem, 'thanhPhanComboChiTiet'>): string =>
  (sp.thanhPhanComboChiTiet ?? []).map((c) => `${c.soLuong} ${c.tenDonVi} ${c.tenSanPham}`).join(' + ')

export function unitsOf(sp: SanPhamListItem): PosUnit[] {
  return [
    { maDonVi: sp.maDonVi, tenDonVi: sp.donVi.tenDonVi, heSoQuyDoi: '1', giaBan: sp.giaBan },
    ...sp.donViQuyDoi.map((d) => ({
      maDonVi: d.maDonVi,
      tenDonVi: d.tenDonVi,
      heSoQuyDoi: d.heSoQuyDoi,
      giaBan: d.giaBan,
    })),
  ]
}

/** Đơn vị theo mã vạch vừa quét: mã vạch thùng → bán theo thùng. */
export function unitForBarcode(sp: SanPhamListItem, code: string | undefined): string {
  return sp.donViQuyDoi.find((d) => d.maVach === code)?.maDonVi ?? sp.maDonVi
}

/** Thêm hàng: cùng SKU + cùng đơn vị (lô tự động) → cộng 1; khác → dòng mới (thêm lên đầu như KiotViet). */
export function addProduct(
  s: PosState,
  sp: SanPhamListItem,
  maDonVi = sp.maDonVi,
  soLuong = '1',
  now = Date.now(),
): PosState {
  return editCart(s, (t0) => {
    // Món đầu tiên của hóa đơn (hoặc sau khi xóa hết giỏ) → bắt đầu đo thời gian bán
    const t = t0.lines.length ? t0 : { ...t0, batDauLuc: now }
    const same = t.lines.find((l) => l.maSKU === sp.maSKU && l.maDonVi === maDonVi && l.maLoThuCong === null)
    if (same) {
      return {
        ...t,
        lines: t.lines.map((l) => (l === same ? { ...l, soLuong: addDecimal(l.soLuong, soLuong) } : l)),
      }
    }
    const units = unitsOf(sp)
    const unit = units.find((u) => u.maDonVi === maDonVi) ?? (units[0] as PosUnit)
    const line: PosLine = {
      key: uuid(),
      maSKU: sp.maSKU,
      maDanhMuc: sp.maDanhMuc,
      tenSanPham: sp.tenSanPham,
      donViCoBan: sp.donVi,
      donViList: units,
      maDonVi: unit.maDonVi,
      soLuong,
      donGia: unit.giaBan,
      giamGiaDong: 0,
      hanCheDoTuoi: sp.hanCheDoTuoi,
      soLuongCoTheBan: sp.soLuongCoTheBan,
      hsdGanNhat: sp.hsdGanNhat,
      soNgayCanhBaoHSD: sp.soNgayCanhBaoHSD,
      maLoThuCong: null,
      moTaCombo: sp.loaiHang === 'COMBO' ? moTaCombo(sp) : null,
    }
    return { ...t, lines: [line, ...t.lines] }
  })
}

export function updateLine(
  s: PosState,
  key: string,
  patch: Partial<Pick<PosLine, 'soLuong' | 'giamGiaDong' | 'maLoThuCong'>>,
): PosState {
  return editCart(s, (t) => ({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
}

/** Đổi đơn vị → đổi đơn giá theo đơn vị; bỏ giảm giá dòng (giá đã khác) và lô thủ công (số lượng quy đổi đã khác). */
export function setUnit(s: PosState, key: string, maDonVi: string): PosState {
  return editCart(s, (t) => ({
    ...t,
    lines: t.lines.map((l) => {
      if (l.key !== key) return l
      const unit = l.donViList.find((u) => u.maDonVi === maDonVi)
      return unit ? { ...l, maDonVi, donGia: unit.giaBan, giamGiaDong: 0, maLoThuCong: null } : l
    }),
  }))
}

export function removeLine(s: PosState, key: string): PosState {
  return editCart(s, (t) => ({ ...t, lines: t.lines.filter((l) => l.key !== key) }))
}

export function setInvoice(
  s: PosState,
  patch: Partial<Pick<PosTab, 'giamGiaHoaDon' | 'ghiChu' | 'xacNhanDoTuoi'>>,
): PosState {
  return updateTab(s, (t) => ({ ...t, ...patch }))
}

export function setCustomer(s: PosState, khachHang: PosCustomer | null): PosState {
  return editCart(s, (t) => ({ ...t, khachHang }))
}

export function addTab(s: PosState): PosState {
  if (s.tabs.length >= MAX_TABS) return s
  const tab = newTab(Math.max(0, ...s.tabs.map((t) => t.so)) + 1)
  return { tabs: [...s.tabs, tab], activeId: tab.id }
}

export function closeTab(s: PosState, id: string): PosState {
  const rest = s.tabs.filter((t) => t.id !== id)
  if (!rest.length) return initialState()
  const activeId = s.activeId === id ? (rest[rest.length - 1] as PosTab).id : s.activeId
  return { tabs: rest, activeId }
}

/**
 * Lấy hàng đơn đặt (DMC-26): mở tab mới (hoặc chuyển sang tab đang có đơn này) với đúng các dòng của đơn theo thứ tự,
 * giá chốt lúc đặt, khách của đơn. `products` = hàng hóa hiện tại của các mã trong đơn (tên, đơn vị, giới hạn tuổi).
 */
export function loadOrderTab(
  s: PosState,
  d: Pick<DatHang, 'maDatHang' | 'tienCoc' | 'chiTiet'>,
  products: ReadonlyMap<string, SanPhamListItem>,
  khachHang: PosCustomer | null,
): PosState {
  const same = s.tabs.find((t) => t.datHang?.maDatHang === d.maDatHang)
  if (same) return { ...s, activeId: same.id }
  const cur = activeTab(s)
  const base = !cur.lines.length && !cur.datHang ? s : addTab(s)
  if (base === s && cur.lines.length) return s // đủ 10 tab
  const lines: PosLine[] = d.chiTiet.map((c) => {
    const sp = products.get(c.maSKU)
    const units = sp ? unitsOf(sp) : []
    const unit = units.find((u) => u.maDonVi === c.maDonVi)
    return {
      key: uuid(),
      maSKU: c.maSKU,
      maDanhMuc: sp?.maDanhMuc ?? '',
      tenSanPham: sp?.tenSanPham ?? c.tenSanPham,
      donViCoBan: sp?.donVi ?? {
        maDonVi: c.maDonVi,
        tenDonVi: c.tenDonVi,
        choPhepSoLe: false,
        soChuSoThapPhan: 0,
      },
      donViList: [
        {
          maDonVi: c.maDonVi,
          tenDonVi: unit?.tenDonVi ?? c.tenDonVi,
          heSoQuyDoi: c.heSoQuyDoi,
          giaBan: c.donGia,
        },
      ],
      maDonVi: c.maDonVi,
      soLuong: c.soLuong,
      donGia: c.donGia,
      giamGiaDong: c.giamGiaDong,
      hanCheDoTuoi: sp?.hanCheDoTuoi ?? null,
      soLuongCoTheBan: sp?.soLuongCoTheBan ?? '0',
      hsdGanNhat: sp?.hsdGanNhat ?? null,
      soNgayCanhBaoHSD: sp?.soNgayCanhBaoHSD ?? null,
      maLoThuCong: null,
      moTaCombo: sp?.loaiHang === 'COMBO' ? moTaCombo(sp) : null,
    }
  })
  return updateTab(base, (t) => ({
    ...t,
    lines,
    khachHang,
    datHang: { maDatHang: d.maDatHang, tienCoc: d.tienCoc },
    xacNhanDoTuoi: false,
    giamGiaHoaDon: 0,
  }))
}

/** Khách còn phải trả ở quầy = khách cần trả − tiền cọc của đơn đặt. */
export const conPhaiTra = (t: PosTab, tongThanhToan: number): number =>
  tongThanhToan - (t.datHang?.tienCoc ?? 0)

/** Thanh toán xong: làm trống tab hiện tại với idempotencyKey MỚI (hóa đơn sau không bị coi là gửi lại). */
export function completeTab(s: PosState): PosState {
  return updateTab(s, (t) => ({ ...newTab(t.so), id: t.id }))
}

/** Máy chủ báo giá đã đổi (409 GIA_DA_THAY_DOI) → cập nhật đơn giá các dòng tương ứng (thứ tự gửi = thứ tự dòng). */
export function applyNewPrices(s: PosState, giaMoi: Array<{ dong: number; donGiaMoi: number }>): PosState {
  return editCart(s, (t) => {
    const lines = [...t.lines]
    for (const { dong, donGiaMoi } of giaMoi) {
      const l = lines[dong - 1]
      if (l) lines[dong - 1] = { ...l, donGia: donGiaMoi, giamGiaDong: Math.min(l.giamGiaDong, donGiaMoi) }
    }
    return { ...t, lines }
  })
}

/** Dòng quà tặng hiển thị trên POS (máy chủ tự thêm khi thanh toán — client không gửi). */
export interface PosGiftLine {
  maKhuyenMai: string
  tenKhuyenMai: string
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  soLuong: string
  donGia: number
}

export interface TabPricing {
  totals: InvoiceTotals | null
  error: string | null
  /** KM trên từng dòng (cùng thứ tự `lines`) và KM hóa đơn — kèm tên để hiển thị. */
  khuyenMaiDong: Array<Array<AppliedPromotion & { tenKhuyenMai: string }>>
  khuyenMaiHoaDon: Array<AppliedPromotion & { tenKhuyenMai: string }>
  quaTang: PosGiftLine[]
}

const EMPTY: TabPricing = { totals: null, error: null, khuyenMaiDong: [], khuyenMaiHoaDon: [], quaTang: [] }

/**
 * Tính tiền tab hóa đơn kèm khuyến mại tự áp dụng — CÙNG engine & cùng cách phân bổ với máy chủ
 * (nghiep-vu/services/banHang.ts), nên số khách cần trả trên POS = số máy chủ ghi. Máy chủ vẫn tính lại khi thanh toán.
 */
export type LineLots = ReadonlyArray<{ maLoHang: string; soLuongQuyDoi: string }>

/**
 * Lô mà máy chủ sẽ xuất cho từng dòng (FEFO, dòng cùng SKU dùng chung tồn, lô thu ngân chọn) — để POS tính trước KM
 * theo lô cận hạn (AI-03). Chỉ tính cho SKU có trong `lotsBySku`; dòng khác → undefined.
 */
export function cartLotAllocation(
  t: PosTab,
  lotsBySku: ReadonlyMap<string, readonly FefoLot[]>,
  today: LocalDate,
  rules: FefoRules,
): Array<LineLots | undefined> {
  const heSo = (l: PosLine) => l.donViList.find((u) => u.maDonVi === l.maDonVi)?.heSoQuyDoi ?? '1'
  try {
    const alloc = predictCartAllocation(
      t.lines.map((l) => ({
        maSKU: l.maSKU,
        soLuongQuyDoi: mulDecimal(l.soLuong, heSo(l)),
        maLoThuCong: l.maLoThuCong,
      })),
      lotsBySku,
      today,
      rules,
    )
    return t.lines.map((l, i) =>
      lotsBySku.has(l.maSKU)
        ? (alloc[i] ?? []).map((a) => ({ maLoHang: a.maLoHang, soLuongQuyDoi: a.soLuong }))
        : undefined,
    )
  } catch {
    return t.lines.map(() => undefined) // số lượng đang gõ dở — priceTab sẽ báo lỗi
  }
}

export function priceTab(
  t: PosTab,
  promotions: readonly KhuyenMai[] = [],
  opts: {
    now: IsoInstant
    danhMucCha: (ma: string) => string | null
    /** Lô dự đoán theo dòng (cartLotAllocation) — cần cho KM theo lô; thiếu thì KM theo lô không áp. */
    loTheoDong?: ReadonlyArray<LineLots | undefined>
  } = {
    now: new Date().toISOString(),
    danhMucCha: () => null,
  },
): TabPricing {
  if (!t.lines.length) return EMPTY
  if (t.datHang) promotions = [] // đơn đặt: giá đã chốt lúc đặt, không áp khuyến mại (DMC-26)
  try {
    const heSo = (l: PosLine) => l.donViList.find((u) => u.maDonVi === l.maDonVi)?.heSoQuyDoi ?? '1'
    const gift = new Map(promotions.flatMap((k) => k.hangTangChiTiet.map((g) => [g.maSKU, g] as const)))
    const ten = new Map(promotions.map((k) => [k.maKhuyenMai, k.tenKhuyenMai]))
    let promo: PromotionResult = { dong: t.lines.map(() => []), hoaDon: [], hangTang: [] }
    if (promotions.length) {
      // Tính trước tiền dòng để lỗi số lượng/giảm giá báo như cũ
      computeInvoice(
        t.lines.map((l) => ({ soLuong: l.soLuong, donGia: l.donGia, giamGiaDong: l.giamGiaDong })),
        0,
      )
      promo = evaluatePromotions(
        promotions,
        t.lines.map((l, i) => ({
          maSKU: l.maSKU,
          maDanhMuc: l.maDanhMuc ?? '',
          soLuong: l.soLuong,
          heSoQuyDoi: heSo(l),
          donGia: l.donGia,
          giamGiaDong: l.giamGiaDong,
          ...(opts.loTheoDong?.[i] ? { lo: opts.loTheoDong[i] } : {}),
        })),
        {
          now: opts.now,
          danhMucCha: opts.danhMucCha,
          khachHang: t.khachHang ? { maNhom: t.khachHang.maNhom } : null,
          luotDaDungCuaKhach: t.khachHang?.luotDaDungKhuyenMai ?? {},
          giaHangTang: (maSKU) => gift.get(maSKU)?.giaBan,
        },
      )
    }
    const quaTang: PosGiftLine[] = promo.hangTang.flatMap((g) => {
      const info = gift.get(g.maSKU)
      return info
        ? [
            {
              maKhuyenMai: g.maKhuyenMai,
              tenKhuyenMai: ten.get(g.maKhuyenMai) ?? g.maKhuyenMai,
              maSKU: g.maSKU,
              tenSanPham: info.tenSanPham,
              tenDonVi: info.tenDonVi,
              soLuong: g.soLuong,
              donGia: info.giaBan,
            },
          ]
        : []
    })
    const totals = computeInvoice(
      [
        ...t.lines.map((l, i) => ({
          soLuong: l.soLuong,
          donGia: l.donGia,
          giamGiaDong: l.giamGiaDong,
          khuyenMaiDong: (promo.dong[i] ?? []).reduce((s, k) => s + k.soTienGiam, 0),
        })),
        ...quaTang.map((g) => ({
          soLuong: g.soLuong,
          donGia: g.donGia,
          giamGiaDong: 0,
          khuyenMaiDong: lineAmount(g.soLuong, g.donGia),
        })),
      ],
      t.giamGiaHoaDon,
      promo.hoaDon.map((k) => ({
        soTienGiam: k.soTienGiam,
        apDung: [...k.apDung, ...quaTang.map(() => false)],
      })),
    )
    const named = (k: AppliedPromotion) => ({ ...k, tenKhuyenMai: ten.get(k.maKhuyenMai) ?? k.maKhuyenMai })
    return {
      totals,
      error: null,
      khuyenMaiDong: promo.dong.map((d) => d.map(named)),
      khuyenMaiHoaDon: promo.hoaDon.map((k) => named(k)),
      quaTang,
    }
  } catch (e) {
    if (e instanceof InvoiceError) return { ...EMPTY, error: e.message }
    return { ...EMPTY, error: 'Số lượng hoặc giảm giá chưa hợp lệ' }
  }
}

/** Tổng tiền không kèm khuyến mại (giữ cho chỗ gọi cũ / test). */
export function tabTotals(t: PosTab): { totals: InvoiceTotals | null; error: string | null } {
  const { totals, error } = priceTab(t)
  return { totals, error }
}

/** Body gửi máy chủ (POST /hoa-don). */
export function toHoaDonBody(
  t: PosTab,
  thanhToan: HoaDonBody['thanhToan'],
  tienKhachDua: number | null,
  mulQty: (a: string, b: string) => string,
  now = Date.now(),
): HoaDonBody {
  return {
    ...(typeof t.batDauLuc === 'number'
      ? { thoiGianBanGiay: Math.max(0, Math.round((now - t.batDauLuc) / 1000)) }
      : {}),
    idempotencyKey: t.idempotencyKey,
    chiTiet: t.lines.map((l) => {
      const heSo = l.donViList.find((u) => u.maDonVi === l.maDonVi)?.heSoQuyDoi ?? '1'
      return {
        maSKU: l.maSKU,
        maDonVi: l.maDonVi,
        soLuong: l.soLuong,
        donGia: l.donGia,
        giamGiaDong: l.giamGiaDong,
        lo: l.maLoThuCong ? [{ maLoHang: l.maLoThuCong, soLuongQuyDoi: mulQty(l.soLuong, heSo) }] : null,
      }
    }),
    giamGiaHoaDon: t.giamGiaHoaDon,
    thanhToan,
    tienKhachDua,
    xacNhanDoTuoi: t.xacNhanDoTuoi,
    ghiChu: t.ghiChu.trim() || null,
    maKhachHang: t.khachHang?.maKhachHang ?? null,
    ...(t.datHang ? { maDatHang: t.datHang.maDatHang } : {}),
  }
}

const isState = (v: unknown): v is PosState =>
  typeof v === 'object' &&
  v !== null &&
  Array.isArray((v as PosState).tabs) &&
  (v as PosState).tabs.length > 0 &&
  typeof (v as PosState).activeId === 'string' &&
  (v as PosState).tabs.every((t) => 'khachHang' in t && t.lines.every((l) => typeof l.maDanhMuc === 'string'))

/** v2: thêm khách hàng & nhóm hàng trên dòng (khuyến mại) — giỏ hàng định dạng v1 bị bỏ. */
export const loadPosState = (userKey: string): PosState =>
  readJson(`rsmart.pos.v2.${userKey}`, initialState(), isState)
export const savePosState = (userKey: string, s: PosState) => writeJson(`rsmart.pos.v2.${userKey}`, s)
