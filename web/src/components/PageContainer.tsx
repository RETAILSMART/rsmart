import { Flex, Typography } from 'antd'
import type { ReactNode } from 'react'

/** Khung chuẩn của một trang quản trị: tiêu đề + mô tả + vùng thao tác + nội dung. */
export function PageContainer({
  title,
  description,
  extra,
  children,
}: {
  title: string
  description?: ReactNode
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Flex justify="space-between" align="flex-start" gap={16} wrap style={{ marginBottom: 16 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {title}
          </Typography.Title>
          {description ? (
            <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
              {description}
            </Typography.Text>
          ) : null}
        </div>
        {extra}
      </Flex>
      <Flex vertical gap={16}>
        {children}
      </Flex>
    </div>
  )
}
