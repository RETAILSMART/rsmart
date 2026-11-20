import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { AppProviders } from './app/providers.tsx'
import { router } from './app/router.ts'
import { ENV } from './config/env.ts'
import './styles/global.css'

/** Bật API giả lập (MSW) trước khi render để request đầu tiên đã được phục vụ. */
async function enableMocking(): Promise<void> {
  // Bản build máy chủ (VITE_USE_MOCK=false lúc build): điều kiện tĩnh → Vite bỏ hẳn MSW + API giả lập khỏi gói
  // (trước đây vẫn đóng gói ~650 KB và Service Worker của POS lưu sẵn dù không bao giờ dùng)
  if (import.meta.env.VITE_USE_MOCK === 'false' || !ENV.useMock) return
  const { worker } = await import('./nghiep-vu/browser.ts')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
}

/** Chạy với máy chủ (bản build): Service Worker giữ giao diện để POS mở lại được khi mất mạng. */
function registerServiceWorker(): void {
  if (ENV.useMock || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/pos-sw.js').catch(() => {
      /* trình duyệt chặn (VD: không phải localhost / HTTPS) — vẫn bán offline được, chỉ không tải lại trang khi mất mạng */
    })
  })
}

registerServiceWorker()

void enableMocking().then(() => {
  const container = document.getElementById('root')
  if (!container) throw new Error('Không tìm thấy phần tử #root trong index.html')
  createRoot(container).render(
    <StrictMode>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  )
})
