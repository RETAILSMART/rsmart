/**
 * VietQR động trên Chromium thật: chủ cửa hàng khai tài khoản nhận tiền ở Thiết lập › Cửa hàng (thấy QR thử 1.000đ) →
 * POS thanh toán chuyển khoản hiện VietQR đúng số tiền, ngân hàng, tài khoản, nội dung.
 */
import { expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'

test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('khai tài khoản → QR thử 1.000đ → POS chuyển khoản hiện VietQR', async ({ page }) => {
  await page.goto('/thiet-lap/cua-hang')
  await page.getByLabel('Nhận chuyển khoản qua VietQR').check()
  await page.getByLabel('Ngân hàng').click()
  await page.keyboard.type('Vietcombank')
  await page.keyboard.press('Enter')
  await page.getByLabel('Số tài khoản').fill('0123456789')
  await page.getByLabel('Tên chủ tài khoản').fill('Nguyễn Văn Đức')
  await expect(page.getByLabel('Tên chủ tài khoản')).toHaveValue('NGUYEN VAN DUC')
  const qrThu = page.getByLabel('QR thử 1.000đ')
  await expect(qrThu).toBeVisible()
  // QR phải vuông (bị bóp méo thì app ngân hàng không quét được)
  const box = await qrThu.boundingBox()
  expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(2)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/p7-06-vietqr-thiet-lap.png`, fullPage: true })
  await page.getByRole('button', { name: 'Lưu' }).click()
  await expect(page.getByText('Đã lưu thông tin cửa hàng')).toBeVisible()

  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('0')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('SP000001')
  await search.press('Enter')
  await expect(page.getByLabel('Khách cần trả')).toHaveText(/22\.000/)
  await page.getByRole('button', { name: 'Thanh toán (F9)' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Chuyển khoản', { exact: true }).click()
  await expect(dialog.getByLabel('Mã VietQR')).toBeVisible()
  const qr = await dialog.getByLabel('Mã VietQR').boundingBox()
  expect(Math.abs((qr?.width ?? 0) - (qr?.height ?? 1))).toBeLessThan(2)
  await expect(dialog.getByText('Vietcombank · 0123456789')).toBeVisible()
  await expect(dialog.getByText(/^RSM [0-9A-F]{8}$/)).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/p7-07-vietqr-thanh-toan.png` })
  await dialog.getByRole('button', { name: /Hoàn tất thanh toán/ }).click()
  await expect(page.getByText(/Đã thanh toán HD\d{6}/)).toBeVisible()
})
