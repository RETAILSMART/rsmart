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
