import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    // Ngưỡng có chủ đích: vendor-antd ≈ 830 KB (≈ 265 KB gzip) là kích thước vốn có của Ant Design sau tree-shaking;
    // San_pham/Lo_hang ≈ 500 KB là dữ liệu demo nạp lười (chỉ tải khi màn hình cần). Code ứng dụng < 50 KB.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        // Tách thư viện ra chunk riêng: trình duyệt cache lâu dài, sửa code ứng dụng không bắt tải lại Ant Design/React
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            {
              name: 'vendor-antd',
              test: /node_modules[\\/](antd|@ant-design|@rc-component|rc-[^\\/]+)[\\/]/,
            },
            { name: 'vendor-query', test: /node_modules[\\/]@tanstack[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    css: false,
    // Cố định "hôm nay" = ngày khởi tạo dữ liệu demo +1: trạng thái HSD của lô đổi theo ngày, test không được phụ thuộc đồng hồ
    env: { VITE_MOCK_DELAY_MS: '0', VITE_DEMO_TODAY: '2026-11-13' },
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/**/*.test.ts'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
})
