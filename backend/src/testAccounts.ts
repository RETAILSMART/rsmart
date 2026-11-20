/**
 * Mật khẩu thử của 4 tài khoản seed — CHỈ cho database test và máy chủ thử (dữ liệu tạm, mất khi tắt). File không phụ
 * thuộc gì để e2e của web (frontend/e2e) dùng chung. Database thật: chủ cửa hàng tự đặt bằng `npm run tai-khoan:dat-mat-khau`.
 */
export const TEST_PASSWORDS: Record<string, string> = {
  chu_cua_hang: 'Chu-cua-hang-2026',
  quan_ly: 'Quan-ly-cua-hang-2026',
  thu_ngan_1: 'Thu-ngan-quay-2026',
  thu_kho: 'Thu-kho-hang-2026',
}
