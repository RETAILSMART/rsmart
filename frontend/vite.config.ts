import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { type Plugin, loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Chạy với backend (VITE_USE_MOCK=false — `npm run dev:backend`): /api chuyển tiếp tới backend (mặc định
 * http://127.0.0.1:3001, đổi bằng RSMART_BACKEND_URL). Giữ nguyên Host của trình duyệt (changeOrigin=false) để backend
 * kiểm Origin của yêu cầu ghi đúng với trang đang mở. Bản demo (API giả lập) không cần proxy.
 */
const backendProxy = (mode: string) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'RSMART_'])
  if (env.VITE_USE_MOCK !== 'false') return undefined
  return { '/api': { target: env.RSMART_BACKEND_URL ?? 'http://127.0.0.1:3001', changeOrigin: false } }
}

/**
 * Bản build chạy với máy chủ (VITE_USE_MOCK=false — `npm run build:may-chu`): sinh sw-manifest.json liệt kê mọi file
 * giao diện để Service Worker (public/pos-sw.js) lưu sẵn → POS mở lại được khi mất mạng. Bản demo dùng MSW, không cần.
 */
const swManifest = (mode: string): Plugin => ({
  name: 'rsmart-sw-manifest',
  apply: 'build',
  generateBundle(_opts, bundle) {
    const env = loadEnv(mode, process.cwd(), ['VITE_'])
    if (env.VITE_USE_MOCK !== 'false') return
    // Bỏ khối chỉ chứa mã / dữ liệu của API giả lập (src/nghiep-vu/fixtures, bộ đầu ra AI cố định) — bản máy chủ không tải
    const mockOnly = (f: string) => {
      const c = bundle[f]
      return (
        c?.type === 'chunk' &&
        c.moduleIds.length > 0 &&
        c.moduleIds.every((m) => /[\\/]src[\\/]nghiep-vu[\\/](fixtures|extra)|[\\/]ai-frozen[\\/]/.test(m))
      )
    }
    const files = Object.keys(bundle)
      .filter((f) => f !== 'index.html' && !f.endsWith('.map') && !mockOnly(f))
      .sort()
    const build = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw-manifest.json', source: JSON.stringify({ build, files }) })
  },
})

export default defineConfig(({ mode }) => ({
  plugins: [react(), swManifest(mode)],
  server: { port: 5173, strictPort: true, proxy: backendProxy(mode) },
  preview: { port: 4173, strictPort: true, proxy: backendProxy(mode) },
  build: {
    // Ngưỡng có chủ đích: Ant Design ≈ 950 KB (≈ 300 KB gzip) sau tree-shaking, chia 2 chunk vendor-antd + vendor-rc;
    // San_pham/Lo_hang ≈ 500 KB là dữ liệu demo nạp lười (chỉ tải khi màn hình cần). Code ứng dụng < 50 KB.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        // Tách thư viện ra chunk riêng: trình duyệt cache lâu dài, sửa code ứng dụng không bắt tải lại Ant Design/React
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
              priority: 3,
            },
            // Ant Design tách 2 chunk (antd + bộ component nền @rc-component) để mỗi chunk < 900 KB; tổng dung lượng không đổi
            { name: 'vendor-rc', test: /node_modules[\\/](@rc-component|rc-[^\\/]+)[\\/]/, priority: 2 },
            { name: 'vendor-antd', test: /node_modules[\\/](antd|@ant-design)[\\/]/, priority: 1 },
            { name: 'vendor-query', test: /node_modules[\\/]@tanstack[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    // Máy dev 8 GB RAM: mỗi tiến trình jsdom vài trăm MB — giới hạn 3 để không cạn bộ nhớ/swap khi chạy cả bộ test
    maxWorkers: 3,
    // Test giao diện render cả ứng dụng Ant Design: cho tối đa 20 s/test để không hỏng giả khi máy chậm
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    css: false,
    // Cố định "hôm nay" = ngày khởi tạo dữ liệu demo +1: trạng thái HSD của lô đổi theo ngày, test không được phụ thuộc đồng hồ
    // RSMART_AI_FIXTURES: test dùng bộ đầu ra AI cố định (scripts/ai-frozen) — xem scripts/fixtures-lib.ts
    env: { VITE_MOCK_DELAY_MS: '0', VITE_DEMO_TODAY: '2026-11-13', RSMART_AI_FIXTURES: 'frozen' },
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/**/*.test.ts'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
}))
