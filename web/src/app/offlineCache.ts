/**
 * POS mở lại được khi mất mạng (chủ dự án chốt 18/11/2026) — phần dữ liệu: lưu trên máy bản sao các truy vấn POS cần để
 * bán tiếp sau khi TẢI LẠI TRANG lúc mất mạng (phiên đăng nhập, cửa hàng, cấu hình, nhóm hàng, đơn vị, ca hiện tại,
 * khuyến mại đang áp dụng). Danh mục hàng đã có bản lưu riêng (pages/pos/offline.ts); mã giao diện do Service Worker giữ.
 *
 * Khi khởi động: nạp bản lưu vào bộ nhớ truy vấn rồi đánh dấu cũ → có mạng thì tải lại ngay, mất mạng thì dùng bản lưu.
 * Không lưu giá vốn / báo cáo; bỏ bản lưu quá 24 giờ (máy chủ chỉ nhận hóa đơn bán offline trong 24 giờ); xóa khi đăng xuất.
 */
import type { Query, QueryClient, QueryKey } from '@tanstack/react-query'

export const OFFLINE_CACHE_KEY = 'rsmart.offline.cache.v1'
export const OFFLINE_CACHE_MAX_AGE_MS = 24 * 3_600_000

/** Tiền tố khóa truy vấn được lưu (khớp phần đầu của queryKey). */
export const PERSISTED_PREFIXES: readonly QueryKey[] = [
  ['tai-khoan', 'hien-tai'],
  ['cua-hang', 'hien-tai'],
  ['cau-hinh'],
  ['danh-muc'],
  ['don-vi-tinh'],
  ['ca-lam-viec', 'hien-tai'],
  ['khuyen-mai', 'dang-ap-dung'],
]

interface Entry {
  queryKey: QueryKey
  data: unknown
  updatedAt: number
}

const matches = (key: QueryKey) =>
  PERSISTED_PREFIXES.some(
    (p) => p.length <= key.length && p.every((v, i) => JSON.stringify(v) === JSON.stringify(key[i])),
  )

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** Tăng mỗi lần xóa: lần ghi đã hẹn trước khi xóa (đăng xuất) bị bỏ, không ghi lại phiên cũ. */
let generation = 0

export function clearOfflineCache(): void {
  generation += 1
  try {
    storage()?.removeItem(OFFLINE_CACHE_KEY)
  } catch {
    /* bộ nhớ bị chặn — bỏ qua */
  }
}

function save(client: QueryClient): void {
  const entries: Entry[] = client
    .getQueryCache()
    .getAll()
    .filter((q: Query) => q.state.status === 'success' && q.state.data !== undefined && matches(q.queryKey))
    .map((q) => ({ queryKey: q.queryKey, data: q.state.data, updatedAt: q.state.dataUpdatedAt }))
  try {
    storage()?.setItem(OFFLINE_CACHE_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), entries }))
  } catch {
    /* đầy bộ nhớ — POS vẫn chạy, chỉ không mở lại được khi mất mạng */
  }
}

/** Nạp bản lưu (nếu còn hạn) rồi đánh dấu cũ để tải lại khi có mạng. Trả số truy vấn đã nạp. */
export function hydrateOfflineCache(client: QueryClient, now = Date.now()): number {
  type Saved = { v: number; savedAt: number; entries: Entry[] }
  let parsed: Saved | null
  try {
    const raw = storage()?.getItem(OFFLINE_CACHE_KEY)
    parsed = raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    parsed = null
  }
  if (!parsed || parsed.v !== 1 || now - parsed.savedAt > OFFLINE_CACHE_MAX_AGE_MS) {
    if (parsed) clearOfflineCache()
    return 0
  }
  for (const e of parsed.entries)
    if (matches(e.queryKey)) client.setQueryData(e.queryKey, e.data, { updatedAt: e.updatedAt })
  void client.invalidateQueries({ predicate: (q) => matches(q.queryKey) })
  return parsed.entries.length
}

/** Ghi lại bản lưu mỗi khi một truy vấn được lưu tải xong (gộp ghi trong 500 ms). */
export function installOfflineCache(client: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const unsub = client.getQueryCache().subscribe((ev) => {
    if (ev.type !== 'updated' || ev.action.type !== 'success' || !matches(ev.query.queryKey)) return
    if (timer) clearTimeout(timer)
    const gen = generation
    timer = setTimeout(() => {
      if (gen === generation) save(client)
    }, 500)
  })
  return () => {
    unsub()
    if (timer) clearTimeout(timer)
  }
}
