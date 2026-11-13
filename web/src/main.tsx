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
  if (!ENV.useMock) return
  const { worker } = await import('./mocks/browser.ts')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
}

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
