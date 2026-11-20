import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetDemoData, setDataDriver } from '../nghiep-vu/db.ts'
import { memoryDriver } from '../nghiep-vu/memoryDriver.ts'
import { server } from '../nghiep-vu/server.ts'
import { schemaCheckedDriver } from './schemaValidator.ts'

// Mọi document bản demo ghi phải qua được $jsonSchema của MongoDB (database/schema) — như khi chạy với backend thật
setDataDriver(schemaCheckedDriver(memoryDriver))

// Nhiều file test chạy song song → máy chậm hơn; chờ tối đa 5 s thay vì 1 s mặc định (test qua nhanh vẫn kết thúc ngay)
configure({ asyncUtilTimeout: 5000 })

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
  resetDemoData() // mỗi test bắt đầu lại từ dữ liệu demo gốc
})
afterAll(() => server.close())
