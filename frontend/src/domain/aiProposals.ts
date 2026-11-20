/**
 * Trạng thái đề xuất nhập hàng (AI-04) cần người duyệt. `INSUFFICIENT_DATA` (dự báo cũ > 2 ngày — F-04, hàng mới
 * chưa có lịch sử, lệch kho) và `NO_ORDER_NEEDED` KHÔNG duyệt được — dùng chung cho API giả lập và giao diện.
 */
export const AI04_ACTIONABLE_STATUSES = ['RECOMMENDED', 'REQUIRES_MANAGER_REVIEW'] as const

export const isAi04ActionableStatus = (status: string): boolean =>
  (AI04_ACTIONABLE_STATUSES as readonly string[]).includes(status)
