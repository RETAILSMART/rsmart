import { ToolOutlined } from '@ant-design/icons'
import { Button, Card, Result } from 'antd'
import { useNavigate } from 'react-router'
import { BRAND } from '../app/brand.ts'

/** Trang giữ chỗ cho màn hình chưa xây — ghi rõ phase theo plan.md. */
export function ComingSoon({ label, phase }: { label: string; phase: string }) {
  const navigate = useNavigate()
  return (
    <Card>
      <Result
        icon={<ToolOutlined style={{ color: BRAND.green }} />}
        title={label}
        subTitle={`Màn hình này sẽ được xây ở ${phase} (xem plan.md).`}
        extra={
          <Button type="primary" onClick={() => navigate('/thiet-lap/giao-dien')}>
            Xem trang Giao diện & màu sắc
          </Button>
        }
      />
    </Card>
  )
}
