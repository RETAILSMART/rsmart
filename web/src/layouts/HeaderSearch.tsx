import { SearchOutlined } from '@ant-design/icons'
import { AutoComplete, Flex, type RefSelectProps, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useSanPhamList } from '../api/hooks.ts'
import { BRAND } from '../app/brand.ts'
import { useHotkey } from '../app/useHotkey.ts'
import { formatVnd } from '../domain/money.ts'
import { formatQuantity } from '../domain/uom.ts'

const MAX_OPTIONS = 8

/**
 * Ô tìm nhanh toàn cục (phím tắt "/"): gõ tên (không dấu), mã hàng hoặc quét mã vạch.
 * Chọn một gợi ý → trang chi tiết; Enter → danh sách hàng hóa lọc theo từ khóa.
 * Hóa đơn / khách hàng sẽ được thêm khi các màn hình đó có (Phase 2).
 */
export function HeaderSearch() {
  const navigate = useNavigate()
  const inputRef = useRef<RefSelectProps>(null)
  const pickedRef = useRef(false)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  useHotkey('/', () => inputRef.current?.focus())
  const result = useSanPhamList({ q, pageSize: MAX_OPTIONS, currentItem: 0 }, { enabled: q.length > 0 })
  const items = q && result.data ? result.data.data : []
  const total = q && result.data ? result.data.meta.total : 0

  const go = (path: string) => {
    setText('')
    setQ('')
    inputRef.current?.blur()
    navigate(path)
  }

  return (
    <AutoComplete
      value={text}
      onChange={setText}
      onSelect={(value: string) => {
        pickedRef.current = true
        go(value)
      }}
      onInputKeyDown={(e) => {
        if (e.key !== 'Enter') return
        // Enter khi chưa chọn gợi ý nào (bằng phím mũi tên) → mở danh sách hàng hóa đã lọc theo từ khóa
        const value = text.trim()
        setTimeout(() => {
          if (!pickedRef.current && value) go(`/hang-hoa?q=${encodeURIComponent(value)}`)
          pickedRef.current = false
        }, 0)
      }}
      ref={inputRef}
      defaultActiveFirstOption={false}
      allowClear
      prefix={<SearchOutlined aria-hidden="true" />}
      placeholder="Tìm hàng hóa: tên, mã, mã vạch  ( / )"
      aria-label="Tìm nhanh hàng hóa"
      popupMatchSelectWidth={440}
      style={{ width: 360 }}
      notFoundContent={q && result.isFetched && !result.isFetching ? 'Không tìm thấy hàng hóa' : undefined}
      options={[
        ...items.map((sp) => ({
          value: `/hang-hoa/${encodeURIComponent(sp.maSKU)}`,
          label: (
            <Flex justify="space-between" gap={12}>
              <span style={{ minWidth: 0 }}>
                <Typography.Text ellipsis style={{ display: 'block' }}>
                  {sp.tenSanPham}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <span className="rs-mono">{sp.maSKU}</span> · {sp.tenDanhMuc}
                </Typography.Text>
              </span>
              <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                <span className="rs-num">{formatVnd(sp.giaBan)}</span>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                  Tồn {formatQuantity(sp.soLuongTon)}
                </Typography.Text>
              </span>
            </Flex>
          ),
        })),
        ...(total > items.length
          ? [
              {
                value: `/hang-hoa?q=${encodeURIComponent(q)}`,
                label: (
                  <Typography.Text style={{ color: BRAND.green, fontWeight: 500 }}>
                    Xem tất cả {total} kết quả cho “{q}”
                  </Typography.Text>
                ),
              },
            ]
          : []),
      ]}
    />
  )
}
