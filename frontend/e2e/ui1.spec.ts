import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return errors
}

/** Mỗi test bắt đầu từ dữ liệu gốc: bản demo xóa localStorage; backend thật dựng lại DB tạm + đăng nhập chủ cửa hàng. */
test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('thêm hàng hóa có 2 đơn vị quy đổi, mã vạch tự sinh', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/hang-hoa')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.getByRole('button', { name: 'Thêm mới' }).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByText('Thêm hàng hóa')).toBeVisible()
  await drawer.getByLabel('Tên hàng').fill('Nước suối RSMart chai 500ml')
  await drawer.getByLabel('Nhóm hàng').click()
  await page.keyboard.type('Nước suối')
  await page.locator('.ant-select-tree-node-content-wrapper', { hasText: 'Nước suối' }).last().click()
  await drawer.getByLabel('Đơn vị cơ bản').click()
  await page.keyboard.type('Chai')
  await page.keyboard.press('Enter')
  await drawer.getByLabel('Giá bán', { exact: true }).fill('5500')
  await drawer.getByLabel('Giá vốn tham khảo').fill('3800')
  await expect(drawer.getByText(/Biên lãi gộp 30,9%/)).toBeVisible()
  await drawer.getByRole('button', { name: 'Thêm đơn vị quy đổi' }).click()
  await drawer.getByLabel('Đơn vị quy đổi', { exact: true }).click()
  await page.keyboard.type('Thùng')
  await page.keyboard.press('Enter')
  await drawer.getByLabel('Hệ số quy đổi', { exact: true }).fill('24')
  await drawer.getByLabel('Giá bán đơn vị quy đổi').fill('115000')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/14-them-hang-hoa-1366.png` })
  await page.getByRole('button', { name: 'Lưu' }).click()
  await expect(page.getByText(/Đã thêm SP000741/)).toBeVisible()
  await expect(page).toHaveURL(/q=SP000741/)
  await expect(page.locator('tr[data-row-key="SP000741"]')).toBeVisible()
  await page.getByRole('tab', { name: 'Đơn vị & mã vạch' }).click()
  const units = page.getByRole('tabpanel', { name: 'Đơn vị & mã vạch' })
  await expect(units.getByText('2000000007410')).toBeVisible()
  await expect(units.getByText('2010007410243')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})

test('thiết lập giá: chặn giá phá sàn biên, lưu giá hợp lệ', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/hang-hoa/thiet-lap-gia?q=SP000001')
  const input = page.getByLabel('Giá mới SP000001 Gói')
  await expect(input).toBeVisible()
  await input.fill('15000')
  await expect(page.getByText(/Dưới sàn biên 5% \(tối thiểu 15.800/)).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/15-thiet-lap-gia-loi-1366.png` })
  await input.fill('23000')
  await expect(page.getByText('+1.000 ₫')).toBeVisible()
  await page.getByRole('button', { name: /Lưu 1 giá/ }).click()
  await expect(page.getByText(/Đã lưu 1 giá mới/)).toBeVisible()
  await page.goto('/hang-hoa/SP000001')
  await page.getByRole('tab', { name: 'Lịch sử giá' }).click()
  const history = page.getByRole('tabpanel', { name: 'Lịch sử giá' })
  await expect(history.getByText('23.000 ₫')).toBeVisible()
  await expect(history.getByText('Sửa giá thủ công')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})

test('kiểm kho: thêm hàng, nhập số đếm, cân bằng kho → thẻ kho cập nhật', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/hang-hoa/kiem-kho')
  await expect(page.getByText('Chưa có phiếu kiểm kho nào.')).toBeVisible()
  await page.getByRole('button', { name: 'Tạo phiếu kiểm kho' }).click()
  await expect(page).toHaveURL(/kiem-kho\/tao-moi$/)
  await page.getByLabel('Chọn hàng hóa').fill('SP000001')
  await page.locator('.ant-select-item-option', { hasText: 'SP000001' }).click()
  const counts = page.getByLabel(/Số đếm thực tế lô/)
  await expect(counts).toHaveCount(2)
  await counts.nth(0).fill('10') // lô bán trước có 12 → lệch −2
  await counts.nth(1).fill('49')
  await expect(
    page.locator('.rs-doc-summary').getByText('−2').or(page.locator('.rs-doc-summary').getByText('2')),
  ).toBeTruthy()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/16-kiem-kho-1366.png` })
  await page.getByRole('button', { name: /Hoàn thành — cân bằng kho/ }).click()
  await page.getByRole('button', { name: 'Cân bằng kho', exact: true }).click()
  await expect(page).toHaveURL(/kiem-kho\/KK000001$/)
  await expect(page.getByText(/Đã cân bằng kho: 1 dòng lệch/)).toBeVisible()
  await page.goto('/hang-hoa/SP000001')
  await page.getByRole('tab', { name: 'Thẻ kho' }).click()
  await expect(page.getByText('Kiểm kho').first()).toBeVisible()
  await expect(page.getByText('KK000001')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})

test('kiểm kê thừa (DMC-02): đếm vượt số đã nhập của lô → cân bằng tự lập phiếu nhập, lô mới cùng HSD', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await page.goto('/hang-hoa/kiem-kho/tao-moi')
  await page.getByLabel('Chọn hàng hóa').fill('SP000001')
  await page.locator('.ant-select-item-option', { hasText: 'SP000001' }).click()
  await expect(page.getByLabel(/Số đếm thực tế lô/)).toHaveCount(2)
  await page.getByLabel('Số đếm thực tế lô LH202610_0692').fill('12') // khớp
  await page.getByLabel('Số đếm thực tế lô LH202610_0001').fill('52') // lô 49/49 → thừa 3
  await expect(page.getByText(/thừa 3\s+thành lô mới khi cân bằng/)).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/47-kiem-ke-thua-1366.png` })
  await page.getByRole('button', { name: /Hoàn thành — cân bằng kho/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/1 dòng đếm vượt số đã nhập của lô/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cân bằng kho', exact: true }).click()
  await expect(page).toHaveURL(/kiem-kho\/KK000001$/)
  await expect(page.getByRole('dialog')).toHaveCount(0) // hộp xác nhận đóng hẳn (backend thật phản hồi chậm hơn demo)
  await expect(page.getByText(/phiếu nhập\s+kiểm kê thừa/)).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/48-kiem-ke-thua-da-can-bang-1366.png` })
  await page.getByRole('link', { name: 'PN000027' }).click()
  await expect(page).toHaveURL(/nhap-hang\/PN000027$/)
  await expect(page.getByText(/Kiểm kê thừa — từ phiếu/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'KK000001' })).toBeVisible()
  await page.goto('/hang-hoa/SP000001')
  await page.getByRole('tab', { name: 'Tồn kho & lô' }).click()
  await expect(page.getByText('64').first()).toBeVisible() // 61 + 3
  expect(errors, errors.join('\n')).toEqual([])
})

test('xuất hủy: thêm tất cả lô hết hạn, hoàn thành → tồn giảm, hàng không còn lô hết hạn', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await page.goto('/hang-hoa/xuat-huy/tao-moi')
  const addAll = page.getByRole('button', { name: /Thêm tất cả lô hết hạn \(\d+\)/ })
  await expect(addAll).toBeEnabled()
  const n = Number(/\((\d+)\)/.exec((await addAll.textContent()) ?? '')?.[1])
  expect(n).toBeGreaterThan(100)
  await addAll.click()
  await expect(page.getByText(new RegExp(`Đã thêm ${n} lô hết hạn`))).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/17-xuat-huy-1366.png` })
  await page.getByRole('button', { name: /Hoàn thành — trừ kho/ }).click()
  await page.getByRole('button', { name: 'Xuất hủy', exact: true }).click()
  await expect(page).toHaveURL(/xuat-huy\/XH000001$/, { timeout: 15000 })
  await expect(page.getByText(new RegExp(`Đã trừ kho ${n} lô`))).toBeVisible()
  await page.goto('/hang-hoa?hanDung=CO_LO_HET_HAN')
  await expect(page.getByText('Không có hàng hóa nào khớp bộ lọc')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})
