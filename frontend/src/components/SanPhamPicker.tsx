import { SearchOutlined } from '@ant-design/icons'
import { AutoComplete, Flex, type RefSelectProps, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useSanPhamList } from '../api/hooks.ts'
import type { SanPhamListItem } from '../api/types.ts'
import { formatQuantity } from '../domain/uom.ts'

/**
 * Ô chọn hàng hóa cho chứng từ (kiểm kho, xuất hủy…): gõ tên không dấu / mã / quét mã vạch.
 * Quét đúng 1 mã vạch rồi Enter → chọn luôn (máy quét kiểu bàn phím).
 */
export function SanPhamPicker({
  onPick,
  placeholder = 'Thêm hàng: gõ tên, mã hàng hoặc quét mã vạch',
  autoFocus,
}: {
  onPick: (sp: SanPhamListItem) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  const ref = useRef<RefSelectProps>(null)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  const result = useSanPhamList({ q, pageSize: 10, currentItem: 0 }, { enabled: q.length > 0 })
  const items = q && result.data ? result.data.data : []
  const pick = (sp: SanPhamListItem) => {
    onPick(sp)
    setText('')
    setQ('')
    ref.current?.focus()
  }
  return (
    <AutoComplete
      ref={ref}
      value={text}
      onChange={setText}
      autoFocus={autoFocus}
      defaultActiveFirstOption
      allowClear
      prefix={<SearchOutlined aria-hidden="true" />}
      placeholder={placeholder}
      aria-label="Chọn hàng hóa"
      style={{ width: '100%' }}
      notFoundContent={q && result.isFetched && !result.isFetching ? 'Không tìm thấy hàng hóa' : undefined}
      onSelect={(maSKU: string) => {
        const sp = items.find((x) => x.maSKU === maSKU)
        if (sp) pick(sp)
      }}
      options={items.map((sp) => ({
        value: sp.maSKU,
        label: (
          <Flex justify="space-between" gap={12}>
            <span style={{ minWidth: 0 }}>
              <Typography.Text ellipsis style={{ display: 'block' }}>
                {sp.tenSanPham}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                <span className="rs-mono">{sp.maSKU}</span> · {sp.donVi.tenDonVi}
              </Typography.Text>
            </span>
            <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
              Tồn {formatQuantity(sp.soLuongTon)}
            </Typography.Text>
          </Flex>
        ),
      }))}
    />
  )
}
