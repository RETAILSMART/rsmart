import { readFileSync } from 'node:fs'
import { type Page, expect, test } from '@playwright/test'
import { coDinhNgayDemo } from './batDau.ts'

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

/** "Hôm nay" cố định 13/11/2026 như các spec khác của bản demo (e2e/batDau.ts). */
test.beforeEach(async ({ page }) => {
  await coDinhNgayDemo(page)
})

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

  await nav.getByText('Giao dịch', { exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Nhập hàng' }).click()
  await expect(page).toHaveURL(/\/giao-dich\/nhap-hang$/)
  await expect(page.getByRole('heading', { name: 'Nhập hàng' })).toBeVisible()
  // Đúng 1 mục cấp trên được chọn: nhóm "Giao dịch"; "Tổng quan" không còn được chọn
  await page.mouse.move(683, 600)
  await expect(nav.locator('.ant-menu-submenu-selected')).toHaveCount(1)
  await expect(nav.locator('.ant-menu-submenu-selected')).toContainText('Giao dịch')
  await expect(nav.locator('.ant-menu-item-selected')).toHaveCount(0)
  await page.waitForTimeout(400) // chờ hiệu ứng gạch chân (0,3 s) của Ant Design kết thúc rồi mới chụp
  await page.screenshot({ path: `${SHOTS}/02-menu-giao-dich-1366.png` })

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

test('hàng hóa: danh sách, lọc nhóm hàng, mở chi tiết, xuất CSV', async ({ page }) => {
  const log = watchConsole(page)
  await page.goto('/hang-hoa')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  const summary = page.getByRole('status', { name: 'Tổng hợp' })
  await expect(summary).toContainText('696 hàng hóa')
  await expect(page.getByText(/Dữ liệu demo — tồn kho/)).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/07-hang-hoa-1366.png` })

  // Lọc nhóm hàng qua cây (tìm "bia" trong ô tìm nhóm)
  await page.getByRole('searchbox', { name: 'Tìm nhóm hàng' }).fill('bia')
  await page
    .getByRole('tree')
    .getByText(/^Bia \(\d+\)$/)
    .click()
  await expect(page).toHaveURL(/maDanhMuc=DM_BIA/)
  await expect(page.locator('tr[data-row-key]')).toHaveCount(6)
  await expect(summary).toContainText('6 hàng hóa')
  await page.screenshot({ path: `${SHOTS}/08-loc-bia-1366.png` })

  // Xuất CSV theo bộ lọc
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Xuất file/ }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^RSMart_hang-hoa_\d{4}-\d{2}-\d{2}\.csv$/)
  const csv = readFileSync(await download.path(), 'utf8')
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  expect(csv.trimEnd().split('\r\n')).toHaveLength(7)

  // Bỏ lọc, mở chi tiết ngay dưới dòng
  await page.getByRole('button', { name: 'Bỏ lọc nhóm hàng' }).click()
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.locator('tr[data-row-key="SP000001"]').getByText('SP000001').click()
  await page.getByRole('tab', { name: /Tồn kho & lô/ }).click()
  await expect(page.getByText('Bán trước')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/09-chi-tiet-ton-kho-1366.png` })

  expect(log.errors, log.errors.join('\n')).toEqual([])
  if (log.warnings.length) console.log('Cảnh báo console:\n' + log.warnings.join('\n'))
})

test('vai trò & tìm nhanh: thu ngân không thấy giá vốn; phím "/" mở chi tiết', async ({ page }) => {
  const log = watchConsole(page)
  await page.goto('/hang-hoa')
  await expect(page.locator('thead th', { hasText: 'Giá vốn' })).toHaveCount(1)
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.getByRole('button', { name: 'Tài khoản' }).click()
  await expect(page.getByRole('menuitem', { name: /Thu ngân/ })).toBeVisible()
  await page.waitForTimeout(300) // chờ hiệu ứng mở menu
  await page.screenshot({ path: `${SHOTS}/10-menu-vai-tro-1366.png` })
  await page.getByRole('menuitem', { name: /Thu ngân/ }).click()
  await expect(page.getByText('Thu ngân 1 · Thu ngân')).toBeVisible()
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await expect(page.locator('thead th', { hasText: 'Giá vốn' })).toHaveCount(0)
  const nav = page.getByRole('navigation', { name: 'Menu chính' })
  await expect(nav.getByText('Tổng quan')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Xuất file/ })).toBeEnabled()
  await page.waitForTimeout(600) // chờ hiệu ứng mờ dần của vòng "đang tải" kết thúc rồi mới chụp
  await page.screenshot({ path: `${SHOTS}/11-thu-ngan-hang-hoa-1366.png` })

  // Vai trò được nhớ khi tải lại trang
  await page.reload()
  await expect(page.getByText('Thu ngân 1 · Thu ngân')).toBeVisible()

  await page.keyboard.press('/')
  await page.keyboard.type('bia tiger')
  await page.locator('.ant-select-item-option', { hasText: 'Bia Tiger lon 330ml' }).click()
  await expect(page).toHaveURL(/\/hang-hoa\/SP\d{6}$/)
  await expect(page.getByRole('heading', { name: 'Bia Tiger lon 330ml' })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/12-chi-tiet-bia-1366.png` })

  // Giả lập lỗi máy chủ
  await page.goto('/hang-hoa')
  await page.getByRole('button', { name: 'Tài khoản' }).click()
  await page.getByRole('menuitem', { name: /Giả lập lỗi máy chủ/ }).click()
  await expect(page.getByText('Không tải được danh sách hàng hóa')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/13-gia-lap-loi-1366.png` })
  await page.getByRole('button', { name: 'Tắt giả lập' }).click()
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)

  // Lỗi 500 do chính ta giả lập được trình duyệt log ra console — không tính là lỗi ứng dụng
  const unexpected = log.errors.filter((e) => !/status of 500/.test(e))
  expect(unexpected, unexpected.join('\n')).toEqual([])
})
