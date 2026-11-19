/**
 * Đọc file sao kê ngân hàng (Excel / CSV) → các dòng TIỀN VÀO (DMC-28, chủ dự án chốt 19/11/2026: chưa có file mẫu của
 * ngân hàng cụ thể → tự nhận cột theo tên phổ biến của ngân hàng Việt Nam; không nhận ra thì người dùng chọn cột).
 * Dòng tiêu đề thường không ở hàng đầu (vài dòng tên ngân hàng, số tài khoản…) → tìm trong 40 hàng đầu.
 */
import { type LocalDate, isValidLocalDate } from './date.ts'
import { normalizeVi } from './text.ts'

export type CotSaoKe = 'ngay' | 'ghiCo' | 'ghiNo' | 'soTien' | 'loai' | 'noiDung' | 'thamChieu'
export type CotMap = Partial<Record<CotSaoKe, number>>

/** Tên cột phổ biến (không dấu, chữ thường) — so khớp đúng hoặc "bắt đầu bằng". */
const TEN_COT: Record<CotSaoKe, string[]> = {
  ngay: [
    'ngay giao dich',
    'ngay gd',
    'thoi gian giao dich',
    'ngay hieu luc',
    'ngay thuc hien',
    'ngay',
    'thoi gian',
    'transaction date',
    'posting date',
    'value date',
    'effective date',
    'date',
    'ngay gio giao dich',
  ],
  ghiCo: [
    'so tien ghi co',
    'ghi co',
    'phat sinh co',
    'tien vao',
    'so tien vao',
    'credit amount',
    'credit',
    'co',
  ],
  ghiNo: ['so tien ghi no', 'ghi no', 'phat sinh no', 'tien ra', 'so tien ra', 'debit amount', 'debit', 'no'],
  soTien: ['so tien giao dich', 'so tien', 'amount', 'transaction amount'],
  loai: ['loai giao dich', 'loai', 'dr/cr', 'cr/dr', 'type', 'debit/credit'],
  noiDung: [
    'noi dung giao dich',
    'noi dung chi tiet',
    'noi dung',
    'mo ta giao dich',
    'mo ta',
    'dien giai',
    'chi tiet giao dich',
    'chi tiet',
    'transaction description',
    'description',
    'details',
    'remark',
    'narrative',
  ],
  thamChieu: [
    'so tham chieu',
    'ma tham chieu',
    'ma giao dich',
    'so giao dich',
    'so but toan',
    'so ct',
    'so chung tu',
    'ma gd',
    'reference number',
    'reference',
    'ref no',
    'ref',
    'transaction id',
    'trace number',
  ],
}

const chuan = (s: string) =>
  normalizeVi(String(s ?? ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

function khopTen(header: string, names: readonly string[]): boolean {
  const h = chuan(header)
  return names.some((n) => h === n || (n.length >= 4 && h.startsWith(n)))
}

/** Nhận cột theo tên; mỗi cột chỉ gán cho một vai trò (ưu tiên ghi có / ghi nợ trước "số tiền"). */
export function nhanCot(header: readonly string[]): CotMap {
  const out: CotMap = {}
  const used = new Set<number>()
  const order: CotSaoKe[] = ['ghiCo', 'ghiNo', 'ngay', 'noiDung', 'thamChieu', 'soTien', 'loai']
  for (const k of order)
    header.forEach((h, i) => {
      if (out[k] === undefined && !used.has(i) && h && khopTen(h, TEN_COT[k])) {
        out[k] = i
        used.add(i)
      }
    })
  return out
}

/** Đủ để đọc: ngày + nội dung + (cột ghi có, hoặc cột số tiền). */
export const duCot = (m: CotMap): boolean =>
  m.ngay !== undefined && m.noiDung !== undefined && (m.ghiCo !== undefined || m.soTien !== undefined)

/** Tìm hàng tiêu đề trong 40 hàng đầu (hàng đầu tiên nhận đủ cột). */
export function timTieuDe(table: readonly string[][]): { hang: number; cot: CotMap } | null {
  for (let i = 0; i < Math.min(40, table.length); i++) {
    const cot = nhanCot(table[i] ?? [])
    if (duCot(cot)) return { hang: i, cot }
  }
  return null
}

/** "1.234.567" / "1,234,567" / "1234567.00" / "+1,000,000 VND" / "(50.000)" → số nguyên VND (âm nếu có dấu −/ngoặc). */
export function docSoTien(v: string): number | null {
  let s = String(v ?? '').trim()
  if (!s) return null
  const am = /^\(.*\)$/.test(s) || /^-/.test(s)
  s = s.replace(/[()+\-\s]|VND|VNĐ|đ|₫/gi, '')
  if (!s) return null
  let n: number
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) n = Number(s.replace(/[.,]/g, ''))
  else if (/^\d+([.,]\d{1,2})?$/.test(s)) n = Math.round(Number(s.replace(',', '.')))
  else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) n = Math.round(Number(s.replace(/,/g, '')))
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s))
    n = Math.round(Number(s.replace(/\./g, '').replace(',', '.')))
  else return null
  return am ? -n : n
}

/** Ngày + giờ giờ VN từ "dd/mm/yyyy[ hh:mm[:ss]]", "yyyy-mm-dd[ hh:mm]" (readXlsx đã đổi số ngày Excel sang yyyy-mm-dd). */
export function docNgay(v: string): { ngay: LocalDate; thoiDiem: string | null } | null {
  const s = String(v ?? '').trim()
  // Số ngày kiểu Excel (file .xlsx lưu ô ngày là số: 46345 = 19/11/2026; phần lẻ = giờ trong ngày, giờ địa phương)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Number(s)
    const whole = Math.floor(n)
    const ngay = new Date(Date.UTC(1899, 11, 30) + whole * 86_400_000).toISOString().slice(0, 10)
    const giay = Math.round((n - whole) * 86_400)
    if (!isValidLocalDate(ngay)) return null
    if (!giay) return { ngay, thoiDiem: null }
    const hh = String(Math.floor(giay / 3600)).padStart(2, '0')
    const mm = String(Math.floor((giay % 3600) / 60)).padStart(2, '0')
    const ss = String(giay % 60).padStart(2, '0')
    return { ngay, thoiDiem: new Date(`${ngay}T${hh}:${mm}:${ss}+07:00`).toISOString() }
  }
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s)
  let y: string, mo: string, d: string, hh: string | undefined, mi: string | undefined, ss: string | undefined
  if (m)
    [, d, mo, y, hh, mi, ss] = m as unknown as [string, string, string, string, string?, string?, string?]
  else {
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s)
    if (!m) return null
    ;[, y, mo, d, hh, mi, ss] = m as unknown as [string, string, string, string, string?, string?, string?]
  }
  const ngay = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  if (!isValidLocalDate(ngay)) return null
  const thoiDiem =
    hh !== undefined && mi !== undefined
      ? new Date(`${ngay}T${hh.padStart(2, '0')}:${mi}:${(ss ?? '00').padStart(2, '0')}+07:00`).toISOString()
      : null
  return { ngay, thoiDiem }
}

export interface DongSaoKe {
  /** Số thứ tự hàng trong file (1 = hàng đầu) — để báo đúng hàng. */
  hang: number
  ngay: LocalDate
  thoiDiem: string | null
  soTien: number
  noiDung: string
  maThamChieu: string | null
}

export interface KetQuaDocSaoKe {
  dong: DongSaoKe[]
  /** Hàng tiền RA / số tiền 0 / không đọc được ngày hay số tiền — bỏ qua. */
  boQua: number
  loiHang: Array<{ hang: number; loi: string }>
}

const LOAI_CO = /^(c|cr|co|credit|ghi co|\+)$/

/** Đọc các dòng TIỀN VÀO theo bảng cột `cot` từ hàng sau tiêu đề. */
export function docSaoKe(table: readonly string[][], hangTieuDe: number, cot: CotMap): KetQuaDocSaoKe {
  const dong: DongSaoKe[] = []
  const loiHang: KetQuaDocSaoKe['loiHang'] = []
  let boQua = 0
  const cell = (r: readonly string[], k: CotSaoKe) =>
    cot[k] === undefined ? '' : String(r[cot[k] as number] ?? '').trim()
  for (let i = hangTieuDe + 1; i < table.length; i++) {
    const r = table[i] ?? []
    if (!r.some((x) => String(x ?? '').trim())) continue
    const ngay = docNgay(cell(r, 'ngay'))
    let tien: number | null
    if (cot.ghiCo !== undefined) tien = docSoTien(cell(r, 'ghiCo'))
    else {
      tien = docSoTien(cell(r, 'soTien'))
      const loai = chuan(cell(r, 'loai'))
      if (tien !== null && loai && !LOAI_CO.test(loai)) tien = -Math.abs(tien) // cột loại = nợ → tiền ra
    }
    if (!ngay) {
      // Ô ngày trống (dòng tổng cộng / chân trang) → bỏ qua; có chữ mà không đọc được ngày, kèm số tiền → báo
      if (tien && cell(r, 'ngay'))
        loiHang.push({ hang: i + 1, loi: `Không đọc được ngày "${cell(r, 'ngay')}"` })
      else boQua++
      continue
    }
    if (tien === null || tien <= 0) {
      boQua++
      continue
    }
    dong.push({
      hang: i + 1,
      ngay: ngay.ngay,
      thoiDiem: ngay.thoiDiem,
      soTien: tien,
      noiDung: cell(r, 'noiDung').slice(0, 500),
      maThamChieu: cell(r, 'thamChieu').slice(0, 100) || null,
    })
  }
  return { dong, boQua, loiHang }
}

/** Mã đối chiếu RSMart trong nội dung ("RSM 1A2B3C4D", ngân hàng có thể bỏ khoảng trắng / thêm ký tự) → "1A2B3C4D". */
export function maRsmTrongNoiDung(noiDung: string): string | null {
  const s = normalizeVi(noiDung).toUpperCase()
  const m = /RSM[\s\-_.]*([0-9A-F]{8})(?![0-9A-F])/.exec(s)
  return m ? (m[1] as string) : null
}

/** Khóa chống nhập trùng một dòng sao kê. */
export const khoaDongSaoKe = (
  d: Pick<DongSaoKe, 'ngay' | 'soTien' | 'maThamChieu' | 'noiDung' | 'thoiDiem'>,
): string =>
  `${d.ngay}|${d.soTien}|${d.maThamChieu ? `REF:${d.maThamChieu}` : `ND:${chuan(d.noiDung).slice(0, 200)}|${d.thoiDiem ?? ''}`}`
