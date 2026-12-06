/**
 * Đọc khoảng thời gian trong câu hỏi (đã bỏ dấu): "hôm nay", "hôm qua", "tuần này / trước", "tháng này / trước",
 * "tháng 11", "7 ngày qua", "năm nay", "12/11", "từ 1/11 đến 10/11". Ngày nghiệp vụ theo giờ Việt Nam (CLAUDE.md
 * INV-06) — tính trên chuỗi YYYY-MM-DD, không qua Date của máy.
 */
import { addDays, diffDays, formatLocalDate, type LocalDate } from '../domain/date.ts'

export interface KhoangNgay {
  tuNgay: LocalDate
  denNgay: LocalDate
  /** "hôm nay", "tuần này (01/12 – 06/12)"… */
  nhan: string
  /** Người hỏi có nói thời gian (false = dùng mặc định của câu hỏi). */
  coNoi: boolean
}

export type MacDinh = 'hom-nay' | '7-ngay' | '30-ngay' | 'thang-nay'

const pad = (n: number) => String(n).padStart(2, '0')
const ngay = (y: number, m: number, d: number): LocalDate => `${y}-${pad(m)}-${pad(d)}`
const tach = (d: LocalDate) => d.split('-').map(Number) as [number, number, number]
const soNgayThang = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
/** Thứ trong tuần, thứ Hai = 0 … Chủ nhật = 6. */
const thu = (d: LocalDate) => {
  const [y, m, dd] = tach(d)
  return (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7
}
const ngan = (d: LocalDate) => formatLocalDate(d).slice(0, 5)
const doan = (tu: LocalDate, den: LocalDate) =>
  tu === den ? formatLocalDate(tu) : `${ngan(tu)} – ${ngan(den)}`

function khoang(tu: LocalDate, den: LocalDate, ten: string, homNay: LocalDate, coNoi = true): KhoangNgay {
  const d = den > homNay ? homNay : den
  const t = tu > d ? d : tu
  return { tuNgay: t, denNgay: d, nhan: ten ? `${ten} (${doan(t, d)})` : doan(t, d), coNoi }
}

/** Ngày dạng "12/11" hoặc "12/11/2026" (năm thiếu → năm gần nhất không vượt hôm nay). */
function docNgay(s: string, homNay: LocalDate): LocalDate | null {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(s)
  if (!m) return null
  const d = Number(m[1])
  const th = Number(m[2])
  if (th < 1 || th > 12 || d < 1) return null
  const [yNay] = tach(homNay)
  let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : yNay
  if (d > soNgayThang(y, th)) return null
  let kq = ngay(y, th, d)
  if (!m[3] && kq > homNay) {
    y -= 1
    if (d > soNgayThang(y, th)) return null
    kq = ngay(y, th, d)
  }
  return kq
}

/** Câu có nói tới tương lai ("ngày mai", "tuần tới / sau", "tháng tới / sau"). */
export const noiTuongLai = (tu: readonly string[]) =>
  /\b(ngay mai|toi mai|sang mai|tuan toi|tuan sau|thang toi|thang sau|sap toi|sap den|toi day)\b/.test(
    ` ${tu.join(' ')} `,
  )

/** Khoảng ngày (đã qua, tính tới hôm nay) trong câu hỏi; không nói gì → `macDinh`. */
export function docKhoangNgay(tu: readonly string[], homNay: LocalDate, macDinh: MacDinh): KhoangNgay {
  const s = ` ${tu.join(' ')} `
  const [yNay, mNay] = tach(homNay)

  // Ngày cụ thể: "từ 1/11 đến 10/11", "12/11"
  const ngays = tu.map((t) => docNgay(t, homNay)).filter((d): d is LocalDate => d !== null)
  if (ngays.length >= 2) {
    const [a, b] = [ngays[0] as LocalDate, ngays[1] as LocalDate].sort()
    return khoang(a as LocalDate, b as LocalDate, '', homNay)
  }
  if (ngays.length === 1) return khoang(ngays[0] as LocalDate, ngays[0] as LocalDate, '', homNay)

  if (/\bhom kia\b/.test(s)) return khoang(addDays(homNay, -2), addDays(homNay, -2), 'hôm kia', homNay)
  if (/\bhom qua\b/.test(s)) return khoang(addDays(homNay, -1), addDays(homNay, -1), 'hôm qua', homNay)
  if (/\b(hom nay|sang nay|chieu nay|toi nay|trua nay|ngay hom nay)\b/.test(s))
    return khoang(homNay, homNay, 'hôm nay', homNay)

  const nNgay = /\b(\d{1,3}) ngay\b/.exec(s)
  if (nNgay) {
    const n = Math.min(Math.max(Number(nNgay[1]), 1), 400)
    return khoang(addDays(homNay, -(n - 1)), homNay, `${n} ngày qua`, homNay)
  }
  if (/\btuan (truoc|roi)\b/.test(s)) {
    const dauTuanNay = addDays(homNay, -thu(homNay))
    return khoang(addDays(dauTuanNay, -7), addDays(dauTuanNay, -1), 'tuần trước', homNay)
  }
  if (/\btuan qua\b/.test(s)) return khoang(addDays(homNay, -6), homNay, '7 ngày qua', homNay)
  if (/\btuan (nay|nay roi)\b/.test(s))
    return khoang(addDays(homNay, -thu(homNay)), homNay, 'tuần này', homNay)

  if (/\bthang (truoc|roi)\b/.test(s)) {
    const y = mNay === 1 ? yNay - 1 : yNay
    const m = mNay === 1 ? 12 : mNay - 1
    return khoang(ngay(y, m, 1), ngay(y, m, soNgayThang(y, m)), `tháng ${m}/${y}`, homNay)
  }
  if (/\bthang qua\b/.test(s)) return khoang(addDays(homNay, -29), homNay, '30 ngày qua', homNay)
  if (/\bthang nay\b/.test(s)) return khoang(ngay(yNay, mNay, 1), homNay, `tháng ${mNay}`, homNay)
  const thangSo = /\bthang (\d{1,2})(?: nam (\d{4}))?\b/.exec(s)
  if (thangSo && Number(thangSo[1]) >= 1 && Number(thangSo[1]) <= 12) {
    const m = Number(thangSo[1])
    const y = thangSo[2] ? Number(thangSo[2]) : m > mNay ? yNay - 1 : yNay
    return khoang(ngay(y, m, 1), ngay(y, m, soNgayThang(y, m)), `tháng ${m}/${y}`, homNay)
  }
  if (/\bnam nay\b/.test(s)) return khoang(ngay(yNay, 1, 1), homNay, `năm ${yNay}`, homNay)

  switch (macDinh) {
    case 'hom-nay':
      return khoang(homNay, homNay, 'hôm nay', homNay, false)
    case '7-ngay':
      return khoang(addDays(homNay, -6), homNay, '7 ngày qua', homNay, false)
    case '30-ngay':
      return khoang(addDays(homNay, -29), homNay, '30 ngày qua', homNay, false)
    case 'thang-nay':
      return khoang(ngay(yNay, mNay, 1), homNay, `tháng ${mNay}`, homNay, false)
  }
}

/** Kỳ liền trước, cùng số ngày (để so sánh "so với kỳ trước"). */
export function kyTruoc(k: KhoangNgay): KhoangNgay {
  const n = diffDays(k.denNgay, k.tuNgay) + 1
  const den = addDays(k.tuNgay, -1)
  const tu = addDays(den, -(n - 1))
  return { tuNgay: tu, denNgay: den, nhan: doan(tu, den), coNoi: true }
}

export const soNgay = (k: KhoangNgay) => diffDays(k.denNgay, k.tuNgay) + 1
