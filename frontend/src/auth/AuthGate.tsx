import { Button, Result, Spin } from 'antd'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ApiError } from '../api/client.ts'
import { useTaiKhoan } from '../api/hooks.ts'
import { ENV } from '../config/env.ts'
import { isNetworkError } from '../pages/pos/offline.ts'
import { loginPath } from './authPaths.ts'

/**
 * Chặn mọi trang khi chạy với backend thật: chưa đăng nhập / hết phiên → trang đăng nhập (nhớ trang đang mở);
 * đang dùng mật khẩu tạm → trang đổi mật khẩu. Bản demo (API giả lập) không có đăng nhập — đi thẳng.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  if (ENV.useMock) return children
  return <RealAuthGate>{children}</RealAuthGate>
}

function RealAuthGate({ children }: { children: ReactNode }) {
  const q = useTaiKhoan()
  const location = useLocation()
  if (q.isPending)
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spin description="Đang kiểm tra đăng nhập…" />
      </div>
    )
  // Mất mạng nhưng còn phiên đã lưu trên máy (tải lại trang lúc mất mạng) → cho vào, POS bán offline như thường
  if (q.isError && q.data && isNetworkError(q.error) && !q.data.batBuocDoiMatKhau) return children
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.status === 401)
      return <Navigate to={loginPath(location.pathname + location.search)} replace />
    return (
      <Result
        status="error"
        title="Không kết nối được máy chủ RSMart"
        subTitle={q.error.message}
        extra={
          <Button type="primary" onClick={() => void q.refetch()}>
            Thử lại
          </Button>
        }
      />
    )
  }
  if (q.data.batBuocDoiMatKhau) return <Navigate to="/doi-mat-khau" replace />
  return children
}
