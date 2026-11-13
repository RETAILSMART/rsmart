/**
 * Trạng thái POS (thuần, không phụ thuộc React): nhiều tab hóa đơn, dòng hàng, giảm giá, xác nhận độ tuổi.
 * Lưu vào localStorage theo người dùng để tải lại trang / mất điện không mất giỏ hàng đang bán.
 * Mọi số tiền chỉ để HIỂN THỊ — máy chủ tự tính lại khi thanh toán (không tin số client).
 */
import type { DonViHienThi, HoaDonBody, SanPhamListItem } from '../../api/types.ts'
import { addDecimal } from '../../domain/decimal.ts'
import { InvoiceError, type InvoiceTotals, computeInvoice } from '../../domain/invoice.ts'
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
}

export interface PosTab {
  id: string
  so: number
  idempotencyKey: string
  lines: PosLine[]
  giamGiaHoaDon: number
  ghiChu: string
  xacNhanDoTuoi: boolean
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
export function addProduct(s: PosState, sp: SanPhamListItem, maDonVi = sp.maDonVi, soLuong = '1'): PosState {
  return updateTab(s, (t) => {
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
    }
    return { ...t, lines: [line, ...t.lines] }
  })
}

export function updateLine(
  s: PosState,
  key: string,
  patch: Partial<Pick<PosLine, 'soLuong' | 'giamGiaDong' | 'maLoThuCong'>>,
): PosState {
  return updateTab(s, (t) => ({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
}

/** Đổi đơn vị → đổi đơn giá theo đơn vị; bỏ giảm giá dòng (giá đã khác) và lô thủ công (số lượng quy đổi đã khác). */
export function setUnit(s: PosState, key: string, maDonVi: string): PosState {
  return updateTab(s, (t) => ({
    ...t,
    lines: t.lines.map((l) => {
      if (l.key !== key) return l
      const unit = l.donViList.find((u) => u.maDonVi === maDonVi)
      return unit ? { ...l, maDonVi, donGia: unit.giaBan, giamGiaDong: 0, maLoThuCong: null } : l
    }),
  }))
}

export function removeLine(s: PosState, key: string): PosState {
  return updateTab(s, (t) => ({ ...t, lines: t.lines.filter((l) => l.key !== key) }))
}

export function setInvoice(
  s: PosState,
  patch: Partial<Pick<PosTab, 'giamGiaHoaDon' | 'ghiChu' | 'xacNhanDoTuoi'>>,
): PosState {
  return updateTab(s, (t) => ({ ...t, ...patch }))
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

/** Thanh toán xong: làm trống tab hiện tại với idempotencyKey MỚI (hóa đơn sau không bị coi là gửi lại). */
export function completeTab(s: PosState): PosState {
  return updateTab(s, (t) => ({ ...newTab(t.so), id: t.id }))
}

/** Máy chủ báo giá đã đổi (409 GIA_DA_THAY_DOI) → cập nhật đơn giá các dòng tương ứng (thứ tự gửi = thứ tự dòng). */
export function applyNewPrices(s: PosState, giaMoi: Array<{ dong: number; donGiaMoi: number }>): PosState {
  return updateTab(s, (t) => {
    const lines = [...t.lines]
    for (const { dong, donGiaMoi } of giaMoi) {
      const l = lines[dong - 1]
      if (l) lines[dong - 1] = { ...l, donGia: donGiaMoi, giamGiaDong: Math.min(l.giamGiaDong, donGiaMoi) }
    }
    return { ...t, lines }
  })
}

export function tabTotals(t: PosTab): { totals: InvoiceTotals | null; error: string | null } {
  if (!t.lines.length) return { totals: null, error: null }
  try {
    return {
      totals: computeInvoice(
        t.lines.map((l) => ({ soLuong: l.soLuong, donGia: l.donGia, giamGiaDong: l.giamGiaDong })),
        t.giamGiaHoaDon,
      ),
      error: null,
    }
  } catch (e) {
    if (e instanceof InvoiceError) return { totals: null, error: e.message }
    return { totals: null, error: 'Số lượng hoặc giảm giá chưa hợp lệ' }
  }
}

/** Body gửi máy chủ (POST /hoa-don). */
export function toHoaDonBody(
  t: PosTab,
  thanhToan: HoaDonBody['thanhToan'],
  tienKhachDua: number | null,
  mulQty: (a: string, b: string) => string,
): HoaDonBody {
  return {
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
  }
}

const isState = (v: unknown): v is PosState =>
  typeof v === 'object' &&
  v !== null &&
  Array.isArray((v as PosState).tabs) &&
  (v as PosState).tabs.length > 0 &&
  typeof (v as PosState).activeId === 'string'

export const loadPosState = (userKey: string): PosState =>
  readJson(`rsmart.pos.v1.${userKey}`, initialState(), isState)
export const savePosState = (userKey: string, s: PosState) => writeJson(`rsmart.pos.v1.${userKey}`, s)
