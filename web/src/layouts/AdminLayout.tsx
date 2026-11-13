import { BellOutlined } from '@ant-design/icons'
import { Alert, Button, Layout, Menu, type MenuProps, Tooltip } from 'antd'
import { createElement, useMemo } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { BRAND } from '../app/brand.ts'
import { findNavLeaf, isGroup, visibleNav } from '../app/navigation.ts'
import { useDemoSession } from '../auth/demoSession.ts'
import { usePermissions, useToggleServerError } from '../auth/usePermissions.ts'
import { BanHangButton } from '../components/CtaButton.tsx'
import { Logo } from '../components/Logo.tsx'
import { HeaderSearch } from './HeaderSearch.tsx'
import { StoreChip } from './StoreChip.tsx'
import { UserMenu } from './UserMenu.tsx'

const BAR_BORDER = `1px solid ${BRAND.borderSecondary}`

/** Bố cục trang quản trị: thanh trên (logo, cửa hàng, tài khoản) + thanh menu ngang (kèm nút "Bán hàng"). */
export function AdminLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const { giaLapLoiMayChu } = useDemoSession()
  const toggleError = useToggleServerError()

  const items = useMemo<MenuProps['items']>(
    () =>
      visibleNav(can).map((item) =>
        isGroup(item)
          ? {
              key: item.key,
              label: item.label,
              icon: createElement(item.icon),
              children: item.children.map((c) => ({ key: c.path, label: c.label })),
            }
          : { key: item.path, label: item.label, icon: createElement(item.icon) },
      ),
    [can],
  )
  const selected = findNavLeaf(location.pathname)?.path

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          background: BRAND.surface,
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 24,
            height: 48,
            padding: '0 16px',
            borderBottom: BAR_BORDER,
          }}
        >
          <Link to="/" aria-label="RSMart — Trang chủ" style={{ display: 'inline-flex' }}>
            <Logo />
          </Link>
          <StoreChip />
          <span style={{ flex: 1 }} />
          {can('HANG_HOA_XEM') ? <HeaderSearch /> : null}
          <Tooltip title="Thông báo (Phase 2)">
            <Button type="text" icon={<BellOutlined />} aria-label="Thông báo" disabled />
          </Tooltip>
          <UserMenu />
        </div>
        <nav
          aria-label="Menu chính"
          style={{ display: 'flex', alignItems: 'center', gap: 12, height: 46, padding: '0 16px 0 8px' }}
        >
          <Menu
            mode="horizontal"
            items={items}
            selectedKeys={selected ? [selected] : []}
            onClick={({ key }) => navigate(key)}
            style={{ flex: 1, minWidth: 0, borderBottom: 'none', lineHeight: '44px' }}
          />
          {can('BAN_HANG') ? <BanHangButton /> : null}
        </nav>
        {giaLapLoiMayChu ? (
          <Alert
            banner
            type="warning"
            title="Đang giả lập lỗi máy chủ — mọi API dữ liệu trả lỗi 500 để kiểm tra giao diện."
            action={
              <Button size="small" onClick={() => toggleError(false)}>
                Tắt giả lập
              </Button>
            }
          />
        ) : null}
      </header>
      <Layout.Content style={{ padding: 16 }}>
        <Outlet />
      </Layout.Content>
    </Layout>
  )
}
