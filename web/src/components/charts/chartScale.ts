/** Thang đo cho biểu đồ tự vẽ (DailyChart). */
/** Mốc trục y "tròn": 0, bước 1/2/2,5/5 × 10^k, 4–5 mốc. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1]
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw
  const ticks: number[] = []
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Math.round(v * 1000) / 1000)
  return ticks
}

/** Mốc tiền gọn: 0 · 500 N · 20 tr · 1,2 tỷ. */
export function compactVnd(v: number): string {
  const fmt = (x: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
  if (Math.abs(v) >= 1e9) return `${fmt(v / 1e9)} tỷ`
  if (Math.abs(v) >= 1e6) return `${fmt(v / 1e6)} tr`
  if (Math.abs(v) >= 1e3) return `${fmt(v / 1e3)} N`
  return fmt(v)
}
