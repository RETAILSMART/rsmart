import { BarcodeOutlined } from '@ant-design/icons'
import { App, AutoComplete, Flex, type RefSelectProps, Typography } from 'antd'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { fetchSanPhamList, useSanPhamList } from '../../api/hooks.ts'
import type { SanPhamListItem } from '../../api/types.ts'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { formatVnd } from '../../domain/money.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { isNetworkError, searchCatalog } from './offline.ts'

export interface PosSearchHandle {
  focus: () => void
}

/**
 * Ô tìm hàng của POS — luôn sẵn sàng nhận máy quét mã vạch (kiểu bàn phím: gõ mã + Enter).
 * Enter khi chưa chọn gợi ý → tra đúng mã: 1 kết quả thì thêm ngay (mã vạch thùng → đơn vị thùng).
 * Mất mạng (`offline`, hoặc tìm trên máy chủ gặp lỗi mạng) → tìm trên danh mục hàng đã tải về máy, cùng cách khớp.
 */
export const PosSearch = forwardRef<
  PosSearchHandle,
  {
    onAdd: (sp: SanPhamListItem, scannedCode?: string) => void
    offline?: boolean
    catalog?: readonly SanPhamListItem[]
    onNetworkError?: () => void
  }
>(function PosSearch({ onAdd, offline = false, catalog = [], onNetworkError }, ref) {
  const { message } = App.useApp()
  const inputRef = useRef<RefSelectProps>(null)
  const picked = useRef(false)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }))
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 150)
    return () => clearTimeout(t)
  }, [text])
  const result = useSanPhamList(
    { q, pageSize: 10, currentItem: 0, dangKinhDoanh: true },
    { enabled: q.length > 0 && !offline },
  )
  const networkFailed = result.isError && isNetworkError(result.error)
  useEffect(() => {
    if (networkFailed) onNetworkError?.()
  }, [networkFailed, onNetworkError])
  const local = offline || networkFailed
  const items = !q ? [] : local ? searchCatalog(catalog, q) : (result.data?.data ?? [])

  const add = (sp: SanPhamListItem, code?: string) => {
    onAdd(sp, code)
    setText('')
    setQ('')
    inputRef.current?.focus()
  }

  const lookup = async (code: string) => {
    let found: SanPhamListItem[]
    let total: number
    if (local) {
      found = searchCatalog(catalog, code, Number.POSITIVE_INFINITY)
      total = found.length
    } else {
      try {
        const r = await fetchSanPhamList({ q: code, pageSize: 2, currentItem: 0, dangKinhDoanh: true })
        found = r.data
        total = r.meta.total
      } catch (e) {
        if (!isNetworkError(e)) throw e
        onNetworkError?.()
        found = searchCatalog(catalog, code, Number.POSITIVE_INFINITY)
        total = found.length
      }
    }
    if (found.length === 1 && found[0]) add(found[0], code)
    else if (!found.length) message.warning(`Không tìm thấy hàng "${code}"`)
    else message.info(`Có ${total} hàng khớp "${code}" — chọn trong danh sách`)
  }

  return (
    <AutoComplete
      ref={inputRef}
      value={text}
      onChange={setText}
      autoFocus
      defaultActiveFirstOption={false}
      allowClear
      prefix={<BarcodeOutlined aria-hidden="true" />}
      placeholder="Tìm hàng (F2): gõ tên không dấu, chữ cái đầu (VD sttt), mã hàng"
      aria-label="Tìm hàng hoặc quét mã vạch"
      size="large"
      style={{ width: '100%' }}
      popupMatchSelectWidth
      notFoundContent={
        q && (local || (result.isFetched && !result.isFetching))
          ? local && !catalog.length
            ? 'Chưa tải được danh mục hàng về máy'
            : 'Không tìm thấy hàng'
          : undefined
      }
      onSelect={(maSKU: string) => {
        picked.current = true
        const sp = items.find((x) => x.maSKU === maSKU)
        if (sp) add(sp)
      }}
      onInputKeyDown={(e) => {
        if (e.key !== 'Enter') return
        const code = text.trim()
        setTimeout(() => {
          if (!picked.current && code) void lookup(code)
          picked.current = false
        }, 0)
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
            <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <span className="rs-num">{formatVnd(sp.giaBan)}</span>
              <Typography.Text
                type={isPositiveDecimal(sp.soLuongCoTheBan) ? 'secondary' : 'danger'}
                style={{ display: 'block', fontSize: 12 }}
              >
                {isPositiveDecimal(sp.soLuongCoTheBan)
                  ? `Có thể bán ${formatQuantity(sp.soLuongCoTheBan)}`
                  : 'Hết hàng'}
              </Typography.Text>
            </span>
          </Flex>
        ),
      }))}
    />
  )
})
