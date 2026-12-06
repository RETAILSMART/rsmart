import { ArrowLeftOutlined } from '@ant-design/icons'
import { Button, Layout, Segmented } from 'antd'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { BRAND } from '../app/brand.ts'
import { Logo } from '../components/Logo.tsx'
import { StoreChip } from './StoreChip.tsx'
import { TroLy } from '../tro-ly/TroLy.tsx'
import { UserMenu } from './UserMenu.tsx'

/** Bố cục màn hình bán hàng (POS): toàn màn hình, tối giản cho thu ngân. */
export function PosLayout() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          height: 52,
          padding: '0 16px',
          background: BRAND.surface,
          borderBottom: `3px solid ${BRAND.orange}`,
        }}
      >
        <Logo />
        <nav aria-label="Menu bán hàng">
          <Segmented
            value={pathname.startsWith('/ban-hang/ket-ca') ? '/ban-hang/ket-ca' : '/ban-hang'}
            onChange={(v) => navigate(String(v))}
            options={[
              { value: '/ban-hang', label: 'Bán hàng' },
              { value: '/ban-hang/ket-ca', label: 'Kết ca' },
            ]}
          />
        </nav>
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
          <StoreChip />
        </div>
        <TroLy cheDo="pos" />
        <UserMenu />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')}>
          Về trang quản lý
        </Button>
      </header>
      <Layout.Content style={{ padding: 12 }}>
        <Outlet />
      </Layout.Content>
    </Layout>
  )
}
