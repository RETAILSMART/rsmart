import { Alert, Button, Tooltip } from 'antd'
import { ApiError } from '../api/client.ts'

/**
 * Hiển thị lỗi gọi API kèm mã lỗi và nút thử lại.
 * `compact` cho vùng hẹp (panel lọc): chỉ tiêu đề + mã lỗi, nội dung đầy đủ nằm trong tooltip.
 */
export function QueryError({
  error,
  onRetry,
  title = 'Không tải được dữ liệu',
  compact = false,
}: {
  error: Error
  onRetry?: () => void
  title?: string
  compact?: boolean
}) {
  const code = error instanceof ApiError ? error.code : undefined
  const retry = onRetry ? (
    <Button size="small" onClick={onRetry}>
      Thử lại
    </Button>
  ) : undefined
  if (compact) {
    return (
      <Tooltip title={error.message}>
        <Alert
          type="error"
          showIcon
          role="alert"
          title={title}
          description={
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
              {code ? <span className="rs-mono">{code}</span> : null}
              {retry}
            </div>
          }
        />
      </Tooltip>
    )
  }
  return (
    <Alert
      type="error"
      showIcon
      role="alert"
      title={title}
      description={code ? `${error.message} (${code})` : error.message}
      action={retry}
    />
  )
}
