import { Empty } from 'antd'
import type { ReactNode } from 'react'

/** Trạng thái rỗng thống nhất: nói rõ vì sao rỗng và (nếu có) việc người dùng làm tiếp. */
export function EmptyState({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={title} style={{ margin: '24px 0' }}>
      {action}
    </Empty>
  )
}
