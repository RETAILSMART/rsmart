import { Button, Card, Result } from 'antd'
import { useNavigate } from 'react-router'

export function ForbiddenPage({ tenVaiTro }: { tenVaiTro?: string }) {
  const navigate = useNavigate()
  return (
    <Card>
      <Result
        status="403"
        title="Không có quyền truy cập"
        subTitle={`${tenVaiTro ? `Vai trò ${tenVaiTro}` : 'Tài khoản này'} không được mở màn hình này. Liên hệ chủ cửa hàng nếu cần quyền.`}
        extra={
          <Button type="primary" onClick={() => navigate('/')}>
            Về trang chủ
          </Button>
        }
      />
    </Card>
  )
}
