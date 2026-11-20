/**
 * Hook React cho bán khi mất mạng (pages/pos/offline.ts): hàng đợi hóa đơn của người dùng, vòng gửi lại tự động, danh
 * mục hàng trên máy để tìm hàng / quét mã vạch khi mất mạng.
 */
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { apiGet, apiSend } from '../../api/client.ts'
import { fetchSanPhamList, invalidateSaleQueries } from '../../api/hooks.ts'
import type { CaLamViec, HoaDon, HoaDonBody, ItemResponse, SanPhamListItem } from '../../api/types.ts'
import { ENV } from '../../config/env.ts'
import { type IsoInstant, businessNow } from '../../domain/date.ts'
import { type HoaDonDaGui, type OfflineQueue, isNetworkError, offlineQueue } from './offline.ts'

/** Nhịp thử gửi lại / thử kết nối khi đang mất mạng. */
const NHIP_DONG_BO_MS = 15_000
/** Danh mục hàng trên máy làm mới mỗi 5 phút khi có mạng (giá mới nhất → ít hóa đơn offline lệch giá lúc bán). */
const NHIP_DANH_MUC_MS = 5 * 60_000

export const posNow = (): IsoInstant => businessNow(new Date(), ENV.demoToday)

export function useOfflineQueue(userKey: string) {
  const q = offlineQueue(userKey)
  const snap = useSyncExternalStore(q.subscribe, q.getSnapshot)
  return { q, snap }
}

const sendHoaDon = (body: HoaDonBody) =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', body).then((r) => r.data)

/** Gửi ngay các hóa đơn chờ gửi; gửi được → làm mới dữ liệu bán hàng. */
export async function syncOfflineNow(userKey: string, qc: QueryClient): Promise<HoaDonDaGui[]> {
  const sent = await offlineQueue(userKey).sync(sendHoaDon, posNow)
  if (sent.length) void invalidateSaleQueries(qc)
  return sent
}

/**
 * Tự gửi hàng đợi: khi mở màn hình, khi trình duyệt báo có mạng lại, và mỗi 15 giây khi còn hóa đơn chờ gửi hoặc đang
 * mất mạng (thử kết nối bằng GET ca hiện tại). Gửi được → làm mới dữ liệu bán hàng, báo cho thu ngân (`onSent`).
 */
export function useOfflineSync(userKey: string, onSent?: (sent: HoaDonDaGui[]) => void) {
  const qc = useQueryClient()
  const onSentRef = useRef(onSent)
  useEffect(() => {
    onSentRef.current = onSent
  })
  useEffect(() => {
    if (!userKey) return
    const q: OfflineQueue = offlineQueue(userKey)
    let alive = true
    const run = async () => {
      const s = q.getSnapshot()
      if (s.hangDoi.some((h) => h.trangThai === 'CHO_GUI')) {
        const sent = await syncOfflineNow(userKey, qc)
        if (sent.length && alive) onSentRef.current?.(sent)
      } else if (!s.mangOn) {
        try {
          await apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai')
          q.setMangOn(true)
        } catch (e) {
          q.setMangOn(!isNetworkError(e))
        }
      }
    }
    void run()
    const onOnline = () => void run()
    const onOffline = () => q.setMangOn(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    const timer = setInterval(() => {
      const s = q.getSnapshot()
      if (!s.mangOn || s.hangDoi.some((h) => h.trangThai === 'CHO_GUI')) void run()
    }, NHIP_DONG_BO_MS)
    return () => {
      alive = false
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      clearInterval(timer)
    }
  }, [userKey, qc])
}

// ---------------------------------------------------------------- Danh mục hàng trên máy

export interface CatalogSnapshot {
  items: readonly SanPhamListItem[]
  capNhatLuc: IsoInstant | null
}

const CATALOG_KEY = 'rsmart.pos.danhMuc.v1'

const isCatalog = (v: unknown): v is CatalogSnapshot =>
  typeof v === 'object' && v !== null && Array.isArray((v as CatalogSnapshot).items)

class CatalogStore {
  private state: CatalogSnapshot = { items: [], capNhatLuc: null }
  private loaded = false
  private refreshing: Promise<void> | null = null
  private readonly listeners = new Set<() => void>()

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  readonly getSnapshot = () => {
    if (!this.loaded) {
      this.loaded = true
      try {
        const raw = window.localStorage.getItem(CATALOG_KEY)
        const parsed: unknown = raw ? JSON.parse(raw) : null
        if (isCatalog(parsed)) this.state = parsed
      } catch {
        // không đọc được → tải lại khi có mạng
      }
    }
    return this.state
  }

  /** Tải toàn bộ hàng đang kinh doanh (100 / trang). Lỗi (mất mạng) → giữ bản cũ. */
  refresh(): Promise<void> {
    this.refreshing ??= (async () => {
      try {
        const items: SanPhamListItem[] = []
        for (let currentItem = 0; ; currentItem += 100) {
          const r = await fetchSanPhamList({ pageSize: 100, currentItem, dangKinhDoanh: true })
          // Không lưu giá vốn xuống máy (dữ liệu nhạy cảm — POS không cần)
          items.push(
            ...r.data.map((x) => {
              const sp = { ...x }
              delete sp.giaVonBinhQuan
              delete sp.giaVonKiemSanBien
              return sp
            }),
          )
          if (!r.data.length || items.length >= r.meta.total) break
        }
        this.state = { items, capNhatLuc: posNow() }
        this.loaded = true
        try {
          window.localStorage.setItem(CATALOG_KEY, JSON.stringify(this.state))
        } catch {
          // bộ nhớ đầy / bị chặn — vẫn dùng được trong phiên này
        }
        for (const fn of this.listeners) fn()
      } catch {
        // mất mạng — dùng bản đã có
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }

  /** Chỉ cho test. */
  reset() {
    this.state = { items: [], capNhatLuc: null }
    this.loaded = false
  }
}

export const posCatalog = new CatalogStore()

/** Danh mục hàng trên máy; `mangOn` = true thì tải ngay và làm mới mỗi 5 phút. */
export function usePosCatalog(mangOn: boolean): CatalogSnapshot {
  const snap = useSyncExternalStore(posCatalog.subscribe, posCatalog.getSnapshot)
  useEffect(() => {
    if (!mangOn) return
    void posCatalog.refresh()
    const t = setInterval(() => void posCatalog.refresh(), NHIP_DANH_MUC_MS)
    return () => clearInterval(t)
  }, [mangOn])
  return snap
}
