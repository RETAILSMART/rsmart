/**
 * Mã hóa EAN-13 thành dãy 95 mô-đun (1 = vạch đen, 0 = khoảng trắng) để in tem (GS1 General Specifications §5.2.1):
 * vạch bảo vệ trái 101 · 6 số trái (bộ L/G theo số đầu) · vạch giữa 01010 · 6 số phải (bộ R) · vạch bảo vệ phải 101.
 */
import { isValidEan13 } from './barcode.ts'

/** Bộ L (parity lẻ); R = đảo bit của L; G = R viết ngược. */
// prettier-ignore
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).join(''))
const G = R.map((c) => [...c].reverse().join(''))
/** Số đầu tiên quyết định bộ L/G của 6 số bên trái. */
// prettier-ignore
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

export const EAN13_MODULES = 95
/** Vùng trắng tối thiểu hai bên (mô-đun) để máy quét đọc được. */
export const EAN13_QUIET = { trai: 11, phai: 7 }

export function ean13Modules(code: string): string {
  if (!isValidEan13(code)) throw new Error(`Không phải mã EAN-13 hợp lệ: ${code}`)
  const d = [...code].map(Number)
  const parity = PARITY[d[0] as number] as string
  let out = '101'
  for (let i = 1; i <= 6; i++) {
    const n = d[i] as number
    out += (parity[i - 1] === 'L' ? L[n] : G[n]) as string
  }
  out += '01010'
  for (let i = 7; i <= 12; i++) out += R[d[i] as number] as string
  return `${out}101`
}

/** Vị trí các mô-đun của vạch bảo vệ (vẽ dài hơn, chữ số nằm giữa các vạch này). */
export function isGuardModule(i: number): boolean {
  return i < 3 || (i >= 45 && i < 50) || i >= 92
}
