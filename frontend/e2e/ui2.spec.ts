import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'
test.setTimeout(120_000)

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    // 4xx/5xx do chính test cố ý gây ra (thiếu hàng…) được trình duyệt log — không tính là lỗi ứng dụng
    if (m.type() === 'error' && !/status of (40\d|409|500)/.test(m.text())) errors.push(m.text())
  })
  return errors
}

/** Bản demo: dữ liệu demo gốc; backend thật: dựng lại DB tạm từ seed + đăng nhập chủ cửa hàng (e2e/batDau.ts). */
test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('bán hàng trọn vẹn: mở ca → quét hàng → thanh toán → in → trả hàng → kết ca', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await expect(search).toBeVisible()

  // Gõ mã hàng + Enter (như máy quét), rồi quét mã vạch thùng Coca → dòng đơn vị Thùng
  await search.fill('SP000001')
  await search.press('Enter')
  await expect(page.getByText('Bánh La Gustosa nhân kem hương dừa')).toBeVisible()
  await search.fill('2010005800244')
  await search.press('Enter')
  await expect(page.getByLabel(/^Đơn vị .*Coca/i)).toBeVisible()
  await expect(page.locator('.ant-select', { has: page.getByLabel(/^Đơn vị .*Coca/i) })).toContainText(
    'Thùng',
  )
  await page.keyboard.press('F2')
  await expect(search).toBeFocused()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/18-pos-gio-hang-1366.png` })

  // F9 → thanh toán tiền mặt, khách đưa 500.000
  await page.keyboard.press('F9')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Thanh toán — khách cần trả 310\.000/)).toBeVisible()
  await dialog.getByLabel('Tiền khách đưa').fill('500000')
  await expect(dialog.getByText('Tiền thừa trả khách: 190.000 ₫')).toBeVisible()
  await page.waitForTimeout(400) // chờ hiệu ứng mở cửa sổ
  await page.screenshot({ path: `${SHOTS}/19-pos-thanh-toan-1366.png` })
  await dialog.getByLabel('Tiền khách đưa').press('Enter')
  await expect(page.getByText('Đã thanh toán HD000001')).toBeVisible()
  await expect(page.getByLabel('Hóa đơn HD000001')).toContainText('KHÁCH CẦN TRẢ')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/20-pos-hoa-don-in-1366.png` })
  await page.getByRole('button', { name: 'Đóng (Esc)' }).click()
  await expect(page.getByLabel('Khách cần trả')).toHaveText('0 ₫')

  // Hóa đơn xuất hiện ở Giao dịch → Hóa đơn; trả 1 gói bánh
  await page.goto('/giao-dich/hoa-don')
  await page.locator('tr[data-row-key="HD000001"]').getByText('HD000001').click()
  await page.getByRole('button', { name: /Trả hàng/ }).click()
  await expect(page).toHaveURL(/tra-hang\/tao-moi\?hoaDon=HD000001/)
  await page.getByLabel('Số lượng trả dòng 2').fill('1')
  await expect(page.locator('.rs-doc-summary')).toContainText('22.000 ₫')
  await page.screenshot({ path: `${SHOTS}/21-tra-hang-1366.png` })
  await page.getByRole('button', { name: /Hoàn tiền 22\.000/ }).click()
  await page.getByRole('button', { name: 'Hoàn tiền', exact: true }).click()
  await expect(page).toHaveURL(/tra-hang\/TH000001$/)

  // Kết ca: tiền mặt dự kiến = 500.000 + 310.000 − 22.000
  await page.goto('/ban-hang/ket-ca')
  await expect(page.getByText('788.000 ₫').first()).toBeVisible()
  await page.getByLabel('Tiền mặt đếm thực tế').fill('788000')
  await expect(page.getByText('Khớp tiền mặt')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Kết ca', exact: true })).toBeEnabled()
  await page.waitForTimeout(400) // chờ hiệu ứng đổi màu nút (0,2 s) xong mới chụp
  await page.screenshot({ path: `${SHOTS}/22-ket-ca-1366.png` })
  await page.getByRole('button', { name: 'Kết ca', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Kết ca', exact: true }).click()
  await expect(page.locator('.ant-result-title')).toHaveText('Đã kết ca CA000001')
  expect(errors, errors.join('\n')).toEqual([])
})

test('bia: hỏi xác nhận đủ 18 tuổi khi thêm; hàng chưa nhập kho thì máy chủ chặn bán', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('0')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('bia tiger')
  await page.locator('.ant-select-item-option', { hasText: 'Bia Tiger lon 330ml' }).click()
  await expect(page.getByRole('dialog')).toContainText('Khách mua từ 18 tuổi trở lên?')
  await page.screenshot({ path: `${SHOTS}/23-pos-xac-nhan-tuoi-1366.png` })
  await page.keyboard.press('Enter')
  await expect(page.getByText('Đã xác nhận khách từ 18 tuổi')).toBeVisible()
  await expect(page.getByText(/Chỉ còn 0/)).toBeVisible() // cảnh báo tại dòng: chưa có hàng
  await page.keyboard.press('F9')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Hoàn tất thanh toán/ })
    .click()
  await expect(page.getByText(/thiếu 1/)).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})
