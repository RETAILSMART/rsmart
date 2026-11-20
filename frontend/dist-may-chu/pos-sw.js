/*
 * Service Worker của RSMart khi chạy với máy chủ (chủ dự án chốt 18/11/2026: POS mở lại được khi mất mạng).
 * - Cài đặt: tải danh sách file giao diện của bản build (sw-manifest.json) và lưu hết vào bộ nhớ đệm.
 * - Trang (điều hướng): thử mạng trước; mất mạng → trang đã lưu → POS mở lại, hàng đợi hóa đơn còn trên máy.
 * - File giao diện (/assets/…, tên có mã băm, không đổi nội dung): bộ nhớ đệm trước.
 * - /api/…: KHÔNG lưu — dữ liệu luôn từ máy chủ; khi mất mạng ứng dụng tự chuyển sang bán offline.
 * Bản build mới → tên bộ nhớ đệm mới, bản cũ bị xóa khi kích hoạt.
 */
const PREFIX = 'rsmart-app-'

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/sw-manifest.json', { cache: 'no-store' })
      const manifest = await res.json()
      const cache = await caches.open(PREFIX + manifest.build)
      await cache.addAll(['/', ...manifest.files.map((f) => '/' + f)])
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/sw-manifest.json', { cache: 'no-store' }).catch(() => null)
      const current = res && res.ok ? PREFIX + (await res.json()).build : null
      if (current)
        for (const name of await caches.keys())
          if (name.startsWith(PREFIX) && name !== current) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/healthz')
    return
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match('/')) || Response.error()))
    return
  }
  event.respondWith(
    (async () => {
      const hit = await caches.match(req)
      if (hit) return hit
      return fetch(req)
    })(),
  )
})
