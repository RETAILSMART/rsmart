/**
 * Điểm bắt đầu chung của e2e — chạy được ở CẢ HAI chế độ:
 * - Bản demo (playwright.config.ts): xóa localStorage → dữ liệu demo gốc, vai trò mặc định Chủ cửa hàng.
 * - Backend thật (playwright.backend.config.ts, project metadata `backend: true`): máy chủ thử dựng lại MongoDB tạm từ
 *   database/seed (POST /api/thu/khoi-phuc — chỉ có ở máy chủ thử) rồi đăng nhập qua API (cookie dùng chung với trang).
 */
import { type Page, type TestInfo, expect } from '@playwright/test'
import { TEST_PASSWORDS } from '../../backend/src/testAccounts.ts'
import { businessNow } from '../src/domain/date.ts'

export const isBackend = (testInfo: TestInfo) => testInfo.project.metadata.backend === true

/**
 * "Hôm nay" của e2e bản demo — CỐ ĐỊNH như bộ unit test (VITE_DEMO_TODAY = 13/11/2026) để kết quả không đổi theo ngày
 * chạy (HSD lô, bộ đề xuất AI cố định 12/11). Đồng hồ trình duyệt bắt đầu từ mốc này rồi chạy bình thường; API giả lập
 * chạy trong trang nên dùng cùng đồng hồ.
 */
export const NGAY_DEMO_E2E = '2026-11-13'
export const NGAY_GIO_DEMO_E2E = `${NGAY_DEMO_E2E}T08:00:00+07:00`

export async function coDinhNgayDemo(page: Page): Promise<void> {
  await page.clock.install({ time: new Date(NGAY_GIO_DEMO_E2E) })
  await page.clock.resume()
}

export async function batDauTuDuLieuGoc(
  page: Page,
  testInfo: TestInfo,
  options: { tenDangNhap?: string | null } = {},
): Promise<void> {
  if (!isBackend(testInfo)) {
    await coDinhNgayDemo(page)
    await page.goto('/')
    await page.evaluate(() => window.localStorage.clear())
    return
  }
  // Máy chủ thử cố định "hôm nay" 13/11 (VITE_DEMO_TODAY) nhưng giữ GIỜ THẬT trong ngày → đồng hồ trình duyệt theo đúng
  // giờ đó (như khi triển khai thật: máy POS và máy chủ cùng giờ) — hóa đơn bán offline mang giờ của máy POS
  await page.clock.install({ time: new Date(businessNow(new Date(), NGAY_DEMO_E2E)) })
  await page.clock.resume()
  const reset = await page.request.post('/api/thu/khoi-phuc')
  expect(reset.ok(), 'máy chủ thử phải bật RSMART_THU_CHO_KHOI_PHUC').toBe(true)
  const tenDangNhap = options.tenDangNhap === undefined ? 'chu_cua_hang' : options.tenDangNhap
  if (tenDangNhap === null) return
  const login = await page.request.post('/api/v1/phien', {
    data: { tenDangNhap, matKhau: TEST_PASSWORDS[tenDangNhap] },
  })
  expect(login.status(), await login.text()).toBe(200)
}

/**
 * Đổi người dùng giữa kịch bản: bản demo — menu "Công cụ demo → đổi vai trò"; backend thật — đăng nhập tài khoản đó
 * (cookie mới) rồi tải lại trang.
 */
export async function doiNguoiDung(
  page: Page,
  testInfo: TestInfo,
  o: { vaiTroDemo: RegExp; tenDangNhap: string; hienThi: string },
): Promise<void> {
  if (isBackend(testInfo)) {
    const login = await page.request.post('/api/v1/phien', {
      data: { tenDangNhap: o.tenDangNhap, matKhau: TEST_PASSWORDS[o.tenDangNhap] },
    })
    expect(login.status(), await login.text()).toBe(200)
    await page.reload()
  } else {
    await page.getByRole('button', { name: 'Tài khoản' }).click()
    await page.getByRole('menuitem', { name: o.vaiTroDemo }).click()
  }
  await expect(page.getByText(o.hienThi).first()).toBeVisible()
}
