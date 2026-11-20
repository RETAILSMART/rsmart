import { ArrowLeftOutlined } from '@ant-design/icons'
import { Breadcrumb, Button, Card, Flex, Typography } from 'antd'
import { Link, useNavigate, useParams } from 'react-router'
import { useSanPham } from '../../api/hooks.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { SanPhamDetail } from './SanPhamDetail.tsx'

/** Trang chi tiết hàng hóa /hang-hoa/:maSKU (link chia sẻ được, đích của ô tìm nhanh trên header). */
export function SanPhamDetailPage() {
  const { maSKU = '' } = useParams()
  const navigate = useNavigate()
  const sp = useSanPham(maSKU).data
  return (
    <div style={{ maxWidth: 1400, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[{ title: <Link to="/hang-hoa">Hàng hóa</Link> }, { title: maSKU }]}
      />
      <Flex align="center" gap={12} wrap style={{ marginBottom: 12 }}>
        <Button icon={<ArrowLeftOutlined />} aria-label="Quay lại" onClick={() => navigate(-1)} />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {sp?.tenSanPham ?? maSKU}
        </Typography.Title>
        {sp ? <span className="rs-mono">{sp.maSKU}</span> : null}
        {sp?.hanCheDoTuoi ? <BrandTag tone="orange">Từ {sp.hanCheDoTuoi} tuổi</BrandTag> : null}
      </Flex>
      <Card>
        <SanPhamDetail maSKU={maSKU} />
      </Card>
    </div>
  )
}
