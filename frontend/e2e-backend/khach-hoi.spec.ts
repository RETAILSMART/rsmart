/**
 * Khách hỏi mà hết hàng trên trình duyệt + backend thật (chủ dự án chốt 18/11/2026): thu ngân quét hàng hết → POS nhắc
 * F7 → ghi số lượng khách cần; ghi hàng chưa kinh doanh; chủ cửa hàng xem báo cáo riêng và ô trên Tổng quan.
 */
import { expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc, doiNguoiDung } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'

test('F7 ghi khách hỏi mà hết hàng → báo cáo + Tổng quan', async ({ page }) => {
  await batDauTuDuLieuGoc(page, test.info(), { tenDangNhap: 'thu_ngan_1' })
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('0')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('SP000003') // chỉ còn lô hết hạn → hết hàng có thể bán
  await search.press('Enter')
  await expect(page.getByText(/đã hết hàng — khách không mua được thì bấm F7/)).toBeVisible()

  await page.keyboard.press('F7')
  const dialog = page.getByRole('dialog').filter({ hasText: 'Khách hỏi mà hết hàng (F7)' })
  await expect(dialog.getByText('Hết hàng', { exact: true })).toBeVisible()
  await dialog.getByLabel('Số lượng khách cần').fill('3')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/fb31-01-khach-hoi-f7.png` })
  await dialog.getByLabel('Số lượng khách cần').press('Enter')
  await expect(page.getByText(/Đã ghi khách hỏi: /)).toBeVisible()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: 'Khách hỏi mà hết hàng (F7)' }).click()
  await dialog.getByRole('combobox', { name: 'Hàng khách hỏi' }).fill('Pin AAA Panasonic')
  await page.getByText('Hàng chưa kinh doanh: “Pin AAA Panasonic”').click()
  await dialog.getByRole('button', { name: 'Ghi lại (Enter)' }).click()
  await expect(page.getByText('Đã ghi khách hỏi: Pin AAA Panasonic')).toBeVisible()

  await doiNguoiDung(page, test.info(), {
    vaiTroDemo: /Chủ cửa hàng/,
    tenDangNhap: 'chu_cua_hang',
    hienThi: 'Chủ cửa hàng · Chủ cửa hàng',
  })
  await page.goto('/bao-cao/khach-hoi-het-hang')
  await expect(page.getByRole('row', { name: /SP000003.*1.*3/ })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Pin AAA Panasonic', exact: true })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/fb31-02-bao-cao-khach-hoi.png`, fullPage: true })
  await page.goto('/')
  await expect(page.getByRole('link', { name: '2 lần' })).toBeVisible()
})
