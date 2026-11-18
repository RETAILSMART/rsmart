/**
 * Việc hằng ngày theo GIỜ THỰC (giờ VN) — sao lưu 01:30, AI 02:00 (chủ dự án chốt 18/11/2026: chạy bù khi máy chủ chạy lại).
 *
 * Không dùng một setTimeout dài tới giờ chạy: trên macOS đồng hồ của bộ hẹn giờ Node đứng yên khi máy ngủ, nên ngủ 5 tiếng
 * là việc trễ 5 tiếng. Thay vào đó cứ `tickMs` (30 giây) so đồng hồ thật với giờ chạy kế tiếp: máy thức dậy sau giờ chạy →
 * nhịp kế tiếp thấy đã quá giờ → chạy MỘT lần (ngủ qua nhiều đêm cũng chỉ một lần), rồi hẹn sang ngày sau.
 * Lúc khởi động: `canChayBu()` trả true (VD bản sao lưu mới nhất cũ hơn 24 giờ) → chạy ngay một lần.
 */
export const TICK_MS = 30_000
const VN_OFFSET_MS = 7 * 3_600_000 // Asia/Ho_Chi_Minh không có giờ mùa hè

/** Lần chạy kế tiếp của "HH:mm" giờ VN sau thời điểm `now`. */
export function nextRunAt(schedule: string, now: Date): Date {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule)
  if (!m) throw new Error(`Giờ chạy không hợp lệ: ${schedule} (cần HH:mm)`)
  const vn = new Date(now.getTime() + VN_OFFSET_MS)
  const target =
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), Number(m[1]), Number(m[2])) -
    VN_OFFSET_MS
  return new Date(target > now.getTime() ? target : target + 86_400_000)
}

export interface DailyJobOptions {
  /** "HH:mm" giờ VN. */
  schedule: string
  run: (lyDo: 'DUNG_GIO' | 'CHAY_BU') => void
  /** Lúc khởi động: đã lỡ lần chạy gần nhất (máy tắt / ngủ / mới cài) → true để chạy bù ngay. */
  canChayBu?: () => boolean
  now?: () => Date
  tickMs?: number
  /** Test: thay setInterval (nhận hàm nhịp, trả hàm dừng). */
  every?: (fn: () => void, ms: number) => () => void
  log?: (msg: string) => void
}

export interface DailyJob {
  /** Lần chạy đúng giờ kế tiếp (ISO UTC). */
  nextAt(): string
  /** Một nhịp kiểm tra (test gọi trực tiếp). */
  tick(): void
  stop(): void
}

/** Lần chạy theo lịch gần nhất ĐÃ QUA (≤ now). */
export function previousRunAt(schedule: string, now: Date): Date {
  return new Date(nextRunAt(schedule, now).getTime() - 86_400_000)
}

export function startDailyJob(o: DailyJobOptions): DailyJob {
  const now = o.now ?? (() => new Date())
  const every =
    o.every ??
    ((fn: () => void, ms: number) => {
      const t = setInterval(fn, ms)
      t.unref?.()
      return () => clearInterval(t)
    })
  let next = nextRunAt(o.schedule, now())
  const tick = () => {
    const t = now()
    if (t.getTime() < next.getTime()) return
    next = nextRunAt(o.schedule, t)
    o.run('DUNG_GIO')
  }
  let chayBu = false
  try {
    chayBu = o.canChayBu?.() ?? false
  } catch (e) {
    o.log?.(`Không kiểm được lần chạy trước: ${String(e)}`)
  }
  if (chayBu) o.run('CHAY_BU')
  const stop = every(tick, o.tickMs ?? TICK_MS)
  return { nextAt: () => next.toISOString(), tick, stop }
}
