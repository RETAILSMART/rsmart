/**
 * Cấu hình môi trường (đặt trong frontend/.env.local, xem frontend/.env.example).
 * Lớp nghiệp vụ dùng chung (src/nghiep-vu) còn chạy trong backend Node (Phase 5): khi không có import.meta.env của Vite
 * thì đọc biến cùng tên từ process.env.
 */
type RawEnv = Partial<Record<'VITE_USE_MOCK' | 'VITE_DEMO_TODAY' | 'VITE_MOCK_DELAY_MS', string>>

function rawEnv(): RawEnv {
  // Viết đúng nguyên văn `import.meta.env` để Vite thay tĩnh lúc build; Node thuần (backend) không có → process.env
  if (typeof import.meta.env !== 'undefined') return import.meta.env as RawEnv
  const proc = (globalThis as { process?: { env?: RawEnv } }).process
  return proc?.env ?? {}
}

const raw = rawEnv()

export const ENV = {
  /** true: API trong bộ nhớ (MSW) — CHỈ cho kiểm thử tự động / `npm run dev:kiem-thu`. false: hệ thống thật (npm run dev, bản build). */
  useMock: raw.VITE_USE_MOCK !== 'false',
  /** Ngày "hôm nay" cố định cho demo (YYYY-MM-DD). Trống = theo đồng hồ, giờ Việt Nam. */
  demoToday: raw.VITE_DEMO_TODAY ? raw.VITE_DEMO_TODAY : null,
  /** Độ trễ giả lập của API (ms) để thấy trạng thái đang tải. */
  mockDelayMs:
    Number.isFinite(Number(raw.VITE_MOCK_DELAY_MS)) && raw.VITE_MOCK_DELAY_MS !== undefined
      ? Number(raw.VITE_MOCK_DELAY_MS)
      : 250,
} as const
