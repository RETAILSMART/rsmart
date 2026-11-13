import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { server } from '../mocks/server.ts'

// jsdom thiếu một số API trình duyệt mà Ant Design dùng
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
  // jsdom không hỗ trợ getComputedStyle(el, '::pseudo') — bỏ tham số pseudo để tránh log nhiễu khi Ant Design đo kích thước
  const originalGetComputedStyle = window.getComputedStyle.bind(window)
  window.getComputedStyle = (element: Element) => originalGetComputedStyle(element)
}

// API giả lập chạy trong test; request không có handler → lỗi ngay (không âm thầm gọi mạng thật)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  cleanup()
})
afterAll(() => server.close())
