import { App } from 'antd'
import { useEffect, useRef } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router'

/** Hỏi lại trước khi rời trang (trong app hoặc đóng tab) khi còn thay đổi chưa lưu. */
export function useUnsavedGuard(dirty: boolean, message = 'Thay đổi chưa được lưu sẽ mất. Vẫn rời trang?') {
  const { modal } = App.useApp()
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  )
  // Đối tượng blocker đổi định danh mỗi lần render khi đang chặn → chỉ mở MỘT hộp thoại cho mỗi lần chặn
  const asking = useRef(false)
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    modal.confirm({
      title: 'Rời trang?',
      content: message,
      okText: 'Rời trang',
      cancelText: 'Ở lại',
      onOk: () => {
        asking.current = false
        blocker.proceed()
      },
      onCancel: () => {
        asking.current = false
        blocker.reset()
      },
    })
  }, [blocker, message, modal])
  useBeforeUnload((event) => {
    if (dirty) event.preventDefault()
  })
}
