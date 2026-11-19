/**
 * Lưới chọn hàng nhanh trên POS — cửa hàng KHÔNG có máy quét mã vạch (chủ dự án chốt 19/11/2026): bấm ô hàng để thêm vào
 * hóa đơn. Tab "Hay bán" (30 ngày theo sổ kho; chưa đủ số bán → gợi ý theo dự báo AI), "Đã ghim" (ghim trên máy này) và
 * từng nhóm hàng. Dùng danh mục hàng đã tải về máy → vẫn chọn được khi mất mạng.
 */
import { DownOutlined, PushpinFilled, PushpinOutlined, UpOutlined } from '@ant-design/icons'
import { Button, Empty, Flex, Tag, Tooltip, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { usePosHangHayBan } from '../../api/hooks.ts'
import type { SanPhamListItem } from '../../api/types.ts'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { formatVnd } from '../../domain/money.ts'

const PIN_KEY = 'rsmart.pos.ghim'
const TAB_KEY = 'rsmart.pos.chonNhanh'

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = window.localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function writeJson(key: string, v: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // trình duyệt chặn lưu → chỉ mất phần ghi nhớ trên máy
  }
}

const nhomCua = (sp: SanPhamListItem) => sp.tenDanhMucCha ?? sp.tenDanhMuc

export function PosQuickPick({
  catalog,
  onAdd,
  offline,
}: {
  catalog: readonly SanPhamListItem[]
  onAdd: (sp: SanPhamListItem) => void
  offline: boolean
}) {
  const [state, setState] = useState(() =>
    readJson<{ tab: string; mo: boolean }>(TAB_KEY, { tab: 'hay-ban', mo: true }),
  )
  const [pins, setPins] = useState<string[]>(() => readJson<string[]>(PIN_KEY, []))
  const hayBan = usePosHangHayBan(!offline && state.mo)
  const bySku = useMemo(() => new Map(catalog.map((sp) => [sp.maSKU, sp])), [catalog])
  const nhom = useMemo(
    () => [...new Set(catalog.map(nhomCua))].sort((a, b) => a.localeCompare(b, 'vi')),
    [catalog],
  )
  const save = (s: typeof state) => {
    setState(s)
    writeJson(TAB_KEY, s)
  }
  const togglePin = (maSKU: string) => {
    const next = pins.includes(maSKU) ? pins.filter((x) => x !== maSKU) : [...pins, maSKU]
    setPins(next)
    writeJson(PIN_KEY, next)
  }

  const items: SanPhamListItem[] = useMemo(() => {
    if (state.tab === 'hay-ban' || (!nhom.includes(state.tab) && state.tab !== 'ghim'))
      return (hayBan.data?.maSKU ?? []).flatMap((m) => {
        const sp = bySku.get(m)
        return sp ? [sp] : []
      })
    if (state.tab === 'ghim')
      return pins.flatMap((m) => {
        const sp = bySku.get(m)
        return sp ? [sp] : []
      })
    return catalog
      .filter((sp) => nhomCua(sp) === state.tab)
      .sort((a, b) => a.tenSanPham.localeCompare(b.tenSanPham, 'vi'))
  }, [state.tab, hayBan.data, pins, bySku, catalog, nhom])

  const tabs = [
    { value: 'hay-ban', label: 'Hay bán' },
    { value: 'ghim', label: `Đã ghim${pins.length ? ` (${pins.length})` : ''}` },
    ...nhom.map((n) => ({ value: n, label: n })),
  ]
  const current = tabs.some((t) => t.value === state.tab) ? state.tab : 'hay-ban'

  return (
    <div className="rs-quick">
      <Flex align="center" gap={8}>
        <Button
          size="small"
          type="text"
          icon={state.mo ? <UpOutlined /> : <DownOutlined />}
          onClick={() => save({ ...state, mo: !state.mo })}
          aria-expanded={state.mo}
        >
          Chọn nhanh
        </Button>
      </Flex>
      {state.mo ? (
        <Flex className="rs-quick-tabs" gap={4} wrap aria-label="Nhóm chọn nhanh">
          {tabs.map((t) => (
            <Tag.CheckableTag
              key={t.value}
              checked={current === t.value}
              onChange={() => save({ ...state, tab: t.value })}
            >
              {t.label}
            </Tag.CheckableTag>
          ))}
        </Flex>
      ) : null}
      {state.mo ? (
        <>
          {current === 'hay-ban' && hayBan.data?.nguon === 'DU_BAO' ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Chưa đủ số bán — gợi ý theo dự báo AI.
            </Typography.Text>
          ) : null}
          {items.length ? (
            <div className="rs-quick-grid" role="list" aria-label="Chọn nhanh hàng hóa">
              {items.map((sp) => {
                const het = !isPositiveDecimal(sp.soLuongCoTheBan)
                const pinned = pins.includes(sp.maSKU)
                return (
                  <div key={sp.maSKU} role="listitem" className={`rs-quick-tile${het ? ' is-het' : ''}`}>
                    <button
                      type="button"
                      className="rs-quick-add"
                      onClick={() => onAdd(sp)}
                      aria-label={`Thêm ${sp.tenSanPham}`}
                      title={sp.tenSanPham}
                    >
                      <span className="rs-quick-name">{sp.tenSanPham}</span>
                      <span className="rs-quick-price rs-num">
                        {formatVnd(sp.giaBan)}
                        {het ? <span className="rs-quick-out"> · Hết</span> : null}
                      </span>
                    </button>
                    <Tooltip title={pinned ? 'Bỏ ghim' : 'Ghim lên tab "Đã ghim"'}>
                      <button
                        type="button"
                        className="rs-quick-pin"
                        aria-label={`${pinned ? 'Bỏ ghim' : 'Ghim'} ${sp.tenSanPham}`}
                        aria-pressed={pinned}
                        onClick={() => togglePin(sp.maSKU)}
                      >
                        {pinned ? <PushpinFilled /> : <PushpinOutlined />}
                      </button>
                    </Tooltip>
                  </div>
                )
              })}
            </div>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                current === 'ghim'
                  ? 'Chưa ghim hàng nào — bấm biểu tượng ghim ở góc ô hàng'
                  : current === 'hay-ban'
                    ? hayBan.isPending && !offline
                      ? 'Đang tải…'
                      : 'Chưa có hàng hay bán'
                    : 'Nhóm này chưa có hàng'
              }
            />
          )}
        </>
      ) : null}
    </div>
  )
}
