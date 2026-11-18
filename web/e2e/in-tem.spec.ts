/**
 * In tem mã vạch trên Chromium thật (P0 — chủ dự án chốt 18/11/2026): chọn hàng ở Danh sách hàng hóa → hộp in tem → xem
 * trước; xuất PDF bằng chính cơ chế in của trình duyệt (khổ trang theo @page của tem) để kiểm tra tem in ra.
 */
import { expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'

test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('in tem: chọn 2 hàng, thùng × 2 + gói × 1 → PDF đúng 3 trang khổ tem', async ({ page, browserName }) => {
  await page.goto('/hang-hoa?q=SP000580')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(1)
  await page.locator('tr[data-row-key="SP000580"] input[type=checkbox]').check()
  await page.getByRole('searchbox', { name: 'Tìm hàng hóa' }).fill('SP000001')
  await page.getByRole('searchbox', { name: 'Tìm hàng hóa' }).press('Enter')
  await expect(page.locator('tr[data-row-key="SP000001"]')).toBeVisible()
  await page.locator('tr[data-row-key="SP000001"] input[type=checkbox]').check()
  await page.getByRole('button', { name: /In tem \(2\)/ }).click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Đơn vị tem SP000580' }).click()
  await page.getByTitle('Thùng').click()
  await dialog.getByRole('spinbutton', { name: 'Số tem SP000580' }).fill('2')
  await expect(dialog.getByRole('button', { name: /In 3 tem/ })).toBeEnabled()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/p7-03-in-tem.png` })

  // In thật = PDF theo khổ @page của tem (chỉ Chromium hỗ trợ page.pdf)
  test.skip(browserName !== 'chromium', 'page.pdf chỉ có trên Chromium')
  await page.emulateMedia({ media: 'print' })
  await page.locator('.rs-tem-in').screenshot({ path: `${SHOTS}/p7-05-tem-khi-in.png` })
  const pdf = await page.pdf({
    path: `${SHOTS}/p7-04-tem-40x30.pdf`,
    preferCSSPageSize: true,
    printBackground: true,
  })
  const trang = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  expect(trang).toBe(3)
  const mediaBox = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString('latin1'))
  // 40 × 30 mm = 113,4 × 85 pt
  expect(Math.round(Number(mediaBox?.[1]))).toBe(113)
  expect(Math.round(Number(mediaBox?.[2]))).toBe(85)
})
