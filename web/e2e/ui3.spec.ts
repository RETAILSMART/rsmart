import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'
test.setTimeout(150_000)

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    // 4xx do chính test cố ý gây ra được trình duyệt log — không tính là lỗi ứng dụng
    if (m.type() === 'error' && !/status of (40\d|409)/.test(m.text())) errors.push(m.text())
  })
  return errors
}

/** Bản demo: dữ liệu demo gốc; backend thật: dựng lại DB tạm từ seed + đăng nhập chủ cửa hàng (e2e/batDau.ts). */
test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('DoD 1 — nhập 1 lô sữa có HSD: tồn tăng, giá vốn BQ cập nhật, công nợ NCC', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/giao-dich/nhap-hang/tao-moi')
  await page.getByRole('combobox', { name: 'Nhà cung cấp' }).click()
  await page.keyboard.type('NCC021')
  await page.locator('.ant-select-item-option', { hasText: 'NCC021' }).click()
  await page.getByLabel('Chọn hàng hóa').fill('SP000013')
  await page.locator('.ant-select-item-option', { hasText: 'SP000013' }).click()
  const name = 'Sữa tươi nguyên kem tiệt trùng Úc'
  await page.getByLabel(`Số lượng ${name}`).fill('24')
  await expect(page.getByLabel(`Đơn giá ${name}`)).toHaveValue('35.000')
  await page.getByLabel(`Đơn giá ${name}`).fill('33000')
  await page.getByLabel('Chi phí nhập').fill('24000')
  await page.getByLabel(`Hạn sử dụng ${name}`).click()
  await page.keyboard.type('31/12/2027')
  await page.keyboard.press('Enter')
  // (79 × 35.000 + 816.000) / 103 = 34.767
  await expect(page.getByText('34.767 ₫').first()).toBeVisible()
  await page.getByLabel('Tiền trả nhà cung cấp').fill('500000')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/24-nhap-hang-1366.png` })
  await page.getByRole('button', { name: 'Hoàn thành — nhập kho' }).click()
  await page.getByRole('button', { name: 'Nhập kho', exact: true }).click()
  await expect(page.getByText('Đã nhập kho — phiếu PN000027')).toBeVisible()
  await expect(page.getByText(/Đã nhập kho 1 lô/)).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/25-phieu-nhap-hoan-thanh-1366.png` })

  await page.goto('/hang-hoa/SP000013')
  await page.getByRole('tab', { name: 'Tồn kho & lô' }).click()
  await expect(page.getByText(/LH\d{6}_0001/)).toBeVisible()
  await page.goto('/doi-tac/nha-cung-cap?q=NCC021')
  await expect(page.locator('tr[data-row-key="NCC021"]')).toContainText('316.000')
  expect(errors, errors.join('\n')).toEqual([])
})

test('DoD 2 — KM "giảm 10% bánh kẹo" tự áp dụng ở POS, dòng hóa đơn ghi mã KM; chọn khách bằng F4', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await page.goto('/khuyen-mai/tao-moi')
  await page.getByLabel('Tên khuyến mại').fill('Giảm 10% bánh kẹo')
  await page.getByLabel('Phần trăm giảm').fill('10')
  await page.getByLabel('Nhóm hàng áp dụng').click()
  await page.keyboard.type('Bánh kẹo')
  await page
    .locator('.ant-select-tree-node-content-wrapper', { hasText: 'Bánh kẹo & Đồ ăn vặt' })
    .first()
    .click()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/Mọi mặt hàng giữ biên ≥ 5%/)).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/26-khuyen-mai-tao-1366.png`, fullPage: true })
  await page.getByRole('button', { name: /Lưu & kích hoạt/ }).click()
  await page.getByRole('button', { name: 'Kích hoạt', exact: true }).click()
  await expect(page.getByText(/Đã kích hoạt KM_CH001_035/)).toBeVisible()

  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('SP000001')
  await search.press('Enter')
  await expect(page.getByText(/Giảm 10% bánh kẹo −2\.200/)).toBeVisible()
  await expect(page.getByLabel('Khách cần trả')).toHaveText('19.800 ₫')
  await page.keyboard.press('F4')
  await page.getByLabel('Tìm khách hàng').fill('Nguyễn')
  await expect(
    page.getByRole('list', { name: 'Kết quả tìm khách' }).getByRole('listitem').first(),
  ).toBeVisible()
  await page.getByLabel('Tìm khách hàng').press('Enter')
  await expect(page.getByRole('button', { name: /^Khách hàng: (?!khách lẻ)/ })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/27-pos-khuyen-mai-khach-1366.png` })

  await page.keyboard.press('F9')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/khách cần trả 19\.800/)).toBeVisible()
  await dialog.getByLabel('Tiền khách đưa').fill('20000')
  await dialog.getByLabel('Tiền khách đưa').press('Enter')
  await expect(page.getByText('Đã thanh toán HD000001')).toBeVisible()
  await expect(page.getByLabel('Hóa đơn HD000001')).toContainText('KM: Giảm 10% bánh kẹo')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/28-hoa-don-in-khuyen-mai-1366.png` })
  expect(errors, errors.join('\n')).toEqual([])
})

test('các màn hình UI-3: nhà cung cấp, khách hàng, đặt hàng nhập, sổ quỹ', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/doi-tac/nha-cung-cap')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.locator('tr[data-row-key="NCC020"]').click()
  await page.getByRole('tab', { name: /Sản phẩm cung cấp/ }).click()
  await expect(page.getByText('NCC chính').first()).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/29-nha-cung-cap-1366.png` })

  await page.goto('/doi-tac/khach-hang')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/30-khach-hang-1366.png` })

  await page.goto('/giao-dich/dat-hang-nhap/tao-moi')
  await page.getByRole('combobox', { name: 'Nhà cung cấp' }).click()
  await page.keyboard.type('NCC020')
  await page.locator('.ant-select-item-option', { hasText: 'NCC020' }).click()
  await page.getByRole('button', { name: 'Thêm hàng đang hết của NCC này' }).click()
  await expect(
    page.getByText(/Đã thêm \d+ mặt hàng đang hết hàng|không có mặt hàng nào đang hết hàng/),
  ).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/31-dat-hang-nhap-1366.png` })

  await page.goto('/so-quy')
  await page.getByRole('button', { name: /Lập phiếu chi/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Số tiền').fill('150000')
  await dialog.getByLabel('Nội dung thu chi').fill('Tiền điện tháng 11')
  await dialog.getByRole('button', { name: 'Lập phiếu chi' }).click()
  await expect(page.getByText('Đã lập PC000001')).toBeVisible()
  await expect(page.getByRole('status', { name: 'Tổng hợp' })).toContainText('Tổng chi: 150.000 ₫')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/32-so-quy-1366.png` })
  expect(errors, errors.join('\n')).toEqual([])
})
