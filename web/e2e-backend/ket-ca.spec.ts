/**
 * Phase 5 · B4 trên trình duyệt + backend thật: thu ngân kết ca lệch tiền → chọn quản lý duyệt → quản lý nhập mật khẩu
 * của mình tại quầy (sai → báo lỗi, ô mật khẩu được xóa; đúng → kết ca).
 */
import { expect, test } from '@playwright/test'
import { TEST_PASSWORDS } from '../../backend/src/testAccounts.ts'
import { batDauTuDuLieuGoc } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'

test('kết ca lệch tiền: quản lý duyệt bằng mật khẩu của mình', async ({ page }, testInfo) => {
  const ketCaCalls: number[] = []
  page.on('response', (r) => {
    if (r.url().endsWith('/ket-ca') && r.request().method() === 'POST') ketCaCalls.push(r.status())
  })
  await batDauTuDuLieuGoc(page, testInfo, { tenDangNhap: 'thu_ngan_1' })
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  await expect(page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })).toBeVisible()

  await page.goto('/ban-hang/ket-ca')
  await page.getByLabel('Tiền mặt đếm thực tế').fill('498000') // thiếu 2.000
  await expect(page.getByText('Chênh lệch: -2.000 ₫')).toBeVisible()
  await page.getByLabel('Lý do chênh lệch').fill('Thối nhầm cho khách')
  await page.getByLabel('Người duyệt', { exact: true }).click()
  await page.getByText('Quản lý cửa hàng (ND002)').click()
  const pw = page.getByLabel('Mật khẩu người duyệt')
  await expect(pw).toBeVisible()
  // Sau lần gửi đầu, Ant Design để lại biểu tượng "loading" (đã ẩn) trong tên trợ năng của nút → so khớp theo đuôi tên
  const ketCa = page.locator('.rs-doc-summary').getByRole('button', { name: /Kết ca$/ })
  await expect(ketCa).toBeDisabled() // chưa nhập mật khẩu

  await pw.fill('sai-mat-khau-123')
  await ketCa.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Kết ca', exact: true }).click()
  await expect(page.getByText('Mật khẩu người duyệt không đúng.')).toBeVisible()
  await expect(pw).toHaveValue('')
  await expect(page.getByRole('dialog')).toHaveCount(0) // hộp xác nhận đóng hẳn rồi mới nhập lại

  await pw.fill(TEST_PASSWORDS.quan_ly as string)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/b4-01-ket-ca-mat-khau-nguoi-duyet.png` })
  await ketCa.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Kết ca', exact: true }).click()
  await expect(page.getByText(/Đã kết ca CA\d{6}/).first()).toBeVisible()
  expect(ketCaCalls).toEqual([403, 200]) // không gửi trùng
})
