/**
 * Cổng MSW dùng chung cho backend (Phase 5): backend chạy CÙNG bộ handler với bản demo bằng `getResponse`, nên phải
 * dùng đúng MỘT bản thư viện msw (bản của web) — nhập từ đây thay vì cài msw riêng trong backend.
 */
export { HttpResponse, getResponse, http } from 'msw'
export type { DefaultBodyType, PathParams } from 'msw'
