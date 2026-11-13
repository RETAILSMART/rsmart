/**
 * Số thập phân dạng chuỗi (DecimalString) — cách API/DB truyền số lượng (Decimal128 → "1.25").
 * Mọi phép tính dùng BigInt theo "đơn vị nhỏ nhất" để KHÔNG có sai số dấu phẩy động (DATA_MODEL §3, INV-05).
 */

export type DecimalString = string

const DECIMAL_RE = /^-?\d+(\.\d+)?$/

export interface ParsedDecimal {
  /** Giá trị nguyên sau khi nhân 10^scale (có dấu). */
  units: bigint
  /** Số chữ số thập phân. */
  scale: number
}

export function isDecimalString(value: string): boolean {
  return DECIMAL_RE.test(value)
}

export function parseDecimal(value: DecimalString): ParsedDecimal {
  if (!isDecimalString(value)) {
    throw new Error(`Không phải số thập phân hợp lệ: "${value}"`)
  }
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  const [intPart = '0', fracPart = ''] = body.split('.')
  const units = BigInt(intPart + fracPart) * (negative ? -1n : 1n)
  return { units, scale: fracPart.length }
}

/** Số chữ số thập phân thực sự (bỏ số 0 vô nghĩa ở cuối): "1.250" → 2, "49" → 0. */
export function fractionDigits(value: DecimalString): number {
  const frac = (value.split('.')[1] ?? '').replace(/0+$/, '')
  return frac.length
}

export function isIntegerDecimal(value: DecimalString): boolean {
  return fractionDigits(value) === 0
}

export function compareDecimal(a: DecimalString, b: DecimalString): -1 | 0 | 1 {
  const pa = parseDecimal(a)
  const pb = parseDecimal(b)
  const scale = Math.max(pa.scale, pb.scale)
  const ua = pa.units * 10n ** BigInt(scale - pa.scale)
  const ub = pb.units * 10n ** BigInt(scale - pb.scale)
  return ua === ub ? 0 : ua < ub ? -1 : 1
}

export function isPositiveDecimal(value: DecimalString): boolean {
  return compareDecimal(value, '0') > 0
}

/** Nhóm phần nguyên theo nghìn bằng dấu chấm (chuẩn Việt Nam): "1225000" → "1.225.000". */
export function groupThousandsVi(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

// ---------- Phép tính chính xác (BigInt) ----------

function align(a: ParsedDecimal, b: ParsedDecimal): { ua: bigint; ub: bigint; scale: number } {
  const scale = Math.max(a.scale, b.scale)
  return {
    ua: a.units * 10n ** BigInt(scale - a.scale),
    ub: b.units * 10n ** BigInt(scale - b.scale),
    scale,
  }
}

/** Chuỗi chuẩn từ (units, scale), bỏ số 0 vô nghĩa: (12500n, 3) → "12.5"; (-0n, 2) → "0". */
export function formatDecimal({ units, scale }: ParsedDecimal): DecimalString {
  const negative = units < 0n
  const digits = (negative ? -units : units).toString().padStart(scale + 1, '0')
  const intPart = digits.slice(0, digits.length - scale)
  const fracPart = digits.slice(digits.length - scale).replace(/0+$/, '')
  const body = fracPart ? `${intPart}.${fracPart}` : intPart
  return negative && body !== '0' ? `-${body}` : body
}

/** Dạng chuẩn của một số thập phân: "007.50" → "7.5", "-0.0" → "0". */
export function normalizeDecimal(value: DecimalString): DecimalString {
  return formatDecimal(parseDecimal(value))
}

export function addDecimal(a: DecimalString, b: DecimalString): DecimalString {
  const { ua, ub, scale } = align(parseDecimal(a), parseDecimal(b))
  return formatDecimal({ units: ua + ub, scale })
}

export function subDecimal(a: DecimalString, b: DecimalString): DecimalString {
  const { ua, ub, scale } = align(parseDecimal(a), parseDecimal(b))
  return formatDecimal({ units: ua - ub, scale })
}

export function sumDecimal(values: Iterable<DecimalString>): DecimalString {
  let total: DecimalString = '0'
  for (const v of values) total = addDecimal(total, v)
  return total
}

export function minDecimal(a: DecimalString, b: DecimalString): DecimalString {
  return compareDecimal(a, b) <= 0 ? normalizeDecimal(a) : normalizeDecimal(b)
}

export function maxDecimal(a: DecimalString, b: DecimalString): DecimalString {
  return compareDecimal(a, b) >= 0 ? normalizeDecimal(a) : normalizeDecimal(b)
}

export function isZeroDecimal(value: DecimalString): boolean {
  return compareDecimal(value, '0') === 0
}

export function mulDecimal(a: DecimalString, b: DecimalString): DecimalString {
  const pa = parseDecimal(a)
  const pb = parseDecimal(b)
  return formatDecimal({ units: pa.units * pb.units, scale: pa.scale + pb.scale })
}
