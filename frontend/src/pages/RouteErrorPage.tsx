import { Button, Result } from 'antd'
import { isRouteErrorResponse, useRouteError } from 'react-router'

/** Lỗi không mong đợi khi hiển thị trang — không để màn hình trắng. */
export function RouteErrorPage() {
  const error = useRouteError()
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Lỗi không xác định'
  return (
    <Result
      status="error"
      title="Đã xảy ra lỗi khi hiển thị trang"
      subTitle={detail}
      extra={
        <Button type="primary" onClick={() => window.location.assign('/tong-quan')}>
          Tải lại trang Tổng quan
        </Button>
      }
    />
  )
}
