/**
 * Máy chủ phục vụ giao diện bản build (POS tải lại trang khi mất mạng — Service Worker cần giao diện và API cùng một
 * địa chỉ): file trong /assets/ lưu lâu dài, index.html / Service Worker / danh sách file luôn kiểm bản mới, đường dẫn
 * trang → index.html, không lộ file ngoài thư mục, không phục vụ file mô phỏng API, API không bị ảnh hưởng.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY, createRateLimiter } from '../src/app.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
const dir = mkdtempSync(path.join(tmpdir(), 'rsmart-web-'))

beforeAll(async () => {
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>RSMart</title>')
  mkdirSync(path.join(dir, 'assets'))
  writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)')
  writeFileSync(path.join(dir, 'pos-sw.js'), 'self.addEventListener("fetch", () => {})')
  writeFileSync(path.join(dir, 'sw-manifest.json'), '{"build":"x","files":[]}')
  writeFileSync(path.join(dir, 'mockServiceWorker.js'), '// msw')
  writeFileSync(path.join(path.dirname(dir), 'bi-mat-rsmart.txt'), 'không được lộ')
  be = await startBackend('rsmart_test_giao_dien', { webDir: dir })
})
afterAll(async () => be?.close())

const get = (url: string, cookie?: string) =>
  be.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} })

describe('Máy chủ phục vụ giao diện', () => {
  it('trang chủ và đường dẫn trang → index.html, không lưu đệm lâu', async () => {
    for (const url of ['/', '/ban-hang', '/hang-hoa/ton-dau-ky?x=1']) {
      const r = await get(url)
      expect(r.statusCode, url).toBe(200)
      expect(r.headers['content-type']).toContain('text/html')
      expect(r.headers['cache-control']).toBe('no-cache')
      expect(r.body).toContain('<title>RSMart</title>')
    }
  })

  it('file có mã băm lưu lâu dài; Service Worker và danh sách file luôn kiểm bản mới', async () => {
    const js = await get('/assets/index-abc123.js')
    expect(js.statusCode).toBe(200)
    expect(js.headers['content-type']).toContain('text/javascript')
    expect(js.headers['cache-control']).toContain('immutable')
    const sw = await get('/pos-sw.js')
    expect(sw.headers['content-type']).toContain('text/javascript')
    expect(sw.headers['cache-control']).toBe('no-cache')
    const mf = await get('/sw-manifest.json')
    expect(mf.headers['content-type']).toContain('application/json')
    expect(mf.headers['cache-control']).toBe('no-cache')
  })

  it('không lộ file ngoài thư mục, không phục vụ file mô phỏng API', async () => {
    for (const url of [
      '/../bi-mat-rsmart.txt',
      '/%2e%2e/bi-mat-rsmart.txt',
      '/assets/..%2f..%2fbi-mat-rsmart.txt',
      '/mockServiceWorker.js',
      '/%E0%A4%A',
    ]) {
      const r = await get(url)
      expect(r.body, url).not.toContain('không được lộ')
      expect(r.body, url).not.toContain('// msw')
    }
  })

  it('API và kiểm tra sống không bị ảnh hưởng', async () => {
    expect((await get('/healthz')).json()).toEqual({ ok: true })
    const cookie = await login(be.app, 'chu_cua_hang')
    const me = await get('/api/v1/tai-khoan/hien-tai', cookie)
    expect(me.statusCode).toBe(200)
    const sai = await get('/api/khong-co')
    expect(sai.statusCode).toBe(404)
    expect(sai.json().error.code).toBe('KHONG_TIM_THAY_API')
  })
})

describe('Máy chủ ra Internet: header bảo mật + giới hạn yêu cầu', () => {
  it('trang có chính sách nội dung (chỉ mã của RSMart, không nhúng trang khác); API không cần', async () => {
    const html = await get('/')
    expect(html.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY)
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'")
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/script-src[^;]*unsafe/)
    const api = await get('/api/v1/tai-khoan/hien-tai')
    expect(api.headers['content-security-policy']).toBeUndefined()
    for (const r of [html, api, await get('/healthz')]) {
      expect(r.headers['x-frame-options']).toBe('DENY')
      expect(r.headers['x-content-type-options']).toBe('nosniff')
      expect(r.headers['referrer-policy']).toBe('same-origin')
      // Chưa chạy sau HTTPS (RSMART_COOKIE_SECURE) → không gửi HSTS
      expect(r.headers['strict-transport-security']).toBeUndefined()
    }
  })

  it('giới hạn theo IP trong cửa sổ 1 phút, báo số giây chờ; IP khác không ảnh hưởng; 0 = tắt', () => {
    let t = 0
    const lim = createRateLimiter(3, () => t)
    expect([1, 2, 3].map(() => lim('1.1.1.1').ok)).toEqual([true, true, true])
    t = 20_000
    expect(lim('1.1.1.1')).toEqual({ ok: false, retryAfterSec: 40 })
    expect(lim('2.2.2.2').ok).toBe(true)
    t = 60_000
    expect(lim('1.1.1.1').ok).toBe(true)
    const off = createRateLimiter(0)
    expect(Array.from({ length: 10 }, () => off('x').ok).every(Boolean)).toBe(true)
  })
})
