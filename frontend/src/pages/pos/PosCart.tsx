import { DeleteOutlined, SwapOutlined } from '@ant-design/icons'
import {
  Button,
  Popover,
  Radio,
  Select,
  Space,
  Spin,
  Table,
  type TableColumnsType,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { useCauHinh, useLoHangList } from '../../api/hooks.ts'
import { BRAND } from '../../app/brand.ts'
import { useToday } from '../../app/useToday.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { compareDecimal, isDecimalString, isPositiveDecimal, mulDecimal } from '../../domain/decimal.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { lineAmount } from '../../domain/money.ts'
import { formatQuantity, isQuantityValidForUnit } from '../../domain/uom.ts'
import type { PosGiftLine, PosLine, TabPricing } from './posStore.ts'
import { GiftOutlined } from '@ant-design/icons'
import { formatVnd } from '../../domain/money.ts'

function LotPicker({ line, onPick }: { line: PosLine; onPick: (maLoHang: string | null) => void }) {
  const lots = useLoHangList({ maSKU: line.maSKU, conTon: true, pageSize: 50, currentItem: 0 })
  const sellable = (lots.data?.data ?? []).filter((l) => l.banDuoc)
  return (
    <div style={{ minWidth: 300 }}>
      {lots.isPending ? (
        <Spin size="small" />
      ) : (
        <Radio.Group
          value={line.maLoThuCong ?? ''}
          onChange={(e) => onPick((e.target.value as string) || null)}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          options={[
            { value: '', label: 'Tự động — hết hạn trước, xuất trước (FEFO)' },
            ...sellable.map((l) => ({
              value: l.maLoHang,
              label: (
                <span>
                  <span className="rs-mono">{l.maLoHang}</span> · HSD <DateText date={l.hanSuDung} /> · còn{' '}
                  {formatQuantity(l.soLuongTon)}
                </span>
              ),
            })),
          ]}
        />
      )}
      <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
        Chỉ hiện lô còn bán được (lô hết hạn bị chặn bán).
      </Typography.Text>
    </div>
  )
}

/** Giỏ hàng của tab hóa đơn đang mở. */
export function PosCart({
  lines,
  pricing,
  selectedKey,
  canDiscount,
  onSelect,
  onQty,
  onUnit,
  onDiscount,
  onLot,
  onRemove,
  locked = false,
}: {
  lines: PosLine[]
  /** KM tự áp dụng trên từng dòng (cùng thứ tự `lines`) + quà tặng — từ priceTab(). */
  pricing?: Pick<TabPricing, 'khuyenMaiDong' | 'quaTang'>
  selectedKey: string | null
  canDiscount: boolean
  onSelect: (key: string) => void
  onQty: (key: string, soLuong: string) => void
  onUnit: (key: string, maDonVi: string) => void
  onDiscount: (key: string, giam: number) => void
  onLot: (key: string, maLoHang: string | null) => void
  onRemove: (key: string) => void
  /** Tab đơn đặt (DMC-26): hàng, số lượng, giá đã chốt — chỉ xem. */
  locked?: boolean
}) {
  const today = useToday()
  const cfg = useCauHinh().data
  const [lotOpen, setLotOpen] = useState<string | null>(null)

  const columns: TableColumnsType<PosLine> = [
    { title: '#', width: 44, render: (_: unknown, __: PosLine, i: number) => lines.length - i },
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => {
        const rules = cfg
          ? expiryRulesForSku(
              {
                soNgayCanhBaoHetHan: cfg.tonKho.soNgayCanhBaoHetHan,
                soNgayNgungBanTruocHSD: cfg.tonKho.soNgayNgungBanTruocHSD,
              },
              l.soNgayCanhBaoHSD,
            )
          : null
        const status = rules && l.hsdGanNhat ? expiryStatus(l.hsdGanNhat, today, rules) : null
        return (
          <div>
            <Space size={6} wrap>
              <Typography.Text strong>{l.tenSanPham}</Typography.Text>
              {l.hanCheDoTuoi ? <BrandTag tone="orange">Từ {l.hanCheDoTuoi} tuổi</BrandTag> : null}
            </Space>
            <div style={{ fontSize: 12 }}>
              <Typography.Text type="secondary" className="rs-mono">
                {l.maSKU}
              </Typography.Text>{' '}
              {l.maLoThuCong ? (
                <BrandTag tone="neutral">Lô {l.maLoThuCong}</BrandTag>
              ) : status === 'SAP_HET_HAN' && l.hsdGanNhat ? (
                <ExpiryTag status={status} hsd={l.hsdGanNhat} today={today} />
              ) : null}
              {(pricing?.khuyenMaiDong[lines.indexOf(l)] ?? []).map((k) => (
                <BrandTag key={k.maKhuyenMai} tone="orange" icon={<GiftOutlined />}>
                  {k.tenKhuyenMai} −{formatVnd(k.soTienGiam, { symbol: false })}
                </BrandTag>
              ))}{' '}
              {l.moTaCombo ? (
                <Typography.Text
                  type="secondary"
                  style={{ fontSize: 12 }}
                  aria-label={`Thành phần ${l.tenSanPham}`}
                >
                  Combo: {l.moTaCombo}
                </Typography.Text>
              ) : (
                <Popover
                  trigger="click"
                  open={lotOpen === l.key}
                  onOpenChange={(o) => setLotOpen(o ? l.key : null)}
                  title="Chọn lô bán"
                  content={
                    <LotPicker
                      line={l}
                      onPick={(ma) => {
                        onLot(l.key, ma)
                        setLotOpen(null)
                      }}
                    />
                  }
                >
                  <Button
                    type="link"
                    size="small"
                    icon={<SwapOutlined />}
                    style={{ padding: 0, height: 'auto' }}
                    disabled={locked}
                  >
                    Đổi lô
                  </Button>
                </Popover>
              )}
            </div>
          </div>
        )
      },
    },
    {
      title: 'Đơn vị',
      width: 110,
      render: (_: unknown, l) =>
        l.donViList.length > 1 ? (
          <Select
            size="small"
            value={l.maDonVi}
            onChange={(v: string) => onUnit(l.key, v)}
            disabled={locked}
            options={l.donViList.map((u) => ({ value: u.maDonVi, label: u.tenDonVi }))}
            style={{ width: '100%' }}
            aria-label={`Đơn vị ${l.tenSanPham}`}
          />
        ) : (
          l.donViList[0]?.tenDonVi
        ),
    },
    {
      title: 'Số lượng',
      width: 130,
      render: (_: unknown, l) => {
        const unit = {
          ...l.donViCoBan,
          choPhepSoLe: l.maDonVi === l.donViCoBan.maDonVi && l.donViCoBan.choPhepSoLe,
        }
        const valid =
          isDecimalString(l.soLuong) &&
          isPositiveDecimal(l.soLuong) &&
          isQuantityValidForUnit(l.soLuong, unit)
        const heSo = l.donViList.find((u) => u.maDonVi === l.maDonVi)?.heSoQuyDoi ?? '1'
        // Đơn đặt: hàng đã giữ riêng cho đơn (tồn có thể bán đã trừ phần này) — không cảnh báo thiếu
        const short = !locked && valid && compareDecimal(mulDecimal(l.soLuong, heSo), l.soLuongCoTheBan) > 0
        return (
          <div>
            <QtyInput
              size="small"
              value={l.soLuong}
              min="0"
              step={unit.choPhepSoLe ? '0.1' : '1'}
              onChange={(v) => onQty(l.key, v ?? '')}
              disabled={locked}
              status={!valid || short ? 'error' : undefined}
              aria-label={`Số lượng ${l.tenSanPham}`}
            />
            {!valid ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {unit.choPhepSoLe ? 'Số lượng > 0' : 'Số nguyên > 0'}
              </Typography.Text>
            ) : short ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                Chỉ còn {formatQuantity(l.soLuongCoTheBan)} {l.donViCoBan.tenDonVi.toLowerCase()}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Đơn giá',
      width: 110,
      align: 'right',
      render: (_: unknown, l) => <MoneyText value={l.donGia} />,
    },
    {
      title: 'Giảm',
      width: 130,
      render: (_: unknown, l) =>
        canDiscount ? (
          <MoneyInput
            size="small"
            step={1000}
            value={l.giamGiaDong}
            onChange={(v) => onDiscount(l.key, v ?? 0)}
            disabled={locked}
            aria-label={`Giảm giá ${l.tenSanPham}`}
          />
        ) : (
          <Tooltip title="Vai trò này không được giảm giá">
            <span>—</span>
          </Tooltip>
        ),
    },
    {
      title: 'Thành tiền',
      width: 120,
      align: 'right',
      render: (_: unknown, l) => {
        if (!isDecimalString(l.soLuong) || !isPositiveDecimal(l.soLuong)) return '—'
        const km = (pricing?.khuyenMaiDong[lines.indexOf(l)] ?? []).reduce((sum, k) => sum + k.soTienGiam, 0)
        const v = lineAmount(l.soLuong, l.donGia) - l.giamGiaDong - km
        return v < 0 ? (
          <Typography.Text type="danger">Giảm quá</Typography.Text>
        ) : (
          <strong>
            <MoneyText value={v} />
          </strong>
        )
      },
    },
    {
      title: '',
      width: 44,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Xóa ${l.tenSanPham}`}
          onClick={() => onRemove(l.key)}
          disabled={locked}
        />
      ),
    },
  ]

  return (
    <>
      <Table<PosLine>
        rowKey="key"
        size="small"
        columns={columns}
        dataSource={lines}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 820, y: 'calc(100vh - 290px)' }}
        onRow={(l) => ({
          onClick: () => onSelect(l.key),
          style: l.key === selectedKey ? { background: BRAND.greenBg } : undefined,
        })}
        locale={{
          emptyText: <EmptyState title="Chưa có hàng — bấm ô hàng ở Chọn nhanh hoặc tìm hàng (F2)" />,
        }}
      />
      {pricing?.quaTang.length ? <GiftRows gifts={pricing.quaTang} /> : null}
    </>
  )
}

/** Quà tặng tự thêm theo KM "mua X tặng Y" — máy chủ xuất kho FEFO khi thanh toán (thiếu hàng thì tặng phần còn). */
function GiftRows({ gifts }: { gifts: PosGiftLine[] }) {
  return (
    <div
      role="list"
      aria-label="Quà tặng"
      style={{
        border: `1px dashed ${BRAND.orangeBorder}`,
        background: BRAND.orangeBg,
        borderRadius: 8,
        padding: '6px 12px',
      }}
    >
      {gifts.map((g) => (
        <div
          key={`${g.maKhuyenMai}-${g.maSKU}`}
          role="listitem"
          style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}
        >
          <span>
            <GiftOutlined style={{ color: BRAND.orange }} /> <strong>Quà tặng:</strong>{' '}
            {formatQuantity(g.soLuong)} {g.tenDonVi.toLowerCase()} {g.tenSanPham}{' '}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              ({g.tenKhuyenMai})
            </Typography.Text>
          </span>
          <span>
            <Typography.Text delete type="secondary">
              <MoneyText value={lineAmount(g.soLuong, g.donGia)} />
            </Typography.Text>{' '}
            <strong>0 ₫</strong>
          </span>
        </div>
      ))}
    </div>
  )
}
