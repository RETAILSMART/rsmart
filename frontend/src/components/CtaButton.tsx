import { ShoppingCartOutlined } from '@ant-design/icons'
import { Button, type ButtonProps, ConfigProvider } from 'antd'
import { ctaTheme } from '../app/theme.ts'

/** Nút cam nổi bật — hành động chính của màn hình (Lưu, Hoàn thành…). */
export function CtaButton(props: ButtonProps) {
  return (
    <ConfigProvider theme={ctaTheme}>
      <Button type="primary" style={{ fontWeight: 600 }} {...props} />
    </ConfigProvider>
  )
}

/** Nút "Bán hàng" trên header: mở màn hình POS ở tab mới. */
export function BanHangButton() {
  return (
    <CtaButton icon={<ShoppingCartOutlined />} href="/ban-hang" target="_blank" rel="noopener noreferrer">
      Bán hàng
    </CtaButton>
  )
}
