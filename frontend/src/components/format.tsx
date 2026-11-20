import { type IsoInstant, type LocalDate, formatInstant, formatLocalDate } from '../domain/date.ts'
import type { DecimalString } from '../domain/decimal.ts'
import { type Vnd, formatVnd } from '../domain/money.ts'
import { formatQuantity } from '../domain/uom.ts'

/** Tiền VND: "1.225.000 ₫" (chữ số đều nhau để cột thẳng hàng). */
export function MoneyText({ value, symbol = true }: { value: Vnd; symbol?: boolean }) {
  return <span className="rs-num">{formatVnd(value, { symbol })}</span>
}

/** Số lượng theo đơn vị: "1.250,5 Kilogram". */
export function QtyText({ value, unit }: { value: DecimalString; unit?: string }) {
  return (
    <span className="rs-num">
      {formatQuantity(value)}
      {unit ? ` ${unit}` : ''}
    </span>
  )
}

/** Ngày nghiệp vụ "dd/MM/yyyy" hoặc thời điểm "dd/MM/yyyy HH:mm" (giờ VN). */
export function DateText({ date, instant }: { date?: LocalDate | null; instant?: IsoInstant | null }) {
  if (date) return <span className="rs-num">{formatLocalDate(date)}</span>
  if (instant) return <span className="rs-num">{formatInstant(instant)}</span>
  return <span aria-label="Không có">—</span>
}
