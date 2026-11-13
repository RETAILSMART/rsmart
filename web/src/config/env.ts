/** Cấu hình môi trường (đặt trong web/.env.local, xem web/.env.example). */
const raw = import.meta.env

export const ENV = {
  /** true (mặc định): dùng API giả lập MSW trên dữ liệu demo. false: gọi backend thật (Phase 5). */
  useMock: raw.VITE_USE_MOCK !== 'false',
  /** Ngày "hôm nay" cố định cho demo (YYYY-MM-DD). Trống = theo đồng hồ, giờ Việt Nam. */
  demoToday: raw.VITE_DEMO_TODAY ? raw.VITE_DEMO_TODAY : null,
  /** Độ trễ giả lập của API (ms) để thấy trạng thái đang tải. */
  mockDelayMs:
    Number.isFinite(Number(raw.VITE_MOCK_DELAY_MS)) && raw.VITE_MOCK_DELAY_MS !== undefined
      ? Number(raw.VITE_MOCK_DELAY_MS)
      : 250,
} as const
