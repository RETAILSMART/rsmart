import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from './csv.ts'

describe('CSV', () => {
  it('BOM UTF-8 + CRLF, giữ nguyên tiếng Việt', () => {
    const out = toCsv(['Mã hàng', 'Tên hàng', 'Giá bán'], [['SP000001', 'Bánh mì Đặc biệt', 22000]])
    expect(out.startsWith('\uFEFF')).toBe(true)
    expect(out).toBe('\uFEFFMã hàng,Tên hàng,Giá bán\r\nSP000001,Bánh mì Đặc biệt,22000\r\n')
  })

  it('bọc ngoặc kép khi cần, nhân đôi ngoặc kép bên trong', () => {
    expect(csvCell('Sữa, 1L')).toBe('"Sữa, 1L"')
    expect(csvCell('Kẹo "Mút"')).toBe('"Kẹo ""Mút"""')
    expect(csvCell('dòng 1\ndòng 2')).toBe('"dòng 1\ndòng 2"')
    expect(csvCell(' cách đầu')).toBe('" cách đầu"')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(true)).toBe('true')
    expect(csvCell('1.25')).toBe('1.25')
  })

  it('chống chèn công thức Excel, nhưng số âm kiểu number giữ nguyên', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"')
    expect(csvCell('+84905')).toBe("'+84905")
    expect(csvCell('-5')).toBe("'-5")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell(-5)).toBe('-5')
    expect(() => csvCell(Number.NaN)).toThrow()
  })

  it('số cột mỗi dòng phải khớp tiêu đề', () => {
    expect(() => toCsv(['a', 'b'], [['1']])).toThrow()
  })
})
