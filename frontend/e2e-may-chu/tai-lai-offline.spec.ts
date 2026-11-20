/**
 * POS tải lại trang khi mất mạng (chủ dự án chốt 18/11/2026) trên giao diện bản build do máy chủ phục vụ:
 * mở ca, chờ Service Worker giữ mã giao diện + danh mục hàng tải về máy → mất mạng → TẢI LẠI TRANG → vẫn đăng nhập,
 * vẫn đúng ca, bán được hóa đơn tạm TAM0001 → có mạng lại → tự gửi thành HD.
 */
import { expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'

test('mất mạng, tải lại trang: POS vẫn mở, vẫn đăng nhập, bán offline rồi tự gửi khi có mạng', async ({
  page,
  context,
}) => {
  await batDauTuDuLieuGoc(page, test.info(), { tenDangNhap: 'thu_ngan_1' })
  // Máy chủ không phục vụ file mô phỏng API trong bản thật
  expect((await page.request.get('/mockServiceWorker.js')).headers()['content-type']).toContain('text/html')

  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await expect(search).toBeVisible()
  await page.waitForFunction(
    () => (window.localStorage.getItem('rsmart.pos.danhMuc.v1')?.length ?? 0) > 100_000,
  )
  // Service Worker đã cài xong và giữ đủ mã giao diện; bản sao phiên + ca đã lưu trên máy
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg?.active) return false
    const keys = await caches.keys()
    return keys.some((k) => k.startsWith('rsmart-app-'))
  })
  await page.waitForFunction(() => {
    const raw = window.localStorage.getItem('rsmart.offline.cache.v1') ?? ''
    return raw.includes('"ca-lam-viec"') && raw.includes('"tai-khoan"')
  })

  await context.setOffline(true)
  await page.reload()
  await expect(search).toBeVisible()
  await expect(page.getByText('Thu ngân 1').first()).toBeVisible()
  await expect(page.getByText('Mất kết nối máy chủ — đang bán offline')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/fb30-01-tai-lai-khi-mat-mang.png` })

  await search.fill('SP000001')
  await search.press('Enter')
  await expect(page.getByLabel('Khách cần trả')).toHaveText(/22\.000/)
  await page.getByRole('button', { name: 'Thanh toán (F9)' }).click()
  await page.getByRole('button', { name: /Hoàn tất thanh toán/ }).click()
  await expect(page.getByText('Đã lưu hóa đơn offline TAM0001')).toBeVisible()
  await page.getByRole('button', { name: /Đóng \(Esc\)/ }).click()

  // Mở trang khác trong lúc mất mạng: vẫn hiện được khung ứng dụng (mã giao diện từ Service Worker)
  await page.goto('/ban-hang')
  await expect(search).toBeVisible()
  await expect(page.getByText(/1 hóa đơn chờ gửi/)).toBeVisible()

  await context.setOffline(false)
  await expect(page.getByText('Đã ghi 1 hóa đơn bán offline vào hệ thống')).toBeVisible()
  await page.goto('/giao-dich/hoa-don')
  await expect(page.getByRole('row', { name: /HD000001.*Offline/ })).toBeVisible()
})
