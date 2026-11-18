import { describe, expect, it } from 'vitest'
import { gs1CheckDigit, internalBarcode } from './barcode.ts'
import { EAN13_MODULES, ean13Modules, isGuardModule } from './ean13.ts'

// Bảng GS1 viết tay độc lập với mã nguồn (không suy ra từ nhau) để giải mã ngược
// prettier-ignore
const L: Record<string, number> = {
  '0001101': 0, '0011001': 1, '0010011': 2, '0111101': 3, '0100011': 4,
  '0110001': 5, '0101111': 6, '0111011': 7, '0110111': 8, '0001011': 9,
}
// prettier-ignore
const G: Record<string, number> = {
  '0100111': 0, '0110011': 1, '0011011': 2, '0100001': 3, '0011101': 4,
  '0111001': 5, '0000101': 6, '0010001': 7, '0001001': 8, '0010111': 9,
}
// prettier-ignore
const R: Record<string, number> = {
  '1110010': 0, '1100110': 1, '1101100': 2, '1000010': 3, '1011100': 4,
  '1001110': 5, '1010000': 6, '1000100': 7, '1001000': 8, '1110100': 9,
}
// prettier-ignore
const FIRST: Record<string, number> = {
  LLLLLL: 0, LLGLGG: 1, LLGGLG: 2, LLGGGL: 3, LGLLGG: 4, LGGLLG: 5, LGGGLL: 6, LGLGLG: 7, LGLGGL: 8, LGGLGL: 9,
}

function decode(m: string): string {
  expect(m.slice(0, 3)).toBe('101')
  expect(m.slice(45, 50)).toBe('01010')
  expect(m.slice(92)).toBe('101')
  let parity = ''
  let left = ''
  for (let i = 0; i < 6; i++) {
    const c = m.slice(3 + i * 7, 10 + i * 7)
    if (c in L) {
      parity += 'L'
      left += L[c]
    } else {
      parity += 'G'
      left += G[c]
    }
  }
  let right = ''
  for (let i = 0; i < 6; i++) right += R[m.slice(50 + i * 7, 57 + i * 7)]
  return `${FIRST[parity]}${left}${right}`
}

describe('EAN-13 → mô-đun vạch', () => {
  it('giải mã ngược theo bảng GS1 ra đúng mã, đủ 95 mô-đun', () => {
    const codes = [
      internalBarcode('SP000001'),
      internalBarcode('SP000720'),
      '8934567000116',
      '4006381333931',
      ...Array.from({ length: 10 }, (_, k) => {
        const body = `${k}93456700${String(k).padStart(3, '0')}`
        return body + gs1CheckDigit(body)
      }),
    ]
    for (const c of codes) {
      const m = ean13Modules(c)
      expect(m).toHaveLength(EAN13_MODULES)
      expect(decode(m)).toBe(c)
    }
  })

  it('mã sai số kiểm tra / không đủ 13 số → từ chối', () => {
    expect(() => ean13Modules('8934567000117')).toThrow('EAN-13')
    expect(() => ean13Modules('123')).toThrow('EAN-13')
  })

  it('vạch bảo vệ: 3 đầu, 5 giữa, 3 cuối', () => {
    expect(Array.from({ length: 95 }, (_, i) => i).filter(isGuardModule)).toHaveLength(11)
  })
})
