/**
 * Chống dò mật khẩu: đếm lần sai theo khóa (VD người duyệt + IP) trong cửa sổ thời gian; đủ ngưỡng → tạm khóa.
 * Bộ đếm trong bộ nhớ tiến trình (đủ cho một máy chủ — khởi động lại là mất, xem backend/README "Giới hạn").
 */
export interface Throttle {
  /** Còn bị khóa bao nhiêu phút (0 = không khóa). */
  lockedMinutes(key: string, now?: number): number
  fail(key: string, now?: number): void
  success(key: string): void
  reset(): void
}

export function createThrottle(maxFailures = 5, windowMs = 15 * 60_000): Throttle {
  const state = new Map<string, { count: number; first: number; lockedUntil: number }>()
  return {
    lockedMinutes(key, now = Date.now()) {
      const s = state.get(key)
      return s && s.lockedUntil > now ? Math.ceil((s.lockedUntil - now) / 60_000) : 0
    },
    fail(key, now = Date.now()) {
      const cur = state.get(key)
      const s = cur && now - cur.first < windowMs ? cur : { count: 0, first: now, lockedUntil: 0 }
      s.count += 1
      if (s.count >= maxFailures) s.lockedUntil = now + windowMs
      state.set(key, s)
    },
    success(key) {
      state.delete(key)
    },
    reset() {
      state.clear()
    },
  }
}
