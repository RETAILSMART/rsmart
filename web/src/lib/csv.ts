/**
 * Xuất CSV mở được bằng Excel tiếng Việt: UTF-8 có BOM (để Excel nhận đúng dấu), xuống dòng CRLF (RFC 4180).
 * - Ô chứa dấu phẩy, ngoặc kép, xuống dòng hoặc khoảng trắng đầu/cuối → bọc trong ngoặc kép, ngoặc kép nhân đôi.
 * - Chống chèn công thức (CSV injection, OWASP): chuỗi bắt đầu bằng = + - @ tab CR → thêm dấu nháy đơn phía trước.
 *   Số (kiểu number) giữ nguyên để Excel tính toán được.
 */
export type CsvCell = string | number | boolean | null | undefined

const FORMULA_START = /^[=+\-@\t\r]/
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Không xuất được số ${value}`)
    return String(value)
  }
  let text = String(value)
  if (FORMULA_START.test(text)) text = `'${text}`
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(headers: readonly string[], rows: ReadonlyArray<readonly CsvCell[]>): string {
  const lines = [headers, ...rows].map((row) => {
    if (row.length !== headers.length) throw new Error(`Dòng có ${row.length} cột, cần ${headers.length}`)
    return row.map(csvCell).join(',')
  })
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** Tải một file văn bản về máy người dùng (tạo Blob, bấm link ẩn, giải phóng URL). */
export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
