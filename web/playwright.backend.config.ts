import { defineConfig, devices } from '@playwright/test'

/**
 * E2E với BACKEND THẬT (Phase 5): máy chủ thử (backend + MongoDB tạm trong bộ nhớ, nạp database/seed — không đụng
 * database `rsmart`) và giao diện ở chế độ backend (VITE_USE_MOCK=false, /api chuyển tiếp qua proxy của Vite).
 * Chạy: `npm run e2e:backend` (cần mongod ≥ 8 trên máy, như bộ test của backend).
 */
const WEB_PORT = 5175
const BACKEND_PORT = 3011

export default defineConfig({
  testDir: './e2e-backend',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-1366', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } },
  ],
  webServer: [
    {
      command: 'node ../backend/scripts/may-chu-thu.ts',
      url: `http://127.0.0.1:${BACKEND_PORT}/healthz`,
      env: { RSMART_BACKEND_PORT: String(BACKEND_PORT), RSMART_THU_BAT_BUOC_DOI: 'thu_kho' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { VITE_USE_MOCK: 'false', RSMART_BACKEND_URL: `http://127.0.0.1:${BACKEND_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
