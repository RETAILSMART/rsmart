import { InputNumber, type InputNumberProps } from 'antd'

/**
 * Ô nhập số lượng: giá trị là CHUỖI thập phân chính xác ("1.25") — không đi qua số thực (INV-05).
 * Dấu thập phân hiển thị là dấu phẩy theo thói quen Việt Nam. Quy tắc số lẻ theo đơn vị kiểm ở tầng validate.
 */
export function QtyInput(props: Omit<InputNumberProps<string>, 'stringMode'>) {
  return <InputNumber<string> stringMode min="0" decimalSeparator="," style={{ width: '100%' }} {...props} />
}
