/**
 * Mặc định môi trường cho tầng nghiệp vụ dùng chung khi chạy trong backend — PHẢI là import đầu tiên (trước handler)
 * vì frontend/src/config/env.ts đọc process.env lúc nạp module.
 * - Không giả lập độ trễ mạng (bản demo mặc định 250 ms).
 */
process.env.VITE_MOCK_DELAY_MS ??= '0'
export {}
