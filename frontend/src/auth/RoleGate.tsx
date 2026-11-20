import type { ReactNode } from 'react'
import type { Quyen } from '../api/types.ts'
import { usePermissions } from './usePermissions.ts'

/** Chỉ hiển thị nội dung khi người dùng có quyền `quyen` (trong lúc đang tải quyền: hiển thị `fallback`). */
export function RoleGate({
  quyen,
  children,
  fallback = null,
}: {
  quyen: Quyen
  children: ReactNode
  fallback?: ReactNode
}) {
  const { can } = usePermissions()
  return can(quyen) ? children : fallback
}
