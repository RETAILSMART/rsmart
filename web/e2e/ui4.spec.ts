import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from './batDau.ts'

const SHOTS = 'screenshots'
test.setTimeout(150_000)

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (40\d|409)/.test(m.text())) errors.push(m.text())
  })
  return errors
}

async function openShift(page: Page) {
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
}

async function pay(page: Page, cash: string, ma: string) {
  await page.keyboard.press('F9')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Tiền khách đưa').fill(cash)
  await dialog.getByLabel('Tiền khách đưa').press('Enter')
  await expect(page.getByText(`Đã thanh toán ${ma}`)).toBeVisible()
}

/** Dữ liệu demo gốc, "hôm nay" cố định 13/11/2026 (e2e/batDau.ts). */
test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('DoD 3 — Tổng quan khớp số liệu Báo cáo cuối ngày', async ({ page }) => {
  const errors = watchConsole(page)
  await openShift(page)
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('SP000001')
  await search.press('Enter')
  await search.fill('SP000001')
  await search.press('Enter')
  await expect(page.getByLabel('Khách cần trả')).toHaveText('44.000 ₫')
  await pay(page, '50000', 'HD000001')

  await page.goto('/tong-quan')
  await expect(page.getByTestId('kpi-doanhThu')).toHaveText('44.000 ₫')
  await expect(page.getByTestId('kpi-soDon')).toHaveText('1')
  const laiGop = (await page.getByTestId('kpi-laiGop').textContent()) ?? ''
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/33-tong-quan-1366.png`, fullPage: true })

  await page.goto('/bao-cao/cuoi-ngay')
  const summary = page.getByRole('status', { name: 'Tổng hợp' })
  await expect(summary).toContainText('Số đơn: 1')
  await expect(summary).toContainText('Doanh thu: 44.000 ₫')
  await expect(summary).toContainText(`Lãi gộp: ${laiGop}`)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/34-bao-cao-cuoi-ngay-1366.png`, fullPage: true })
  expect(errors, errors.join('\n')).toEqual([])
})

test('DoD 1 — duyệt đề xuất AI-04 tạo Đặt hàng nhập NHÁP', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/ai/de-xuat-nhap-hang')
  await expect(page.getByText(/Dữ liệu mô phỏng — AI được huấn luyện/)).toBeVisible()
  const box = page.locator('input[type="checkbox"][aria-label^="Chọn "]:not([disabled])').first()
  await box.check()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/35-de-xuat-nhap-hang-1366.png` })
  await page.getByRole('button', { name: /Duyệt & tạo đơn nháp/ }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Duyệt & tạo đơn nháp/ })
    .click()
  await expect(page.getByText('Đã tạo đơn đặt hàng nhập nháp')).toBeVisible()
  await page.getByRole('link', { name: 'DHN000001' }).first().click()
  await expect(page).toHaveURL(/\/giao-dich\/dat-hang-nhap\/DHN000001/)
  await expect(page.getByText('Nháp').first()).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/36-dat-hang-nhap-tu-ai-1366.png` })
  expect(errors, errors.join('\n')).toEqual([])
})

test('DoD 2 — duyệt đề xuất AI-03 tạo KM nháp theo lô; kích hoạt → POS chỉ giảm hàng của lô cận hạn', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await page.goto('/ai/de-xuat-giam-gia')
  await expect(page.getByLabel('Mức giảm lô LH202610_0609')).toHaveValue('10')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/37-de-xuat-giam-gia-1366.png` })
  await page.getByRole('button', { name: /Duyệt/ }).first().click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Duyệt & tạo KM nháp/ })
    .click()
  await page.getByRole('link', { name: 'KM_CH001_035' }).first().click()
  await expect(page.getByText(/Khuyến mại theo lô cận hạn LH202610_0609/)).toBeVisible()
  await page.getByRole('button', { name: /Lưu & kích hoạt/ }).click()
  await page.getByRole('button', { name: 'Kích hoạt', exact: true }).click()
  await expect(page.getByText(/Đã kích hoạt KM_CH001_035/)).toBeVisible()

  await openShift(page)
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill('SP000644')
  await search.press('Enter')
  await expect(page.getByText(/lô cận hạn LH202610_0609.*−2\.600/)).toBeVisible()
  await expect(page.getByLabel('Khách cần trả')).toHaveText('23.400 ₫')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/38-pos-km-theo-lo-1366.png` })
  await pay(page, '23400', 'HD000001')
  await expect(page.getByLabel('Hóa đơn HD000001')).toContainText('KM: Giảm 10% lô cận hạn')
  expect(errors, errors.join('\n')).toEqual([])
})

test('các màn hình UI-4: báo cáo, AI, thiết lập', async ({ page }) => {
  const errors = watchConsole(page)
  await page.goto('/bao-cao/hang-hoa?tab=xuat-nhap-ton')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/39-xuat-nhap-ton-1366.png` })

  await page.goto('/bao-cao/ban-hang?nhom=tuan&tuNgay=2026-08-17&denNgay=2026-11-13')
  await expect(page.getByText('Gồm số liệu mô phỏng').first()).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/40-bao-cao-ban-hang-1366.png`, fullPage: true })

  await page.goto('/ai/du-bao?maSKU=SP000001')
  await expect(page.getByRole('list', { name: /^Chú giải Dự báo/ })).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/41-ai-du-bao-1366.png`, fullPage: true })

  await page.goto('/ai/canh-bao-ton-kho')
  await expect(page.locator('tr[data-row-key]')).toHaveCount(20)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/42-ai-canh-bao-ton-kho-1366.png` })

  await page.goto('/ai/hieu-qua-khuyen-mai')
  await expect(page.getByText(/chương trình vi phạm rào chắn tài chính/)).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/43-ai-hieu-qua-km-1366.png` })

  await page.goto('/thiet-lap/quy-tac-kinh-doanh')
  await expect(page.getByRole('spinbutton', { name: /Biên lãi gộp tối thiểu/ })).toHaveValue('5')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/44-quy-tac-kinh-doanh-1366.png`, fullPage: true })

  await page.goto('/thiet-lap/nguoi-dung')
  await page.getByRole('tab', { name: 'Vai trò & ma trận quyền' }).click()
  await expect(page.getByText('Duyệt/từ chối đề xuất AI')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/45-ma-tran-quyen-1366.png`, fullPage: true })

  await page.goto('/thiet-lap/mau-in')
  await expect(page.getByLabel('Hóa đơn HD000123')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/46-mau-in-1366.png` })

  // Chuông thông báo: số cảnh báo AI-02 ưu tiên
  await page.getByRole('button', { name: /^Thông báo: \d+ cảnh báo/ }).click()
  await expect(page.getByText('Đề xuất nhập hàng chờ duyệt')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})
