/**
 * Bản triển khai trên máy chủ (Docker + Caddy HTTPS): đăng nhập thật → các màn chính mở được, không vi phạm chính sách
 * nội dung (CSP) hay lỗi trình duyệt; header bảo mật đúng; Service Worker cài được (POS tải lại trang khi mất mạng).
 * CHỈ ĐỌC — không mở ca, không bán, không sửa gì.
 */
import { expect, test } from '@playwright/test'

const TK = process.env.RSMART_TK ?? 'chu_cua_hang'
const MK = process.env.RSMART_MK ?? ''
const SHOTS = 'screenshots'

test('đăng nhập qua HTTPS, đi qua các màn chính: không lỗi CSP / trình duyệt, Service Worker sẵn sàng', async ({
  page,
}) => {
  test.skip(!MK, 'Đặt RSMART_MK (mật khẩu tài khoản RSMART_TK) để chạy')
  const loi: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') loi.push(`console: ${m.text()}`)
  })
  page.on('pageerror', (e) => loi.push(`pageerror: ${e.message}`))
  page.on('response', (r) => {
    if (r.status() >= 400) loi.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`)
  })
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP chặn ${e.violatedDirective}: ${e.blockedURI}`)
    })
  })

  const home = await page.request.get('/')
  expect(home.headers()['content-security-policy']).toContain("script-src 'self'")
  expect(home.headers()['strict-transport-security']).toContain('max-age=')
  expect(home.headers()['x-frame-options']).toBe('DENY')
  expect((await page.request.get('/mockServiceWorker.js')).headers()['content-type']).toContain('text/html')

  await page.goto('/dang-nhap')
  await page.getByLabel('Tên đăng nhập').fill(TK)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(MK)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await expect(page).not.toHaveURL(/dang-nhap/)

  for (const [url, chu] of [
    ['/', /Tổng quan/],
    ['/hang-hoa', /Hàng hóa/],
    ['/ai/du-bao', /Dự báo/],
    ['/thiet-lap/sao-luu', /Sao lưu/],
  ] as const) {
    await page.goto(url)
    await expect(page.getByText(chu).first(), url).toBeVisible()
    await page.waitForLoadState('networkidle')
  }
  await page.screenshot({ path: `${SHOTS}/trien-khai-01-sao-luu.png` })

  await page.goto('/ban-hang')
  await expect(page.locator('body')).toContainText(/ca|Bán hàng/i)
  await page.waitForFunction(
    async () => {
      const reg = await navigator.serviceWorker.getRegistration()
      return Boolean(reg?.active) && (await caches.keys()).some((k) => k.startsWith('rsmart-app-'))
    },
    undefined,
    { timeout: 30_000 },
  )
  await page.screenshot({ path: `${SHOTS}/trien-khai-02-ban-hang.png` })

  expect(loi, loi.join('\n')).toEqual([])
})
