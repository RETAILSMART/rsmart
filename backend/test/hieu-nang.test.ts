/**
 * Thời gian phản hồi của MỌI API đọc trên MongoDB (danh sách endpoint lấy từ chính bộ sinh hợp đồng API → endpoint mới
 * tự được đo). Mục đích: bắt mẫu "đọc lại cả collection cho từng dòng" — vô hại ở bản demo (dữ liệu trong RAM) nhưng
 * chậm gấp nhiều lần trên MongoDB. Ngưỡng rộng (máy dev 8 GB) để chỉ bắt lỗi thật, không chập chờn.
 */
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { collectEndpoints } from '../../frontend/scripts/api-contract-lib.ts'
import { ROOT_DIR } from '../src/config.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

/** Ngưỡng trung vị / endpoint (ms). Các API thường 10–60 ms; lỗi đọc lặp theo dòng cho 250+ ms. */
const BUDGET_MS = 200

const SAMPLE: Record<string, string> = {
  '/san-pham/:maSKU': '/san-pham/SP000001',
  '/san-pham/:maSKU/lich-su-gia': '/san-pham/SP000001/lich-su-gia',
  '/san-pham/:maSKU/the-kho': '/san-pham/SP000001/the-kho',
  '/ai/san-pham/:maSKU': '/ai/san-pham/SP000001',
  '/khach-hang/:ma': '/khach-hang/KH000001',
  '/nha-cung-cap/:ma': '/nha-cung-cap/NCC034',
  '/nha-cung-cap/:ma/cong-no': '/nha-cung-cap/NCC034/cong-no',
  '/nha-cung-cap/:ma/san-pham': '/nha-cung-cap/NCC034/san-pham',
  '/phieu-nhap/:ma': '/phieu-nhap/PN000001',
  '/khuyen-mai/:ma': '/khuyen-mai/KM_CH001_001',
}

let be: TestBackend
let cookie: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_hieu_nang', { demoCustomers: true })
  cookie = await login(be.app, 'chu_cua_hang')
})
afterAll(async () => be?.close())

describe('Hiệu năng API đọc trên MongoDB', () => {
  it(`mọi GET có trung vị < ${BUDGET_MS} ms (dữ liệu seed + 300 khách)`, async () => {
    const { endpoints } = collectEndpoints(path.join(ROOT_DIR, 'frontend'))
    const gets = endpoints.filter((e) => e.method === 'GET').map((e) => SAMPLE[e.path] ?? e.path)
    expect(gets.length).toBeGreaterThan(50)
    const rows: Array<{ path: string; status: number; ms: number }> = []
    for (const p of gets) {
      const times: number[] = []
      let status = 0
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now()
        const res = await be.app.inject({ method: 'GET', url: `/api/v1${p}`, headers: { cookie } })
        times.push(performance.now() - t0)
        status = res.statusCode
      }
      rows.push({ path: p, status, ms: Math.round(times.sort((a, b) => a - b)[1] as number) })
    }
    rows.sort((a, b) => b.ms - a.ms)
    console.log(rows.map((r) => `${String(r.ms).padStart(5)} ms  ${r.status}  ${r.path}`).join('\n'))
    expect(rows.filter((r) => r.ms >= BUDGET_MS).map((r) => `${r.path}: ${r.ms} ms`)).toEqual([])
  })
})
