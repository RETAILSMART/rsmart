import { ShopOutlined } from '@ant-design/icons'
import { Skeleton, Space, Typography } from 'antd'
import { useCuaHangHienTai } from '../api/hooks.ts'
import { BrandTag } from '../components/BrandTag.tsx'

/** Cửa hàng đang làm việc (đọc từ API, không gõ cứng). */
export function StoreChip() {
  const { data, isPending, isError } = useCuaHangHienTai()
  if (isPending) return <Skeleton.Input active size="small" style={{ width: 280 }} />
  if (isError || !data)
    return <Typography.Text type="danger">Không tải được thông tin cửa hàng</Typography.Text>
  const address = [data.diaChi, data.tinhThanh].filter(Boolean).join(', ')
  return (
    <Space size={8} style={{ minWidth: 0 }}>
      <ShopOutlined aria-hidden="true" />
      <Typography.Text strong style={{ whiteSpace: 'nowrap' }}>
        {data.tenCuaHang}
      </Typography.Text>
      {address ? (
        <Typography.Text type="secondary" ellipsis style={{ maxWidth: 260 }}>
          {address}
        </Typography.Text>
      ) : null}
      {data.hoatDong24h ? <BrandTag tone="green">Mở cửa 24/7</BrandTag> : null}
    </Space>
  )
}
