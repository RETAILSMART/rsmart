/**
 * Thời gian theo nghiệp vụ Việt Nam (DATA_MODEL §3, CLAUDE.md INV-06).
 * - Thời điểm (instant): chuỗi ISO UTC, ví dụ "2026-11-11T17:00:00.000Z".
 * - Ngày nghiệp vụ / NSX / HSD (LocalDate): "YYYY-MM-DD" theo giờ Việt Nam.
 * Việt Nam dùng UTC+7 cố định, không có giờ mùa hè → quy đổi bằng phép cộng 7 giờ, không phụ thuộc ICU của trình duyệt.
 */

export type LocalDate = string
export type IsoInstant = string

export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh'
const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function toDate(instant: Date | IsoInstant): Date {
  const d = instant instanceof Date ? instant : new Date(instant)
  if (Number.isNaN(d.getTime())) throw new Error(`Thời điểm không hợp lệ: ${String(instant)}`)
  return d
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function isValidLocalDate(value: string): boolean {
  const m = LOCAL_DATE_RE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

function assertLocalDate(value: string): void {
  if (!isValidLocalDate(value)) throw new Error(`Ngày không hợp lệ (cần YYYY-MM-DD): "${value}"`)
}

/** Ngày nghiệp vụ (giờ VN) của một thời điểm: 2026-11-11T17:00:00Z → "2026-11-12". */
export function businessDate(instant: Date | IsoInstant): LocalDate {
  return new Date(toDate(instant).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** Hôm nay theo giờ VN. `override` (YYYY-MM-DD) dùng cho demo/test (VITE_DEMO_TODAY). */
export function todayVN(now: Date = new Date(), override?: string | null): LocalDate {
  if (override) {
    assertLocalDate(override)
    return override
  }
  return businessDate(now)
}

/** "2027-03-03" → "03/03/2027". */
export function formatLocalDate(value: LocalDate): string {
  assertLocalDate(value)
  const [y, m, d] = value.split('-')
  return `${d}/${m}/${y}`
}

/** Thời điểm → "dd/MM/yyyy HH:mm" theo giờ VN. */
export function formatInstant(instant: Date | IsoInstant): string {
  const v = new Date(toDate(instant).getTime() + VN_OFFSET_MS)
  return `${pad2(v.getUTCDate())}/${pad2(v.getUTCMonth() + 1)}/${v.getUTCFullYear()} ${pad2(v.getUTCHours())}:${pad2(v.getUTCMinutes())}`
}

export function addDays(value: LocalDate, days: number): LocalDate {
  assertLocalDate(value)
  if (!Number.isInteger(days)) throw new Error(`Số ngày phải là số nguyên, nhận ${days}`)
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Số ngày từ `from` đến `to` (to − from). */
export function diffDays(to: LocalDate, from: LocalDate): number {
  assertLocalDate(to)
  assertLocalDate(from)
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Thời điểm UTC của 00:00 giờ VN của một ngày: "2026-11-12" → "2026-11-11T17:00:00.000Z". */
export function startOfBusinessDay(value: LocalDate): IsoInstant {
  assertLocalDate(value)
  return new Date(Date.parse(`${value}T00:00:00Z`) - VN_OFFSET_MS).toISOString()
}

/** Thời điểm UTC của 23:59:59.999 giờ VN của một ngày: "2026-11-12" → "2026-11-12T16:59:59.999Z". */
export function endOfBusinessDay(value: LocalDate): IsoInstant {
  assertLocalDate(value)
  return new Date(Date.parse(`${value}T00:00:00Z`) - VN_OFFSET_MS + DAY_MS - 1).toISOString()
}

/** Thứ trong tuần theo giờ VN: 1 = Thứ Hai … 7 = Chủ nhật (quy ước Khuyen_mai.lichApDung.thuTrongTuan). */
export function vnWeekday(instant: Date | IsoInstant): number {
  const d = new Date(toDate(instant).getTime() + VN_OFFSET_MS).getUTCDay()
  return d === 0 ? 7 : d
}

/** Giờ:phút theo giờ VN, "HH:mm". */
export function vnTimeOfDay(instant: Date | IsoInstant): string {
  const v = new Date(toDate(instant).getTime() + VN_OFFSET_MS)
  return `${pad2(v.getUTCHours())}:${pad2(v.getUTCMinutes())}`
}

/**
 * "Bây giờ" theo nghiệp vụ: giờ thật; nếu cố định ngày demo (VITE_DEMO_TODAY) thì dời sang ngày đó, giữ nguyên giờ
 * trong ngày → thời điểm và ngày nghiệp vụ luôn khớp nhau (dùng chung cho API giả lập và POS).
 */
export function businessNow(real: Date = new Date(), demoToday?: string | null): IsoInstant {
  const shift = demoToday ? diffDays(demoToday, todayVN(real)) : 0
  return new Date(real.getTime() + shift * DAY_MS).toISOString()
}

/** Thời điểm `instant` đã cũ hơn `hours` giờ so với `now` chưa (dùng cho cảnh báo dữ liệu cũ, INV-02). */
export function isOlderThanHours(instant: IsoInstant, now: Date, hours: number): boolean {
  const t = Date.parse(instant)
  if (Number.isNaN(t)) throw new Error(`Thời điểm không hợp lệ: "${instant}"`)
  return now.getTime() - t > hours * 3_600_000
}
