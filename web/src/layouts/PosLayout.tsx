import { ArrowLeftOutlined } from '@ant-design/icons'
import { Button, Layout, Typography } from 'antd'
import { Outlet, useNavigate } from 'react-router'
import { BRAND } from '../app/brand.ts'
import { Logo } from '../components/Logo.tsx'
import { StoreChip } from './StoreChip.tsx'

/** Bố cục màn hình bán hàng (POS): toàn màn hình, tối giản cho thu ngân. */
export function PosLayout() {
  const navigate = useNavigate()
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 24,
          height: 52,
          padding: '0 16px',
          background: BRAND.surface,
          borderBottom: `3px solid ${BRAND.orange}`,
        }}
      >
        <Logo />
        <Typography.Text strong style={{ fontSize: 16 }}>
          Bán hàng
        </Typography.Text>
        <StoreChip />
        <span style={{ flex: 1 }} />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/tong-quan')}>
          Về trang quản lý
        </Button>
      </header>
      <Layout.Content style={{ padding: 16 }}>
        <Outlet />
      </Layout.Content>
    </Layout>
  )
}
