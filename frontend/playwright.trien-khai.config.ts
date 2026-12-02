import { defineConfig, devices } from '@playwright/test'

/**
 * Kiểm tra bản TRIỂN KHAI (máy chủ VPS / Docker qua HTTPS) — CHỈ ĐỌC, không ghi dữ liệu, chạy được cả trên máy chủ thật:
 *   RSMART_URL=https://quanly.rsmart.vn RSMART_TK=chu_cua_hang RSMART_MK='…' npm run e2e:trien-khai
 * Mặc định RSMART_URL = https://localhost:8443 (deploy/rsmart.sh setup localhost; chứng chỉ nội bộ của Caddy).
 */
export default defineConfig({
  testDir: 'e2e-trien-khai',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.RSMART_URL ?? 'https://localhost:8443',
    ignoreHTTPSErrors: (process.env.RSMART_URL ?? 'https://localhost').startsWith('https://localhost'),
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    serviceWorkers: 'allow',
    // Chứng chỉ nội bộ của Caddy (localhost): Chrome chặn Service Worker dù ignoreHTTPSErrors → bỏ kiểm chứng chỉ khi thử
    ...((process.env.RSMART_URL ?? 'https://localhost').startsWith('https://localhost')
      ? { launchOptions: { args: ['--ignore-certificate-errors'] } }
      : {}),
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'trien-khai-1366',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    },
  ],
})
