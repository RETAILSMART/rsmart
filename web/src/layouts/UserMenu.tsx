import { CheckOutlined, DownOutlined, UserOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { App, Avatar, Button, Dropdown, type MenuProps, Space, Switch } from 'antd'
import { useVaiTroList } from '../api/hooks.ts'
import { BRAND } from '../app/brand.ts'
import { useDemoSession } from '../auth/demoSession.ts'
import { usePermissions, useSwitchDemoRole, useToggleServerError } from '../auth/usePermissions.ts'
import { ENV } from '../config/env.ts'

/**
 * Tài khoản đang đăng nhập. Chưa có đăng nhập thật (Phase 5): khi chạy API giả lập, menu có
 * "Công cụ demo" để đổi vai trò và giả lập lỗi máy chủ.
 */
export function UserMenu() {
  const perm = usePermissions()
  const session = useDemoSession()
  const vaiTroList = useVaiTroList(ENV.useMock)
  const switchRole = useSwitchDemoRole()
  const toggleError = useToggleServerError()
  const queryClient = useQueryClient()
  const { modal, message } = App.useApp()

  const resetData = () =>
    modal.confirm({
      title: 'Khôi phục dữ liệu demo gốc?',
      content:
        'Mọi thay đổi đã làm trong demo (hàng hóa thêm/sửa, giá, kiểm kho, xuất hủy) sẽ bị xóa, dữ liệu quay về bản gốc từ database/seed.',
      okText: 'Khôi phục',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: async () => {
        const { resetDemoData } = await import('../mocks/db.ts')
        resetDemoData()
        await queryClient.resetQueries()
        message.success('Đã khôi phục dữ liệu demo gốc')
      },
    })

  const demoItems: MenuProps['items'] = ENV.useMock
    ? [
        {
          type: 'group',
          label: 'Công cụ demo — đổi vai trò',
          children: (vaiTroList.data ?? []).map((v) => ({
            key: `vai-tro:${v.maVaiTro}`,
            label: v.tenVaiTro,
            icon: v.maVaiTro === session.maVaiTro ? <CheckOutlined /> : <span style={{ width: 14 }} />,
          })),
        },
        {
          key: 'gia-lap-loi',
          label: (
            <Space size={8}>
              <Switch size="small" checked={session.giaLapLoiMayChu} aria-label="Giả lập lỗi máy chủ" />
              Giả lập lỗi máy chủ
            </Space>
          ),
        },
        { key: 'khoi-phuc', label: 'Khôi phục dữ liệu demo gốc…' },
        { type: 'divider' },
      ]
    : []

  const name =
    perm.status === 'ready'
      ? `${perm.taiKhoan.nguoiDung.hoTen} · ${perm.taiKhoan.vaiTro.tenVaiTro}`
      : 'Đang tải…'

  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: [
          ...demoItems,
          { key: 'ho-so', label: 'Hồ sơ cá nhân (Phase 5)', disabled: true },
          { key: 'doi-mat-khau', label: 'Đổi mật khẩu (Phase 5)', disabled: true },
          { type: 'divider' },
          { key: 'dang-xuat', label: 'Đăng xuất (Phase 5)', disabled: true },
        ],
        onClick: ({ key }) => {
          if (key.startsWith('vai-tro:')) switchRole(key.slice('vai-tro:'.length))
          if (key === 'gia-lap-loi') toggleError(!session.giaLapLoiMayChu)
          if (key === 'khoi-phuc') resetData()
        },
      }}
    >
      <Button type="text" aria-label="Tài khoản">
        <Space size={8}>
          <Avatar size={24} icon={<UserOutlined />} style={{ backgroundColor: BRAND.green }} />
          <span>{name}</span>
          {ENV.useMock ? <span style={{ color: BRAND.textSecondary, fontSize: 12 }}>(demo)</span> : null}
          <DownOutlined style={{ fontSize: 10 }} />
        </Space>
      </Button>
    </Dropdown>
  )
}
