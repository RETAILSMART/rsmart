import { DownOutlined, UserOutlined } from '@ant-design/icons'
import { Avatar, Button, Dropdown, Space } from 'antd'
import { BRAND } from '../app/brand.ts'

/** Tài khoản đang đăng nhập — chưa có đăng nhập thật (Phase 5), hiển thị vai trò demo. */
export function UserMenu() {
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: [
          { key: 'ho-so', label: 'Hồ sơ cá nhân (Phase 5)', disabled: true },
          { key: 'doi-mat-khau', label: 'Đổi mật khẩu (Phase 5)', disabled: true },
          { type: 'divider' },
          { key: 'dang-xuat', label: 'Đăng xuất (Phase 5)', disabled: true },
        ],
      }}
    >
      <Button type="text" aria-label="Tài khoản">
        <Space size={8}>
          <Avatar size={24} icon={<UserOutlined />} style={{ backgroundColor: BRAND.green }} />
          <span>Chủ cửa hàng (demo)</span>
          <DownOutlined style={{ fontSize: 10 }} />
        </Space>
      </Button>
    </Dropdown>
  )
}
