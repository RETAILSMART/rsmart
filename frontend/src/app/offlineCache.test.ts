/**
 * Bản lưu dữ liệu POS trên máy (tải lại trang khi mất mạng): chỉ lưu truy vấn POS cần, không lưu báo cáo / giá vốn;
 * nạp lại rồi đánh dấu cũ để có mạng thì tải mới; bỏ bản quá 24 giờ hoặc hỏng; xóa được.
 */
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OFFLINE_CACHE_KEY,
  OFFLINE_CACHE_MAX_AGE_MS,
  clearOfflineCache,
  hydrateOfflineCache,
  installOfflineCache,
} from './offlineCache.ts'

const saved = () =>
  JSON.parse(localStorage.getItem(OFFLINE_CACHE_KEY) ?? 'null') as {
    savedAt: number
    entries: { queryKey: unknown[]; data: unknown }[]
  } | null

beforeEach(() => {
  clearOfflineCache()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('Bản lưu dữ liệu POS trên máy', () => {
  it('chỉ lưu truy vấn POS cần (phiên, cấu hình, ca, KM đang áp dụng…), gộp ghi sau 500 ms', () => {
    const client = new QueryClient()
    const stop = installOfflineCache(client)
    client.setQueryData(['tai-khoan', 'hien-tai'], { data: { maNguoiDung: 'ND003' } })
    client.setQueryData(['cau-hinh'], { data: { maxDiscount: 30 } })
    client.setQueryData(['khuyen-mai', 'dang-ap-dung', { ngay: '2026-11-18' }], { data: [] })
    client.setQueryData(['bao-cao', 'cuoi-ngay'], { data: { loiNhuan: 1 } })
    client.setQueryData(['san-pham', { q: 'bia' }], { data: [] })
    client.setQueryData(['khuyen-mai'], { data: ['tat ca'] }) // danh sách KM quản lý — không lưu
    expect(saved()).toBeNull()
    vi.advanceTimersByTime(500)
    const keys = saved()
      ?.entries.map((e) => JSON.stringify(e.queryKey))
      .sort()
    expect(keys).toEqual([
      '["cau-hinh"]',
      '["khuyen-mai","dang-ap-dung",{"ngay":"2026-11-18"}]',
      '["tai-khoan","hien-tai"]',
    ])
    stop()
  })

  it('nạp lại vào bộ nhớ truy vấn và đánh dấu cũ (có mạng thì tải mới)', () => {
    const a = new QueryClient()
    const stop = installOfflineCache(a)
    a.setQueryData(['ca-lam-viec', 'hien-tai'], { data: { maCa: 'CA000007' } })
    vi.advanceTimersByTime(500)
    stop()

    const b = new QueryClient()
    expect(hydrateOfflineCache(b)).toBe(1)
    expect(b.getQueryData(['ca-lam-viec', 'hien-tai'])).toEqual({ data: { maCa: 'CA000007' } })
    expect(b.getQueryState(['ca-lam-viec', 'hien-tai'])?.isInvalidated).toBe(true)
  })

  it('bỏ bản lưu quá 24 giờ, bản hỏng, bản khác phiên bản', () => {
    const a = new QueryClient()
    const stop = installOfflineCache(a)
    a.setQueryData(['cua-hang', 'hien-tai'], { data: { ten: 'RSMart' } })
    vi.advanceTimersByTime(500)
    stop()
    const savedAt = saved()?.savedAt ?? 0

    expect(hydrateOfflineCache(new QueryClient(), savedAt + OFFLINE_CACHE_MAX_AGE_MS)).toBe(1)
    expect(hydrateOfflineCache(new QueryClient(), savedAt + OFFLINE_CACHE_MAX_AGE_MS + 1)).toBe(0)
    expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toBeNull() // quá hạn → xóa luôn

    localStorage.setItem(OFFLINE_CACHE_KEY, '{hỏng')
    expect(hydrateOfflineCache(new QueryClient())).toBe(0)
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({ v: 2, savedAt: Date.now(), entries: [] }))
    expect(hydrateOfflineCache(new QueryClient())).toBe(0)
  })

  it('bản lưu bị sửa tay chèn khóa lạ → không nạp khóa ngoài danh sách', () => {
    localStorage.setItem(
      OFFLINE_CACHE_KEY,
      JSON.stringify({
        v: 1,
        savedAt: Date.now(),
        entries: [
          { queryKey: ['bao-cao', 'loi-nhuan'], data: { x: 1 }, updatedAt: 1 },
          { queryKey: ['danh-muc'], data: { data: [] }, updatedAt: 1 },
        ],
      }),
    )
    const c = new QueryClient()
    hydrateOfflineCache(c)
    expect(c.getQueryData(['bao-cao', 'loi-nhuan'])).toBeUndefined()
    expect(c.getQueryData(['danh-muc'])).toEqual({ data: [] })
  })
})

describe('Đăng xuất giữa lúc đang hẹn ghi', () => {
  it('xóa bản lưu hủy lần ghi đã hẹn — không ghi lại phiên vừa đăng xuất', () => {
    const client = new QueryClient()
    const stop = installOfflineCache(client)
    client.setQueryData(['tai-khoan', 'hien-tai'], { data: { maNguoiDung: 'ND001' } })
    clearOfflineCache()
    vi.advanceTimersByTime(1000)
    expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toBeNull()
    client.setQueryData(['tai-khoan', 'hien-tai'], { data: { maNguoiDung: 'ND003' } }) // đăng nhập lại → lưu bình thường
    vi.advanceTimersByTime(500)
    expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toContain('ND003')
    stop()
  })
})
