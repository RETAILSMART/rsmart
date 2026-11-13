import { ShoppingCartOutlined } from '@ant-design/icons'
import { Button, type ButtonProps, ConfigProvider } from 'antd'
import { ctaTheme } from '../app/theme.ts'

/** Nút cam nổi bật (mặc định: "Bán hàng" mở màn hình POS ở tab mới). */
export function CtaButton({ children = 'Bán hàng', ...props }: ButtonProps) {
  return (
    <ConfigProvider theme={ctaTheme}>
      <Button
        type="primary"
        icon={<ShoppingCartOutlined />}
        href="/ban-hang"
        target="_blank"
        rel="noopener noreferrer"
        style={{ fontWeight: 600 }}
        {...props}
      >
        {children}
      </Button>
    </ConfigProvider>
  )
}
