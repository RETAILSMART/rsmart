/**
 * Phase 5 · B1 trên trình duyệt thật + backend thật (máy chủ thử, MongoDB tạm): đăng nhập, cookie HttpOnly, đọc hàng hóa
 * từ MongoDB, ghi qua proxy (kiểm Origin), mật khẩu tạm → bắt buộc đổi mật khẩu, đăng xuất.
 */
import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'

/** Lỗi JS của trang luôn làm test fail; "Failed to load resource" của các lần 401/400 có chủ đích thì bỏ qua. */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
  })
  return errors
}

test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo, { tenDangNhap: null }) // dữ liệu gốc, CHƯA đăng nhập
})

async function login(page: Page, tenDangNhap: string, matKhau: string) {
  await page.getByLabel('Tên đăng nhập').fill(tenDangNhap)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(matKhau)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Tài khoản' }).click()
  await page.getByText('Đăng xuất', { exact: true }).click()
  await expect(page).toHaveURL(/\/dang-nhap$/)
}

test('đăng nhập → đọc hàng hóa từ MongoDB → ghi qua proxy → mật khẩu tạm → đổi mật khẩu → đăng xuất', async ({
  page,
  context,
}) => {
  const errors = watchErrors(page)

  // 1. Chưa đăng nhập → trang đăng nhập, nhớ trang đang mở
  await page.goto('/hang-hoa')
  await expect(page).toHaveURL(/\/dang-nhap\?tiepTheo=%2Fhang-hoa$/)
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/b1-01-dang-nhap.png` })

  // 2. Sai mật khẩu → thông báo chung
  await login(page, 'chu_cua_hang', 'sai-mat-khau-123')
  await expect(page.locator('.ant-alert-error')).toContainText('Tên đăng nhập hoặc mật khẩu không đúng.')

  // 3. Đúng → về trang cũ; cookie phiên HttpOnly (JavaScript của trang không đọc được)
  await login(page, 'chu_cua_hang', 'Chu-cua-hang-2026')
  await expect(page).toHaveURL(/\/hang-hoa$/)
  await expect(page.getByText('Chủ cửa hàng · Chủ cửa hàng')).toBeVisible()
  const cookie = (await context.cookies()).find((c) => c.name === 'rsmart_phien')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  expect(await page.evaluate(() => document.cookie)).not.toContain('rsmart_phien')
  await expect(page.locator('tr[data-row-key="SP000001"]')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/b1-02-hang-hoa-tu-mongodb.png` })

  // 4. Ghi qua proxy của Vite (Origin cùng trang) → lưu vào MongoDB
  await page.goto('/thiet-lap/mau-in')
  const loiCamOn = page.getByLabel('Lời cảm ơn')
  await loiCamOn.fill('Cảm ơn quý khách — RSMart chạy trên backend thật!')
  await page.getByRole('button', { name: 'Lưu mẫu in' }).click()
  await expect(page.getByText(/Đã lưu mẫu in/)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Lời cảm ơn')).toHaveValue('Cảm ơn quý khách — RSMart chạy trên backend thật!')

  // 5. Chủ cửa hàng đặt mật khẩu tạm cho thu ngân
  await page.goto('/thiet-lap/nguoi-dung')
  await page.getByRole('button', { name: 'Đặt mật khẩu tạm cho Thu ngân 1' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Mật khẩu tạm').fill('Tam-thoi-quay-2026')
  await page.waitForTimeout(400) // chờ hiệu ứng mở hộp thoại (0,3 s) kết thúc rồi mới chụp
  await page.screenshot({ path: `${SHOTS}/b1-03-dat-mat-khau-tam.png` })
  await dialog.getByRole('button', { name: 'Đặt mật khẩu tạm' }).click()
  await expect(page.getByText(/Đã đặt mật khẩu tạm cho Thu ngân 1/)).toBeVisible()
  await logout(page)
  expect((await context.cookies()).some((c) => c.name === 'rsmart_phien' && c.value)).toBe(false)

  // 6. Thu ngân: mật khẩu cũ hết hiệu lực; mật khẩu tạm → bắt buộc đổi
  await login(page, 'thu_ngan_1', 'Thu-ngan-quay-2026')
  await expect(page.locator('.ant-alert-error')).toContainText('không đúng')
  await login(page, 'thu_ngan_1', 'Tam-thoi-quay-2026')
  await expect(page).toHaveURL(/\/doi-mat-khau$/)
  await expect(page.getByText('Bạn đang dùng mật khẩu tạm do chủ cửa hàng đặt')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/b1-04-bat-buoc-doi-mat-khau.png` })
  // Mở thẳng trang khác vẫn bị đưa về đổi mật khẩu
  await page.goto('/ban-hang')
  await expect(page).toHaveURL(/\/doi-mat-khau$/)

  await page.getByLabel('Mật khẩu tạm').fill('Tam-thoi-quay-2026')
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Quay-so-1-moi')
  await page.getByLabel('Nhập lại mật khẩu mới').fill('Quay-so-1-moi')
  await page.getByRole('button', { name: 'Đổi mật khẩu' }).click()
  await expect(page).toHaveURL(/\/hang-hoa$/)
  await expect(page.getByText('Thu ngân 1 · Thu ngân')).toBeVisible()
  await logout(page)

  // 7. Đăng nhập lại bằng mật khẩu mới
  await login(page, 'thu_ngan_1', 'Quay-so-1-moi')
  await expect(page).toHaveURL(/\/hang-hoa$/)

  expect(errors).toEqual([])
})
