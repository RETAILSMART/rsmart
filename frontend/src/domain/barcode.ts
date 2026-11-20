/**
 * Mã vạch (DATA_MODEL §3, check_seed I-03).
 * - Mã chính & mã đơn vị quy đổi: EAN-13 đúng số kiểm tra. Mã nội bộ dùng dải 2xx (GS1 dành cho lưu hành nội bộ):
 *   đơn vị cơ bản `200` + số SKU 9 chữ số; đơn vị quy đổi `201` + số SKU 6 chữ số + hệ số 3 chữ số.
 * - Mã phụ (mã nhà sản xuất): 8–14 chữ số; nếu là EAN-8/EAN-13 thì phải đúng số kiểm tra.
 */

/** Số kiểm tra GS1 cho phần thân (EAN-8: 7 số, EAN-13: 12 số, GTIN-14: 13 số). */
export function gs1CheckDigit(body: string): number {
  if (!/^\d+$/.test(body)) throw new Error(`Thân mã vạch phải là chữ số: "${body}"`)
  let sum = 0
  // Tính từ phải sang trái: vị trí lẻ (sát số kiểm tra) nhân 3
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i])
    sum += i % 2 === 0 ? digit * 3 : digit
  }
  return (10 - (sum % 10)) % 10
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && gs1CheckDigit(code.slice(0, 12)) === Number(code[12])
}

/** Mã phụ: 8–14 chữ số; độ dài 8/13/14 (EAN-8, EAN-13, GTIN-14) phải đúng số kiểm tra. */
export function isValidSecondaryBarcode(code: string): boolean {
  if (!/^\d{8,14}$/.test(code)) return false
  if ([8, 13, 14].includes(code.length)) return gs1CheckDigit(code.slice(0, -1)) === Number(code.at(-1))
  return true
}

const skuNumber = (maSKU: string): number => {
  const m = /^SP(\d{6})$/.exec(maSKU)
  if (!m) throw new Error(`Mã hàng không hợp lệ: ${maSKU}`)
  return Number(m[1])
}

/** Mã vạch nội bộ của đơn vị cơ bản: SP000720 → 2000000007205. */
export function internalBarcode(maSKU: string): string {
  const body = `200${String(skuNumber(maSKU)).padStart(9, '0')}`
  return body + gs1CheckDigit(body)
}

/** Mã vạch nội bộ của đơn vị quy đổi: SP000580 × 24 → 2010005800244. Hệ số phải là số nguyên 2–999. */
export function internalUnitBarcode(maSKU: string, heSoQuyDoi: number): string {
  if (!Number.isInteger(heSoQuyDoi) || heSoQuyDoi < 2 || heSoQuyDoi > 999) {
    throw new Error(`Hệ số quy đổi để sinh mã nội bộ phải là số nguyên 2–999, nhận ${heSoQuyDoi}`)
  }
  const body = `201${String(skuNumber(maSKU)).padStart(6, '0')}${String(heSoQuyDoi).padStart(3, '0')}`
  return body + gs1CheckDigit(body)
}
