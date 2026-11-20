import { Select } from 'antd'
import type { UnitOption } from './purchaseLines.ts'

/** Chọn đơn vị giao dịch của dòng chứng từ mua hàng (cơ bản hoặc quy đổi, hiện hệ số). */
export function UnitSelect({
  units,
  value,
  onChange,
  label,
}: {
  units: UnitOption[]
  value: string
  onChange: (maDonVi: string) => void
  label: string
}) {
  if (units.length === 1) return <span>{units[0]?.tenDonVi}</span>
  return (
    <Select
      size="small"
      value={value}
      onChange={onChange}
      style={{ width: '100%' }}
      aria-label={label}
      options={units.map((u) => ({
        value: u.maDonVi,
        label: u.heSoQuyDoi === '1' ? u.tenDonVi : `${u.tenDonVi} (×${u.heSoQuyDoi})`,
      }))}
    />
  )
}
