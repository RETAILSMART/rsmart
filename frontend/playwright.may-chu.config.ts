import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * E2E giao diện BẢN BUILD do máy chủ phục vụ (cách chạy thử tại cửa hàng): build riêng vào dist-e2e-may-chu (ngày demo
 * 13/11, không đụng dist-may-chu của chủ cửa hàng) → máy chủ thử (MongoDB tạm) phục vụ cả giao diện lẫn API tại một
 * địa chỉ → Service Worker giữ mã giao diện → tải lại trang khi mất mạng.
 * Chạy: `npm run e2e:may-chu` (cần mongod ≥ 8 trên máy, như bộ test của backend).
 */
const PORT = 3012
const OUT = path.resolve(import.meta.dirname, 'dist-e2e-may-chu')

export default defineConfig({
  testDir: 'e2e-may-chu',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    {
      name: 'may-chu-1366',
      metadata: { backend: true },
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    },
  ],
  webServer: {
    command: `npx tsc -b && npx vite build --outDir ${OUT} --emptyOutDir --logLevel warn && node ../backend/scripts/may-chu-thu.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    env: {
      VITE_USE_MOCK: 'false',
      VITE_DEMO_TODAY: '2026-11-13',
      RSMART_WEB_DIR: OUT,
      RSMART_BACKEND_PORT: String(PORT),
      RSMART_THU_CHO_KHOI_PHUC: 'true',
      RSMART_THU_AI: 'frozen',
      RSMART_THU_LOG: process.env.RSMART_THU_LOG ?? 'false',
    },
    reuseExistingServer: false,
    timeout: 240_000,
  },
})
