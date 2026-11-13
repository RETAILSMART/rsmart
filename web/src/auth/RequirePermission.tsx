import { Card, Spin } from 'antd'
import type { ReactNode } from 'react'
import { Navigate } from 'react-router'
import type { Quyen } from '../api/types.ts'
import { firstAllowedPath } from '../app/navigation.ts'
import { QueryError } from '../components/QueryError.tsx'
import { ForbiddenPage } from '../pages/ForbiddenPage.tsx'
import { usePermissions } from './usePermissions.ts'

function Loading() {
  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
        <Spin description="Đang kiểm tra quyền…" />
      </div>
    </Card>
  )
}

/** Bọc một trang: đang tải quyền → chờ; lỗi → báo lỗi + thử lại; không có quyền → trang 403. */
export function RequirePermission({ quyen, children }: { quyen?: Quyen; children: ReactNode }) {
  const perm = usePermissions()
  if (!quyen) return children
  if (perm.status === 'loading') return <Loading />
  if (perm.status === 'error') {
    return (
      <QueryError title="Không xác định được quyền của tài khoản" error={perm.error} onRetry={perm.retry} />
    )
  }
  return perm.can(quyen) ? children : <ForbiddenPage tenVaiTro={perm.taiKhoan.vaiTro.tenVaiTro} />
}

/** "/" → trang đầu tiên vai trò hiện tại được mở (chủ cửa hàng: Tổng quan; thu ngân: Hàng hóa…). */
export function HomeRedirect() {
  const perm = usePermissions()
  if (perm.status === 'loading') return <Loading />
  if (perm.status === 'error') {
    return (
      <QueryError title="Không xác định được quyền của tài khoản" error={perm.error} onRetry={perm.retry} />
    )
  }
  const target = firstAllowedPath(perm.can)
  return target ? (
    <Navigate to={target} replace />
  ) : (
    <ForbiddenPage tenVaiTro={perm.taiKhoan.vaiTro.tenVaiTro} />
  )
}
