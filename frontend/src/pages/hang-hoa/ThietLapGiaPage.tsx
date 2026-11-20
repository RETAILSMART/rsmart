import { CalculatorOutlined, SaveOutlined, UndoOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  Flex,
  Input,
  InputNumber,
  Modal,
  Radio,
  Segmented,
  Space,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import { useMemo, useState } from 'react'
import { ApiError } from '../../api/client.ts'
import { useCapNhatGia, useCauHinh, useSanPhamList } from '../../api/hooks.ts'
import type { SanPhamListItem } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { MoneyText } from '../../components/format.tsx'
import { ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { QueryError } from '../../components/QueryError.tsx'
import { formatVnd, isVnd } from '../../domain/money.ts'
import { adjustPrice, grossMarginBps, meetsMarginFloor, minListPrice } from '../../domain/pricing.ts'
import { priceNotAboveRetail } from '../../domain/sanPhamRules.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { CategoryFilter } from './HangHoaFilters.tsx'

/** Một dòng giá = 1 SKU × 1 đơn vị (đơn vị cơ bản + từng đơn vị quy đổi). */
interface PriceRow {
  key: string
  maSKU: string
  tenSanPham: string
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: string
  laDonViCoBan: boolean
  giaHienTai: number
  /** Giá vốn kiểm sàn biên của 1 đơn vị cơ bản (undefined = vai trò không xem được giá vốn). */
  giaVon?: number
  /** Giá lẻ hiện tại của SKU (để kiểm giá đơn vị quy đổi ≤ giá lẻ × hệ số). */
  giaLeHienTai: number
  maDonViCoBan: string
}

const rowKey = (maSKU: string, maDonVi: string) => `${maSKU}|${maDonVi}`

function rowsOf(sp: SanPhamListItem): PriceRow[] {
  const base: PriceRow = {
    key: rowKey(sp.maSKU, sp.maDonVi),
    maSKU: sp.maSKU,
    tenSanPham: sp.tenSanPham,
    maDonVi: sp.maDonVi,
    tenDonVi: sp.donVi.tenDonVi,
    heSoQuyDoi: '1',
    laDonViCoBan: true,
    giaHienTai: sp.giaBan,
    giaVon: sp.giaVonKiemSanBien,
    giaLeHienTai: sp.giaBan,
    maDonViCoBan: sp.maDonVi,
  }
  return [
    base,
    ...sp.donViQuyDoi.map((d) => ({
      ...base,
      key: rowKey(sp.maSKU, d.maDonVi),
      maDonVi: d.maDonVi,
      tenDonVi: d.tenDonVi,
      heSoQuyDoi: d.heSoQuyDoi,
      laDonViCoBan: false,
      giaHienTai: d.giaBan,
    })),
  ]
}

type Edits = Map<string, { gia: number | undefined; row: PriceRow }>

/** Lỗi của một giá mới (cùng luật với API: bội làm tròn, sàn biên, giá đơn vị ≤ giá lẻ × hệ số). */
function priceError(
  row: PriceRow,
  gia: number | undefined,
  edits: Edits,
  floor: number,
  unit: number,
): string | null {
  if (gia === undefined || !isVnd(gia) || gia < 100) return 'Nhập giá ≥ 100 ₫'
  if (gia % 100 !== 0) return 'Phải là bội số của 100 ₫'
  const giaLe = row.laDonViCoBan
    ? gia
    : (edits.get(rowKey(row.maSKU, row.maDonViCoBan))?.gia ?? row.giaLeHienTai)
  if (!row.laDonViCoBan && !priceNotAboveRetail(gia, giaLe, row.heSoQuyDoi)) return 'Cao hơn giá lẻ × hệ số'
  if (row.giaVon !== undefined && !meetsMarginFloor(gia, row.giaVon, floor, row.heSoQuyDoi)) {
    return `Dưới sàn biên ${floor}% (tối thiểu ${formatVnd(minListPrice(row.giaVon, floor, unit, row.heSoQuyDoi))})`
  }
  return null
}

/** Màn hình Thiết lập giá (bảng giá chung): sửa từng giá hoặc hàng loạt, xem trước biên lãi, lưu một lần. */
export function ThietLapGiaPage() {
  const { message } = App.useApp()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const pageSize = 50
  const q = params.get('q')?.trim() || undefined
  const maDanhMuc = params.get('maDanhMuc') || undefined
  const list = useSanPhamList({ pageSize, currentItem: (page - 1) * pageSize, q, maDanhMuc })
  const cauHinh = useCauHinh()
  const { can } = usePermissions()
  const save = useCapNhatGia()
  const floor = cauHinh.data?.quyTacGiamGia.bienLaiGopToiThieuPhanTram ?? 5
  const unit = cauHinh.data?.quyTacGiamGia.donViLamTronGia ?? 100
  const [edits, setEdits] = useState<Edits>(new Map())
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [view, setView] = useState<'tat-ca' | 'da-sua'>('tat-ca')
  const [selected, setSelected] = useState<string[]>([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulk, setBulk] = useState<{ kieu: 'PHAN_TRAM' | 'SO_TIEN'; giaTri: number | null }>({
    kieu: 'PHAN_TRAM',
    giaTri: null,
  })
  useUnsavedGuard(edits.size > 0)

  const pageRows = useMemo(() => (list.data?.data ?? []).flatMap(rowsOf), [list.data])
  const rows = view === 'da-sua' ? [...edits.values()].map((e) => e.row) : pageRows
  const changed = [...edits.entries()].filter(([, e]) => e.gia !== e.row.giaHienTai)
  const errors = new Map(
    changed.flatMap(([k, e]) => {
      const err = priceError(e.row, e.gia, edits, floor, unit) ?? serverErrors[k] ?? null
      return err ? [[k, err] as const] : []
    }),
  )
  const showCost = can('GIA_VON_XEM')

  const setPrice = (row: PriceRow, gia: number | undefined) => {
    setServerErrors({})
    setEdits((prev) => {
      const next = new Map(prev)
      if (gia === row.giaHienTai) next.delete(row.key)
      else next.set(row.key, { gia, row })
      return next
    })
  }

  const applyBulk = () => {
    if (bulk.giaTri === null) return
    const targets = [...pageRows, ...[...edits.values()].map((e) => e.row)].filter((r) =>
      selected.includes(r.key),
    )
    const unique = new Map(targets.map((r) => [r.key, r]))
    setEdits((prev) => {
      const next = new Map(prev)
      for (const r of unique.values()) {
        const gia =
          bulk.kieu === 'PHAN_TRAM'
            ? adjustPrice(
                r.giaHienTai,
                { kieu: 'PHAN_TRAM', bps: Math.round((bulk.giaTri ?? 0) * 100) },
                unit,
              )
            : adjustPrice(r.giaHienTai, { kieu: 'SO_TIEN', vnd: bulk.giaTri ?? 0 }, unit)
        if (gia === r.giaHienTai) next.delete(r.key)
        else next.set(r.key, { gia, row: r })
      }
      return next
    })
    setBulkOpen(false)
    setSelected([])
    message.info(`Đã điều chỉnh ${unique.size} giá — kiểm tra rồi bấm "Lưu"`)
  }

  const submit = async () => {
    if (errors.size) {
      message.error(`Còn ${errors.size} giá chưa hợp lệ`)
      setView('da-sua')
      return
    }
    try {
      const res = await save.mutateAsync({
        thayDoi: changed.map(([, e]) => ({
          maSKU: e.row.maSKU,
          maDonVi: e.row.maDonVi,
          giaBan: e.gia as number,
        })),
        ghiChu: null,
      })
      message.success(`Đã lưu ${res.soThayDoi} giá mới — lịch sử giá đã được ghi`)
      setEdits(new Map())
      setServerErrors({})
      setView('tat-ca')
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) {
        setServerErrors(e.fieldErrors)
        setView('da-sua')
      }
      message.error(e instanceof Error ? e.message : String(e))
    }
  }

  const columns: TableColumnsType<PriceRow> = [
    {
      title: 'Mã hàng',
      dataIndex: 'maSKU',
      width: 105,
      render: (v: string, r) => (r.laDonViCoBan ? <span className="rs-mono">{v}</span> : null),
    },
    {
      title: 'Tên hàng',
      dataIndex: 'tenSanPham',
      render: (v: string, r) =>
        r.laDonViCoBan ? (
          v
        ) : (
          <Typography.Text type="secondary">
            ↳ {r.tenDonVi.toLowerCase()} ({formatQuantity(r.heSoQuyDoi)} đơn vị)
          </Typography.Text>
        ),
    },
    { title: 'Đơn vị', dataIndex: 'tenDonVi', width: 90 },
    ...(showCost
      ? [
          {
            title: 'Giá vốn',
            key: 'giaVon',
            align: 'right' as const,
            width: 120,
            render: (_: unknown, r: PriceRow) =>
              r.giaVon === undefined ? (
                '—'
              ) : (
                <MoneyText value={Math.round(r.giaVon * Number(r.heSoQuyDoi))} />
              ),
          },
        ]
      : []),
    {
      title: 'Giá hiện tại',
      dataIndex: 'giaHienTai',
      align: 'right',
      width: 120,
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Giá mới',
      key: 'giaMoi',
      width: 170,
      render: (_: unknown, r) => {
        const edit = edits.get(r.key)
        return (
          <MoneyInput
            size="small"
            value={edit ? edit.gia : r.giaHienTai}
            onChange={(v) => setPrice(r, v ?? undefined)}
            aria-label={`Giá mới ${r.maSKU} ${r.tenDonVi}`}
            status={errors.has(r.key) ? 'error' : undefined}
            style={{ width: '100%', background: edit ? BRAND.orangeBg : undefined }}
          />
        )
      },
    },
    {
      title: showCost ? 'Biên mới' : 'Thay đổi',
      key: 'bien',
      width: 260,
      render: (_: unknown, r) => {
        const edit = edits.get(r.key)
        const err = errors.get(r.key)
        if (err)
          return (
            <Typography.Text type="danger" style={{ fontSize: 12 }}>
              {err}
            </Typography.Text>
          )
        const gia = edit?.gia ?? r.giaHienTai
        const diff = gia - r.giaHienTai
        const pct =
          r.giaVon === undefined ? null : grossMarginBps(gia, Math.round(r.giaVon * Number(r.heSoQuyDoi)))
        return (
          <Space size={8}>
            {pct !== null ? (
              <span className="rs-num">
                {(pct / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
              </span>
            ) : null}
            {diff ? (
              <BrandTag tone={diff > 0 ? 'green' : 'orange'}>
                {diff > 0 ? '+' : ''}
                {formatVnd(diff)}
              </BrandTag>
            ) : null}
          </Space>
        )
      },
    },
  ]

  return (
    <ListPageLayout
      title="Thiết lập giá"
      storageKey="thiet-lap-gia"
      filters={<CategoryFilter value={maDanhMuc} onChange={(ma) => patch({ maDanhMuc: ma })} />}
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã, tên, mã vạch"
            aria-label="Tìm hàng hóa"
            style={{ width: 280 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button icon={<CalculatorOutlined />} disabled={!selected.length} onClick={() => setBulkOpen(true)}>
            Điều chỉnh hàng loạt{selected.length ? ` (${selected.length})` : ''}
          </Button>
          <Button
            icon={<UndoOutlined />}
            disabled={!edits.size}
            onClick={() => (setEdits(new Map()), setServerErrors({}))}
          >
            Hoàn tác
          </Button>
          <CtaButton
            icon={<SaveOutlined />}
            disabled={!changed.length}
            loading={save.isPending}
            onClick={() => void submit()}
          >
            Lưu {changed.length ? `${changed.length} giá` : ''}
          </CtaButton>
        </>
      }
      summary={
        <Flex justify="space-between" align="center" wrap gap={12}>
          <Segmented
            value={view}
            onChange={(v) => setView(v as typeof view)}
            options={[
              { value: 'tat-ca', label: `Tất cả${list.data ? ` (${list.data.meta.total} hàng)` : ''}` },
              { value: 'da-sua', label: `Đã sửa (${changed.length})` },
            ]}
          />
          <SummaryBar
            items={[
              { label: 'Sàn biên lãi gộp', value: `${floor}%` },
              { label: 'Làm tròn giá', value: `bội ${formatVnd(unit)}` },
              { label: 'Giá chưa hợp lệ', value: errors.size, hidden: !errors.size },
            ]}
          />
        </Flex>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<PriceRow>
          rowKey="key"
          size="small"
          columns={columns}
          dataSource={rows}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 1000 }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
            preserveSelectedRowKeys: true,
          }}
          pagination={
            view === 'da-sua'
              ? false
              : {
                  current: page,
                  pageSize,
                  total: list.data?.meta.total ?? 0,
                  showSizeChanger: false,
                  showTotal: (t) => `${t} hàng hóa`,
                  onChange: (p) => patch({ page: p > 1 ? p : undefined }),
                }
          }
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState title={view === 'da-sua' ? 'Chưa sửa giá nào' : 'Không có hàng hóa'} />
            ),
          }}
        />
      )}

      <Modal
        open={bulkOpen}
        title={`Điều chỉnh ${selected.length} giá đã chọn`}
        okText="Áp dụng"
        cancelText="Hủy"
        onOk={applyBulk}
        okButtonProps={{ disabled: bulk.giaTri === null }}
        onCancel={() => setBulkOpen(false)}
      >
        <Flex vertical gap={12}>
          <Radio.Group
            value={bulk.kieu}
            onChange={(e) => setBulk({ ...bulk, kieu: e.target.value as typeof bulk.kieu })}
            options={[
              { value: 'PHAN_TRAM', label: 'Theo %' },
              { value: 'SO_TIEN', label: 'Theo số tiền' },
            ]}
          />
          <InputNumber<number>
            value={bulk.giaTri}
            onChange={(v) => setBulk({ ...bulk, giaTri: v })}
            precision={bulk.kieu === 'PHAN_TRAM' ? 2 : 0}
            step={bulk.kieu === 'PHAN_TRAM' ? 1 : 500}
            min={bulk.kieu === 'PHAN_TRAM' ? -99 : undefined}
            suffix={bulk.kieu === 'PHAN_TRAM' ? '%' : '₫'}
            style={{ width: 220 }}
            placeholder="VD: 5 hoặc -10"
            aria-label="Mức điều chỉnh"
          />
          <Typography.Text type="secondary">
            Tính từ <strong>giá hiện tại</strong>, làm tròn 0,5 lên về bội {formatVnd(unit)}. Giá phá sàn biên
            sẽ được báo đỏ để sửa trước khi lưu.
          </Typography.Text>
        </Flex>
      </Modal>
    </ListPageLayout>
  )
}
