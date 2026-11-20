/**
 * Đơn vị tính & hiển thị số lượng (DATA_MODEL §3).
 * Đơn vị rời (choPhepSoLe = false: LON, HOP, GOI…) → chỉ số nguyên. KG/G/L/ML → tối đa 3 chữ số thập phân.
 */
import { type DecimalString, fractionDigits, groupThousandsVi, parseDecimal } from './decimal.ts'

export interface UnitRule {
  choPhepSoLe: boolean
  soChuSoThapPhan: number
}

export function isQuantityValidForUnit(quantity: DecimalString, unit: UnitRule): boolean {
  parseDecimal(quantity)
  const digits = fractionDigits(quantity)
  return unit.choPhepSoLe ? digits <= unit.soChuSoThapPhan : digits === 0
}

/**
 * Hiển thị số lượng kiểu Việt Nam, không dùng số thực: "1250.500" → "1.250,5"; "49" → "49".
 * Không làm tròn: số lượng sai quy tắc đơn vị phải được chặn ở khâu nhập (isQuantityValidForUnit).
 */
export function formatQuantity(quantity: DecimalString): string {
  parseDecimal(quantity)
  const negative = quantity.startsWith('-')
  const body = negative ? quantity.slice(1) : quantity
  const [intPart = '0', fracRaw = ''] = body.split('.')
  const frac = fracRaw.replace(/0+$/, '')
  const intClean = intPart.replace(/^0+(?=\d)/, '')
  const text = groupThousandsVi(intClean) + (frac ? `,${frac}` : '')
  return negative && text !== '0' ? `-${text}` : text
}
