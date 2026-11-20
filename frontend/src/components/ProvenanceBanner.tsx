import { Alert, Space } from 'antd'
import type { ReactNode } from 'react'
import { type IsoInstant, formatInstant, isOlderThanHours } from '../domain/date.ts'

/**
 * Nhãn nguồn gốc dữ liệu (CLAUDE.md INV-11, §10): dữ liệu mô phỏng KHÔNG BAO GIỜ được trình bày như số thật.
 * Có `generatedAt` + `staleAfterHours` → thêm cảnh báo dữ liệu cũ (INV-02, mặc định 36 giờ cho output AI).
 */
export function ProvenanceBanner({
  isSynthetic,
  message = 'Dữ liệu mô phỏng — chưa phải số liệu thật của cửa hàng.',
  description,
  generatedAt,
  staleAfterHours,
  now = new Date(),
}: {
  isSynthetic: boolean
  message?: ReactNode
  description?: ReactNode
  generatedAt?: IsoInstant
  staleAfterHours?: number
  now?: Date
}) {
  const stale =
    generatedAt !== undefined &&
    staleAfterHours !== undefined &&
    isOlderThanHours(generatedAt, now, staleAfterHours)
  if (!isSynthetic && !stale) return null
  return (
    <Space orientation="vertical" size={8} style={{ width: '100%' }}>
      {isSynthetic ? (
        <Alert type="warning" showIcon role="note" title={message} description={description} />
      ) : null}
      {stale ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          title={`Dữ liệu cũ hơn ${staleAfterHours} giờ`}
          description={`Sinh lúc ${formatInstant(generatedAt)}. Số liệu có thể không còn đúng.`}
        />
      ) : null}
    </Space>
  )
}
