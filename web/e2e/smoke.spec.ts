import { type Page, expect, test } from '@playwright/test'

const SHOTS = 'screenshots'

/** Thu mọi lỗi/cảnh báo console & lỗi JS của trang — test fail nếu có lỗi. */
function watchConsole(page: Page) {
  const errors: string[] = []
  const warnings: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
    if (m.type() === 'warning') warnings.push(m.text())
  })
  return { errors, warnings }
}

test('khung ứng dụng: header, cửa hàng từ API, menu, điều hướng', async ({ page }) => {
  const log = watchConsole(page)
  await page.goto('/')
  await expect(page).toHaveURL(/\/tong-quan$/)
  await expect(page.getByText('120 Tôn Đức Thắng, Đà Nẵng')).toBeVisible()
  await expect(page.getByText('Mở cửa 24/7')).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Menu chính' })
  const cta = nav.getByRole('link', { name: /Bán hàng/ })
  await expect(cta).toBeVisible()
  await expect(cta).toHaveAttribute('target', '_blank')
  await page.screenshot({ path: `${SHOTS}/01-tong-quan-1366.png`, fullPage: true })

  await nav.getByText('Hàng hóa', { exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Kiểm kho' }).click()
  await expect(page).toHaveURL(/\/hang-hoa\/kiem-kho$/)
  await expect(page.getByText(/Sprint UI-1/)).toBeVisible()
  // Đúng 1 mục cấp trên được chọn: nhóm "Hàng hóa"; "Tổng quan" không còn được chọn
  await page.mouse.move(683, 600)
  await expect(nav.locator('.ant-menu-submenu-selected')).toHaveCount(1)
  await expect(nav.locator('.ant-menu-submenu-selected')).toContainText('Hàng hóa')
  await expect(nav.locator('.ant-menu-item-selected')).toHaveCount(0)
  await page.waitForTimeout(400) // chờ hiệu ứng gạch chân (0,3 s) của Ant Design kết thúc rồi mới chụp
  await page.screenshot({ path: `${SHOTS}/02-menu-hang-hoa-1366.png` })

  expect(log.errors, log.errors.join('\n')).toEqual([])
  if (log.warnings.length) console.log('Cảnh báo console:\n' + log.warnings.join('\n'))
})

test('trang Giao diện & màu sắc: dữ liệu thật, font tiếng Việt, tìm kiếm', async ({ page }) => {
  const log = watchConsole(page)
  await page.goto('/thiet-lap/giao-dien')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await expect(page.getByText('696 sản phẩm')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(() => document.fonts.check('16px "Be Vietnam Pro"', 'Đặng Thị Huyền Trang')),
  ).toBe(true)
  await page.screenshot({ path: `${SHOTS}/03-giao-dien-1366.png`, fullPage: true })

  await page.getByRole('searchbox', { name: 'Tìm hàng hóa' }).fill('bia lon')
  await page.getByRole('searchbox', { name: 'Tìm hàng hóa' }).press('Enter')
  await expect(page.getByText('6 sản phẩm')).toBeVisible()
  await expect(page.locator('tr[data-row-key]')).toHaveCount(6)
  await page.locator('tr[data-row-key]').last().scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${SHOTS}/04-tim-bia-1366.png` })

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/thiet-lap/giao-dien')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.screenshot({ path: `${SHOTS}/05-giao-dien-1920.png` })

  expect(log.errors, log.errors.join('\n')).toEqual([])
  if (log.warnings.length) console.log('Cảnh báo console:\n' + log.warnings.join('\n'))
})

test('màn hình POS dùng bố cục riêng', async ({ page }) => {
  const log = watchConsole(page)
  await page.goto('/ban-hang')
  await expect(page.getByRole('button', { name: /Về trang quản lý/ })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Menu chính' })).toHaveCount(0)
  await expect(page.getByText('120 Tôn Đức Thắng, Đà Nẵng')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/06-pos-1366.png` })
  expect(log.errors, log.errors.join('\n')).toEqual([])
})
