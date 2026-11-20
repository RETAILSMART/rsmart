/**
 * Luồng chuẩn bị + ngày đầu chạy thử trên trình duyệt + backend thật (Phase 7, 18/11/2026): chủ cửa hàng tải file Excel
 * có mã vạch thật + giá bán → ghi; thu ngân quét MÃ THẬT trên POS → đúng hàng, đúng giá → thanh toán; Báo cáo › Theo dõi
 * chạy thử hiện thời gian bán đo được.
 */
import { expect, test } from '@playwright/test'
import { gs1CheckDigit } from '../src/domain/barcode.ts'
import { xlsxFromRows } from '../src/domain/bangTinh.ts'
import { batDauTuDuLieuGoc, doiNguoiDung } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'
const MA_THAT = '893456700031' + gs1CheckDigit('893456700031')

test('mã vạch thật + giá từ file → POS quét mã thật → Theo dõi chạy thử', async ({ page }) => {
  await batDauTuDuLieuGoc(page, test.info(), { tenDangNhap: 'chu_cua_hang' })
  await page.goto('/hang-hoa/ma-vach-gia')
  const bytes = xlsxFromRows([
    ['Mã hàng', 'Tên hàng', 'Đơn vị', 'Số lượng', 'Mã vạch thật (quét)', 'Giá bán (VND)', 'Giá bán hiện tại'],
    ['SP000001', 'Bánh La Gustosa', 'GOI', null, MA_THAT, 23000, 22000],
    ['SP000002', 'Không điền', 'HOP', 4, null, null, 25000],
  ])
  await page.locator('input[type=file]').setInputFiles({
    name: 'ton_dau_ky_mau.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(bytes),
  })
  await expect(page.getByText('2. Kiểm tra (1 dòng)')).toBeVisible()
  await expect(page.getByText(MA_THAT)).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/p7-01-ma-vach-gia-tu-file.png` })
  await page.getByRole('button', { name: 'Ghi', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ghi', exact: true }).click()
  await expect(page.getByText(/Đã ghi 1 mặt hàng: 1 mã vạch, 1 giá đổi, 1 giá đã xác minh/)).toBeVisible()

  await doiNguoiDung(page, test.info(), {
    vaiTroDemo: /Thu ngân/,
    tenDangNhap: 'thu_ngan_1',
    hienThi: 'Thu ngân 1 · Thu ngân',
  })
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('0')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await search.fill(MA_THAT) // máy quét gõ mã + Enter
  await search.press('Enter')
  await expect(page.getByLabel('Khách cần trả')).toHaveText(/23\.000/)
  await page.getByRole('button', { name: 'Thanh toán (F9)' }).click()
  await page.getByRole('button', { name: /Hoàn tất thanh toán/ }).click()
  await expect(page.getByText(/Đã thanh toán HD\d{6}/)).toBeVisible()

  await doiNguoiDung(page, test.info(), {
    vaiTroDemo: /Chủ cửa hàng/,
    tenDangNhap: 'chu_cua_hang',
    hienThi: 'Chủ cửa hàng · Chủ cửa hàng',
  })
  await page.goto('/bao-cao/chay-thu')
  const the = page.getByTestId('chi-tieu-THOI_GIAN_BAN')
  await expect(the).toContainText(/\d+ giây/)
  await expect(the).toContainText('từ 1 hóa đơn đo được')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/p7-02-theo-doi-chay-thu.png`, fullPage: true })
})
