/**
 * Máy chủ phục vụ giao diện bản build (POS tải lại trang khi mất mạng — Service Worker cần giao diện và API cùng một
 * địa chỉ): file trong /assets/ lưu lâu dài, index.html / Service Worker / danh sách file luôn kiểm bản mới, đường dẫn
 * trang → index.html, không lộ file ngoài thư mục, không phục vụ file mô phỏng API, API không bị ảnh hưởng.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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
