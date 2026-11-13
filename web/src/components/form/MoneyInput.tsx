import { InputNumber, type InputNumberProps } from 'antd'
import { groupThousandsVi } from '../../domain/decimal.ts'

/**
 * Ô nhập tiền VND: chỉ số nguyên, hiển thị "22.000", giá trị trả về là number (VND nguyên).
 * `step` mặc định 100 (giá bán là bội 100). Không cho số âm.
 */
export function MoneyInput(props: Omit<InputNumberProps<number>, 'formatter' | 'parser' | 'precision'>) {
  return (
    <InputNumber<number>
      min={0}
      step={100}
      precision={0}
      suffix="₫"
      style={{ width: '100%' }}
      formatter={(v) => {
        const digits = String(v ?? '').replace(/\D/g, '')
        return digits ? groupThousandsVi(digits) : ''
      }}
      parser={(v) => {
        const digits = (v ?? '').replace(/\D/g, '')
        return digits ? Number(digits) : (undefined as unknown as number)
      }}
      {...props}
    />
  )
}
