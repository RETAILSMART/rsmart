/**
 * Tiền VND = số nguyên (DATA_MODEL §3, CLAUDE.md INV-04). Không bao giờ dùng số lẻ cho tiền.
 */
import { type DecimalString, groupThousandsVi, parseDecimal } from './decimal.ts'

export type Vnd = number

export function isVnd(value: unknown): value is Vnd {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function assertVnd(value: number, label = 'Số tiền'): asserts value is Vnd {
  if (!isVnd(value)) {
    throw new Error(`${label} phải là số nguyên VND, nhận ${value}`)
  }
}

/** "1.225.000 ₫" (dấu cách không ngắt dòng trước ký hiệu ₫). */
export function formatVnd(value: Vnd, options: { symbol?: boolean } = {}): string {
  assertVnd(value)
  const sign = value < 0 ? '-' : ''
  const text = sign + groupThousandsVi(String(Math.abs(value)))
  return options.symbol === false ? text : `${text}\u00A0₫`
}

/** Làm tròn 0,5 ra xa số 0 (half-up theo trị tuyệt đối) về VND nguyên. */
export function roundHalfUpVnd(value: number): Vnd {
  if (!Number.isFinite(value)) throw new Error(`Không làm tròn được ${value}`)
  const rounded = Math.sign(value) * Math.floor(Math.abs(value) + 0.5)
  return rounded === 0 ? 0 : rounded
}

/**
 * Thành tiền = round(số lượng × đơn giá), tính CHÍNH XÁC bằng BigInt (DATA_MODEL §7).
 * Ví dụ: 0,375 kg × 32.000 ₫ = 12.000 ₫; 1,333 kg × 50.000 ₫ = 66.650 ₫.
 */
export function lineAmount(quantity: DecimalString, unitPrice: Vnd): Vnd {
  assertVnd(unitPrice, 'Đơn giá')
  const { units, scale } = parseDecimal(quantity)
  const product = units * BigInt(unitPrice)
  const divisor = 10n ** BigInt(scale)
  const negative = product < 0n
  const abs = negative ? -product : product
  let result = abs / divisor
  if ((abs % divisor) * 2n >= divisor) result += 1n
  const value = Number(negative ? -result : result)
  assertVnd(value, 'Thành tiền')
  return value === 0 ? 0 : value
}
