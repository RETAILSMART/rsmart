import { ToolOutlined } from '@ant-design/icons'
import { Button, Card, Result } from 'antd'
import { useNavigate } from 'react-router'
import { BRAND } from '../app/brand.ts'

/** Trang giữ chỗ cho màn hình chưa xây — ghi rõ phase theo plan.md. */
export function ComingSoon({ label }: { label: string; phase?: string }) {
  const navigate = useNavigate()
  return (
    <Card>
      <Result
        icon={<ToolOutlined style={{ color: BRAND.green }} />}
        title={label}
        subTitle="Chức năng này đang được hoàn thiện."
        extra={
          <Button type="primary" onClick={() => navigate('/')}>
            Về Tổng quan
          </Button>
        }
      />
    </Card>
  )
}
