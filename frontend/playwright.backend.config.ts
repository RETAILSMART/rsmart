import { defineConfig, devices } from '@playwright/test'

/**
 * E2E với BACKEND THẬT (Phase 5): máy chủ thử (backend + MongoDB tạm trong bộ nhớ, nạp database/seed — không đụng
 * database `rsmart`) và giao diện ở chế độ backend (VITE_USE_MOCK=false, /api chuyển tiếp qua proxy của Vite).
 * Chạy: `npm run e2e:backend` (cần mongod ≥ 8 trên máy, như bộ test của backend).
 */
const WEB_PORT = 5175
const BACKEND_PORT = 3011

export default defineConfig({
  // Spec riêng của backend + các spec của bản demo chạy lại nguyên vẹn trên backend (e2e/batDau.ts lo phần bắt đầu)
  testDir: '.',
  testMatch: [
    'e2e-backend/**/*.spec.ts',
    'e2e/ui1.spec.ts',
    'e2e/ui2.spec.ts',
    'e2e/ui3.spec.ts',
    'e2e/ui4.spec.ts',
    'e2e/demo-mot-ngay.spec.ts', // Phụ lục C — Gate Phase 5
  ],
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
    {
      name: 'backend-1366',
      metadata: { backend: true },
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    },
  ],
  webServer: [
    {
      command: 'node ../backend/scripts/may-chu-thu.ts',
      url: `http://127.0.0.1:${BACKEND_PORT}/healthz`,
      env: {
        RSMART_BACKEND_PORT: String(BACKEND_PORT),
        RSMART_THU_CHO_KHOI_PHUC: 'true',
        // Cùng điều kiện với e2e bản demo: bộ đầu ra AI cố định 12/11 + "hôm nay" 13/11/2026
        RSMART_THU_AI: 'frozen',
        VITE_DEMO_TODAY: '2026-11-13',
        RSMART_THU_LOG: process.env.RSMART_THU_LOG ?? 'false',
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: {
        VITE_USE_MOCK: 'false',
        VITE_DEMO_TODAY: '2026-11-13',
        RSMART_BACKEND_URL: `http://127.0.0.1:${BACKEND_PORT}`,
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
