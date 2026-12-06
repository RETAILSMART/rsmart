/** docs/api-contract.md luôn khớp mã nguồn; giao diện chỉ gọi endpoint có thật; endpoint nào cũng kiểm quyền. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildApiContract, clientCalls, collectEndpoints } from './api-contract-lib.ts'

const webDir = path.resolve(import.meta.dirname, '..')

describe('hợp đồng API (Phase 3 · UI freeze)', () => {
  it('docs/api-contract.md đúng bằng bản sinh từ mã nguồn — đổi API thì chạy "npm run contract"', () => {
    const onDisk = readFileSync(path.resolve(webDir, '../docs/api-contract.md'), 'utf8')
    expect(onDisk === buildApiContract(webDir), 'Tài liệu lệch mã nguồn: chạy `npm run contract`').toBe(true)
  })

  it('mọi lời gọi API của giao diện đều có endpoint tương ứng', () => {
    const { endpoints } = collectEndpoints(webDir)
    const toRe = (p: string) =>
      new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '[^/]+')}$`)
    const missing = clientCalls(webDir).filter((c) => {
      const [m, p] = [c.slice(0, c.indexOf(' ')), c.slice(c.indexOf(' ') + 1)]
      return !endpoints.some((e) => e.method === m && (toRe(e.path).test(p) || toRe(p).test(e.path)))
    })
    expect(missing).toEqual([])
  })

  it('endpoint nào cũng kiểm quyền, trừ các endpoint chỉ cần đăng nhập đã liệt kê', () => {
    const PUBLIC = [
      // Đăng nhập (backend): công khai, hoặc chỉ cần đã đăng nhập (đổi mật khẩu của chính mình)
      'DELETE /phien',
      'POST /phien',
      'POST /tai-khoan/doi-mat-khau',
      // Trợ lý · C3 (backend): chỉ cần đăng nhập — công cụ của Claude tự kiểm quyền ở từng API đọc
      'POST /tro-ly/hoi',
      'GET /tro-ly/trang-thai',
      // SePay (backend): trạng thái chỉ cần đăng nhập (không có khóa); webhook xác thực bằng khóa riêng "Apikey …"
      'GET /sepay/trang-thai',
      'POST /sepay/webhook',
      'GET /tai-khoan/hien-tai',
      'GET /vai-tro',
      'GET /cau-hinh',
      'GET /cua-hang/hien-tai',
      'GET /nhom-khach-hang',
    ]
    const { endpoints } = collectEndpoints(webDir)
    expect(endpoints.filter((e) => !e.quyen.length).map((e) => `${e.method} ${e.path}`)).toEqual(PUBLIC)
    expect(endpoints.length).toBeGreaterThan(90)
    // Chỉ đăng nhập/đăng xuất được gọi khi chưa đăng nhập
    expect(endpoints.filter((e) => e.congKhai).map((e) => `${e.method} ${e.path}`)).toEqual([
      'DELETE /phien',
      'POST /phien',
      'POST /sepay/webhook',
    ])
  })
})
