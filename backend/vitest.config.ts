import { defineConfig } from 'vitest/config'

export default defineConfig({
  server: { fs: { allow: ['..'] } },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    // Một replica set dùng chung; chạy tuần tự để máy 8 GB RAM không quá tải
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Cùng "hôm nay" với bộ test của web để so sánh kết quả tính theo ngày (tồn bán được, HSD)
    env: { VITE_DEMO_TODAY: '2026-11-13', VITE_MOCK_DELAY_MS: '0', RSMART_DEMO_HISTORY: 'false' },
  },
})
