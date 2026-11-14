/** % thay đổi so với hôm qua; hôm qua = 0 → không so sánh được. */
export function deltaPct(today: number, yesterday: number): number | null {
  if (yesterday === 0) return null
  return Math.round(((today - yesterday) / Math.abs(yesterday)) * 1000) / 10
}
