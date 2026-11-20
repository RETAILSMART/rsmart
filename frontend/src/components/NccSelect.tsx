import { Select } from 'antd'
import { useNhaCungCapList } from '../api/hooks.ts'
import type { NhaCungCap } from '../api/types.ts'
import { matchesQuery } from '../domain/text.ts'

/** Chọn nhà cung cấp (gõ tên không dấu / mã). NCC ngừng hợp tác bị khóa trừ khi `allowInactive`. */
export function NccSelect({
  value,
  onChange,
  allowInactive = false,
  disabled,
  status,
  style,
}: {
  value?: string | null
  onChange?: (ma: string | undefined, ncc?: NhaCungCap) => void
  allowInactive?: boolean
  disabled?: boolean
  status?: 'error'
  style?: React.CSSProperties
}) {
  const list = useNhaCungCapList({ pageSize: 100, currentItem: 0 })
  const rows = list.data?.data ?? []
  return (
    <Select
      showSearch={{
        filterOption: (input, opt) => matchesQuery(String(opt?.title ?? ''), input),
      }}
      allowClear
      value={value ?? undefined}
      loading={list.isPending}
      disabled={disabled}
      status={status}
      placeholder="Chọn nhà cung cấp"
      aria-label="Nhà cung cấp"
      style={{ width: '100%', ...style }}
      onChange={(v: string | undefined) =>
        onChange?.(
          v,
          rows.find((n) => n.maNhaCungCap === v),
        )
      }
      options={rows.map((n) => ({
        value: n.maNhaCungCap,
        title: `${n.maNhaCungCap} ${n.tenNhaCungCap}`,
        disabled: !allowInactive && !n.dangHopTac,
        label: `${n.tenNhaCungCap}${n.dangHopTac ? '' : ' (ngừng hợp tác)'}`,
      }))}
    />
  )
}
