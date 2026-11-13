import { useEffect, useRef } from 'react'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/**
 * Phím tắt toàn trang (KeyboardEvent.key: "/", "F2", "Escape"…).
 * Phím ký tự (như "/") bị bỏ qua khi đang gõ trong ô nhập; phím chức năng (F1–F12, Escape) luôn hoạt động.
 */
export function useHotkey(key: string, handler: (event: KeyboardEvent) => void, enabled = true): void {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    const isFunctionKey = /^(F\d{1,2}|Escape)$/.test(key)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== key || event.ctrlKey || event.metaKey || event.altKey) return
      if (!isFunctionKey && isTyping(event.target)) return
      event.preventDefault()
      ref.current(event)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [key, enabled])
}
