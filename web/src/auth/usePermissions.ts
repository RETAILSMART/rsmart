import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useTaiKhoan } from '../api/hooks.ts'
import type { Quyen, TaiKhoanHienTai } from '../api/types.ts'
import { setDemoVaiTro, setGiaLapLoiMayChu } from './demoSession.ts'

export type PermissionState =
  | { status: 'loading'; taiKhoan?: undefined; can: (q: Quyen) => false }
  | { status: 'error'; taiKhoan?: undefined; can: (q: Quyen) => false; error: Error; retry: () => void }
  | { status: 'ready'; taiKhoan: TaiKhoanHienTai; can: (q: Quyen) => boolean }

const deny = () => false as const

/**
 * Quyền của người đang đăng nhập, lấy từ API (GET /tai-khoan/hien-tai).
 * Đây là quyền để HIỂN THỊ (ẩn menu, ẩn nút). Dữ liệu nhạy cảm (giá vốn) do API tự lọc — không tin vào client.
 */
export function usePermissions(): PermissionState {
  const query = useTaiKhoan()
  const quyen = query.data?.vaiTro.quyen
  const can = useCallback((q: Quyen) => (quyen ? quyen.includes(q) : false), [quyen])
  if (query.data) return { status: 'ready', taiKhoan: query.data, can }
  if (query.isError)
    return { status: 'error', can: deny, error: query.error, retry: () => void query.refetch() }
  return { status: 'loading', can: deny }
}

/**
 * Đổi vai trò demo: ghi phiên rồi XÓA SẠCH dữ liệu đã tải (resetQueries) để không còn dữ liệu của vai trò cũ
 * (ví dụ giá vốn) nằm trong bộ nhớ đệm khi chuyển sang thu ngân.
 */
export function useSwitchDemoRole() {
  const queryClient = useQueryClient()
  return useCallback(
    (maVaiTro: string) => {
      setDemoVaiTro(maVaiTro)
      void queryClient.resetQueries()
    },
    [queryClient],
  )
}

export function useToggleServerError() {
  const queryClient = useQueryClient()
  return useCallback(
    (on: boolean) => {
      setGiaLapLoiMayChu(on)
      void queryClient.resetQueries()
    },
    [queryClient],
  )
}
