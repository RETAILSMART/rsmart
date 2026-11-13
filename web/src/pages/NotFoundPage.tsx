import { Button, Card, Result } from 'antd'
import { useNavigate } from 'react-router'

export function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <Card>
      <Result
        status="404"
        title="Không tìm thấy trang"
        subTitle="Đường dẫn này không tồn tại trong RSMart."
        extra={
          <Button type="primary" onClick={() => navigate('/tong-quan')}>
            Về Tổng quan
          </Button>
        }
      />
    </Card>
  )
}
