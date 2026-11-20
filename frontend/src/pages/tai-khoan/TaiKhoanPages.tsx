import { LockOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Flex, Form, Input, Result, Spin, Typography } from 'antd'
import type { ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useDangNhap, useDangXuat, useDoiMatKhau, useTaiKhoan } from '../../api/hooks.ts'
import type { DangNhapBody } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { loginPath, safeNextPath } from '../../auth/authPaths.ts'
import { Logo } from '../../components/Logo.tsx'
import { ENV } from '../../config/env.ts'
import { MAT_KHAU_TOI_THIEU, passwordError } from '../../domain/password.ts'

/** Khung chung: nền trắng, thẻ giữa màn hình, logo. */
function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: BRAND.bgLayout,
      }}
    >
      <Card style={{ width: '100%', maxWidth: 400 }}>
        <Flex vertical align="center" gap={8} style={{ marginBottom: 20 }}>
          <Logo size={36} />
          <Typography.Title level={1} style={{ fontSize: 20, margin: 0 }}>
            {title}
          </Typography.Title>
        </Flex>
        {children}
      </Card>
    </main>
  )
}

/** Bản demo (API giả lập) không có đăng nhập thật: đổi vai trò trong menu tài khoản. */
function DemoNotice({ what }: { what: string }) {
  return (
    <Result
      status="info"
      title={`${what} chỉ có khi chạy với máy chủ RSMart`}
      subTitle="Bản demo không cần đăng nhập — đổi vai trò trong menu tài khoản (góc trên bên phải)."
      extra={
        <Link to="/">
          <Button type="primary">Vào bản demo</Button>
        </Link>
      }
    />
  )
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ================================================================ Đăng nhập
export function DangNhapPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const login = useDangNhap()
  const [form] = Form.useForm<DangNhapBody>()
  if (ENV.useMock) return <DemoNotice what="Đăng nhập" />

  const submit = async (v: DangNhapBody) => {
    try {
      const tk = await login.mutateAsync({ tenDangNhap: v.tenDangNhap.trim(), matKhau: v.matKhau })
      if (tk.batBuocDoiMatKhau) navigate('/doi-mat-khau', { replace: true })
      else navigate(safeNextPath(params.get('tiepTheo')), { replace: true })
    } catch {
      form.setFieldValue('matKhau', '')
    }
  }
  return (
    <AuthShell title="Đăng nhập">
      <Form<DangNhapBody> form={form} layout="vertical" requiredMark={false} onFinish={submit}>
        <Form.Item
          name="tenDangNhap"
          label="Tên đăng nhập"
          rules={[{ required: true, whitespace: true, message: 'Nhập tên đăng nhập' }]}
        >
          <Input prefix={<UserOutlined />} autoComplete="username" autoFocus autoCapitalize="none" />
        </Form.Item>
        <Form.Item name="matKhau" label="Mật khẩu" rules={[{ required: true, message: 'Nhập mật khẩu' }]}>
          <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
        </Form.Item>
        {login.isError ? (
          <Alert
            type="error"
            showIcon
            role="alert"
            title={errorText(login.error)}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <Button type="primary" htmlType="submit" block loading={login.isPending}>
          Đăng nhập
        </Button>
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0, textAlign: 'center' }}>
        Quên mật khẩu? Nhờ chủ cửa hàng đặt mật khẩu tạm trong Thiết lập › Người dùng.
      </Typography.Paragraph>
    </AuthShell>
  )
}

// ================================================================ Đổi mật khẩu
interface DoiMatKhauForm {
  matKhauCu: string
  matKhauMoi: string
  nhapLai: string
}

export function DoiMatKhauPage() {
  if (ENV.useMock) return <DemoNotice what="Đổi mật khẩu" />
  return <DoiMatKhauReal />
}

function DoiMatKhauReal() {
  const { message } = App.useApp()
  const navigate = useNavigate()
  const q = useTaiKhoan()
  const change = useDoiMatKhau()
  const logout = useDangXuat()
  const [form] = Form.useForm<DoiMatKhauForm>()
  if (q.isPending)
    return (
      <AuthShell title="Đổi mật khẩu">
        <Flex justify="center">
          <Spin />
        </Flex>
      </AuthShell>
    )
  if (q.isError) return <Navigate to={loginPath('/doi-mat-khau')} replace />
  const tk = q.data
  const forced = tk.batBuocDoiMatKhau

  const submit = async (v: DoiMatKhauForm) => {
    try {
      await change.mutateAsync({ matKhauCu: v.matKhauCu, matKhauMoi: v.matKhauMoi })
      message.success('Đã đổi mật khẩu')
      navigate('/', { replace: true })
    } catch (e) {
      if (e instanceof ApiError)
        form.setFields(
          Object.entries(e.fieldErrors).map(([name, err]) => ({ name: name as never, errors: [err] })),
        )
    }
  }
  const signOut = async () => {
    await logout.mutateAsync().catch(() => undefined)
    navigate('/dang-nhap', { replace: true })
  }

  return (
    <AuthShell title="Đổi mật khẩu">
      <Typography.Paragraph style={{ textAlign: 'center' }}>
        {tk.nguoiDung.hoTen} · <span className="rs-mono">{tk.nguoiDung.tenDangNhap}</span>
      </Typography.Paragraph>
      {forced ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="Bạn đang dùng mật khẩu tạm do chủ cửa hàng đặt"
          description="Đặt mật khẩu của riêng bạn để tiếp tục làm việc."
        />
      ) : null}
      <Form<DoiMatKhauForm> form={form} layout="vertical" requiredMark={false} onFinish={submit}>
        {/* Ô tên đăng nhập ẩn giúp trình quản lý mật khẩu của trình duyệt lưu đúng tài khoản */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={tk.nguoiDung.tenDangNhap}
          readOnly
          hidden
        />
        <Form.Item
          name="matKhauCu"
          label={forced ? 'Mật khẩu tạm' : 'Mật khẩu hiện tại'}
          rules={[{ required: true, message: 'Nhập mật khẩu hiện tại' }]}
        >
          <Input.Password autoComplete="current-password" autoFocus />
        </Form.Item>
        <Form.Item
          name="matKhauMoi"
          label="Mật khẩu mới"
          extra={`Ít nhất ${MAT_KHAU_TOI_THIEU} ký tự, không chứa tên đăng nhập.`}
          dependencies={['matKhauCu']}
          rules={[
            { required: true, message: 'Nhập mật khẩu mới' },
            ({ getFieldValue }) => ({
              validator: (_, value: string | undefined) => {
                if (!value) return Promise.resolve()
                const err = passwordError(value, tk.nguoiDung.tenDangNhap)
                if (err) return Promise.reject(new Error(err))
                if (value === getFieldValue('matKhauCu'))
                  return Promise.reject(new Error('Mật khẩu mới phải khác mật khẩu hiện tại'))
                return Promise.resolve()
              },
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="nhapLai"
          label="Nhập lại mật khẩu mới"
          dependencies={['matKhauMoi']}
          rules={[
            { required: true, message: 'Nhập lại mật khẩu mới' },
            ({ getFieldValue }) => ({
              validator: (_, value: string | undefined) =>
                !value || value === getFieldValue('matKhauMoi')
                  ? Promise.resolve()
                  : Promise.reject(new Error('Hai lần nhập không khớp')),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        {change.isError &&
        !(change.error instanceof ApiError && Object.keys(change.error.fieldErrors).length) ? (
          <Alert
            type="error"
            showIcon
            role="alert"
            title={errorText(change.error)}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <Button type="primary" htmlType="submit" block loading={change.isPending}>
          Đổi mật khẩu
        </Button>
        <Flex justify="center" style={{ marginTop: 12 }}>
          {forced ? (
            <Button type="link" onClick={() => void signOut()} loading={logout.isPending}>
              Đăng xuất
            </Button>
          ) : (
            <Button type="link" onClick={() => navigate(-1)}>
              Quay lại
            </Button>
          )}
        </Flex>
      </Form>
    </AuthShell>
  )
}
