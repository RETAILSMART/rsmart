import { DownloadOutlined, ImportOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  Input,
  Space,
  Table,
  type TableColumnsType,
  type TableProps,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { useCauHinh, useSanPhamList } from '../../api/hooks.ts'
import {
  type LocHanDung,
  type LocTonKho,
  LOC_TON_KHO,
  MAX_PAGE_SIZE,
  SAN_PHAM_ORDER_BY,
  type SanPhamListItem,
  type SanPhamListParams,
  type SanPhamOrderBy,
} from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { useToday } from '../../app/useToday.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyText, QtyText } from '../../components/format.tsx'
import { HsdCell } from '../../components/HsdCell.tsx'
import { ColumnSettings } from '../../components/list/ColumnSettings.tsx'
import { ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { type ColumnOption, useColumnVisibility } from '../../components/list/useColumnVisibility.ts'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { ProvenanceBanner } from '../../components/ProvenanceBanner.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { formatVnd } from '../../domain/money.ts'
import { downloadTextFile } from '../../lib/csv.ts'
import { exportFileName, fetchAllSanPham, sanPhamToCsv } from './exportCsv.ts'
import { HangHoaFilters } from './HangHoaFilters.tsx'
import { InTemModal } from './InTemModal.tsx'
import { SanPhamDetail } from './SanPhamDetail.tsx'
import { SanPhamFormDrawer } from './SanPhamFormDrawer.tsx'

const PAGE_SIZES = [20, 50, 100]
const IMPORT_LATER = 'Import từ Excel/KiotViet có ở Phase 4 (plan.md §6.7)'

/** Đọc bộ lọc từ URL (URL là dữ liệu người dùng gõ được → giá trị lạ bị bỏ qua, không gửi lên API). */
function readParams(params: URLSearchParams): SanPhamListParams & { page: number } {
  const pageSize = PAGE_SIZES.includes(intParam(params, 'pageSize', 20))
    ? intParam(params, 'pageSize', 20)
    : 20
  const page = intParam(params, 'page', 1)
  const kd = params.get('dangKinhDoanh')
  return {
    page,
    pageSize: Math.min(pageSize, MAX_PAGE_SIZE),
    currentItem: (page - 1) * pageSize,
    q: params.get('q')?.trim() || undefined,
    maDanhMuc: params.get('maDanhMuc') || undefined,
    maThuongHieu: params.get('maThuongHieu') || undefined,
    tonKho: enumParam<LocTonKho>(params, 'tonKho', LOC_TON_KHO),
    hanDung: enumParam<LocHanDung>(params, 'hanDung', ['CO_LO_HET_HAN', 'SAP_HET_HAN', 'KHONG_THEO_DOI']),
    dangKinhDoanh: kd === 'true' ? true : kd === 'false' ? false : undefined,
    orderBy: enumParam<SanPhamOrderBy>(params, 'orderBy', SAN_PHAM_ORDER_BY),
    orderDirection: enumParam(params, 'orderDirection', ['asc', 'desc'] as const),
  }
}

export function HangHoaListPage() {
  const { message } = App.useApp()
  const [params, patch] = useSearchParamState()
  const query = readParams(params)
  const { page, ...apiParams } = query
  const list = useSanPhamList(apiParams)
  const cauHinh = useCauHinh()
  const today = useToday()
  const { can } = usePermissions()
  const canSeeCost = can('GIA_VON_XEM')
  const [expanded, setExpanded] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)
  const [creating, setCreating] = useState(false)
  // In tem: giữ hàng đã chọn qua các trang / bộ lọc
  const [chonTem, setChonTem] = useState<Map<string, SanPhamListItem>>(new Map())
  const [inTem, setInTem] = useState(false)

  const columnOptions: ColumnOption[] = [
    { key: 'maSKU', title: 'Mã hàng', required: true },
    { key: 'maVach', title: 'Mã vạch', defaultHidden: true },
    { key: 'tenSanPham', title: 'Tên hàng', required: true },
    { key: 'nhom', title: 'Nhóm hàng', defaultHidden: true },
    { key: 'thuongHieu', title: 'Thương hiệu', defaultHidden: true },
    { key: 'giaBan', title: 'Giá bán' },
    ...(canSeeCost ? [{ key: 'giaVon', title: 'Giá vốn' }] : []),
    { key: 'soLuongTon', title: 'Tồn kho' },
    { key: 'soLuongCoTheBan', title: 'Có thể bán' },
    { key: 'hsdGanNhat', title: 'HSD gần nhất' },
  ]
  const columnState = useColumnVisibility('hang-hoa', columnOptions)
  const rules = cauHinh.data?.tonKho
  const sortOrder = (key: SanPhamOrderBy) =>
    (query.orderBy ?? 'maSKU') === key ? (query.orderDirection === 'desc' ? 'descend' : 'ascend') : null

  const allColumns: TableColumnsType<SanPhamListItem> = [
    {
      key: 'maSKU',
      title: 'Mã hàng',
      dataIndex: 'maSKU',
      width: 105,
      fixed: 'left',
      sorter: true,
      sortOrder: sortOrder('maSKU'),
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      key: 'maVach',
      title: 'Mã vạch',
      dataIndex: 'maVach',
      width: 130,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      key: 'tenSanPham',
      title: 'Tên hàng',
      dataIndex: 'tenSanPham',
      width: 260,
      sorter: true,
      sortOrder: sortOrder('tenSanPham'),
      render: (_: unknown, r) => (
        <Space size={6} wrap>
          <Typography.Text>{r.tenSanPham}</Typography.Text>
          {r.hanCheDoTuoi ? <BrandTag tone="orange">Từ {r.hanCheDoTuoi} tuổi</BrandTag> : null}
          {r.dangKinhDoanh ? null : <BrandTag tone="neutral">Ngừng kinh doanh</BrandTag>}
        </Space>
      ),
    },
    {
      key: 'nhom',
      title: 'Nhóm hàng',
      width: 170,
      ellipsis: { showTitle: false },
      render: (_: unknown, r) => (
        <Tooltip title={r.tenDanhMucCha ? `${r.tenDanhMucCha} › ${r.tenDanhMuc}` : r.tenDanhMuc}>
          <span>{r.tenDanhMuc}</span>
        </Tooltip>
      ),
    },
    {
      key: 'thuongHieu',
      title: 'Thương hiệu',
      width: 160,
      ellipsis: true,
      render: (_: unknown, r) => r.tenThuongHieu ?? '—',
    },
    {
      key: 'giaBan',
      title: 'Giá bán',
      dataIndex: 'giaBan',
      align: 'right',
      width: 110,
      sorter: true,
      sortOrder: sortOrder('giaBan'),
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      key: 'giaVon',
      title: 'Giá vốn',
      dataIndex: 'giaVonBinhQuan',
      align: 'right',
      width: 110,
      render: (v: number | null | undefined) => (v == null ? '—' : <MoneyText value={v} />),
    },
    {
      key: 'soLuongTon',
      title: 'Tồn kho',
      dataIndex: 'soLuongTon',
      align: 'right',
      width: 115,
      sorter: true,
      sortOrder: sortOrder('soLuongTon'),
      render: (v: string, r) => (
        <span>
          <QtyText value={v} />{' '}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {r.donVi.tenDonVi.toLowerCase()}
          </Typography.Text>
        </span>
      ),
    },
    {
      key: 'soLuongCoTheBan',
      title: 'Có thể bán',
      dataIndex: 'soLuongCoTheBan',
      align: 'right',
      width: 120,
      sorter: true,
      sortOrder: sortOrder('soLuongCoTheBan'),
      render: (v: string) =>
        isPositiveDecimal(v) ? <QtyText value={v} /> : <BrandTag tone="neutral">Hết hàng</BrandTag>,
    },
    {
      key: 'hsdGanNhat',
      title: 'HSD gần nhất',
      dataIndex: 'hsdGanNhat',
      width: 200,
      sorter: true,
      sortOrder: sortOrder('hsdGanNhat'),
      render: (_: unknown, r) => (rules ? <HsdCell item={r} today={today} rules={rules} /> : '…'),
    },
  ]
  const columns = allColumns.filter(
    (c) => columnOptions.some((o) => o.key === c.key) && columnState.isVisible(String(c.key)),
  )
  // Bề rộng tối thiểu = tổng các cột đang hiện (+ cột mở rộng 48px): khung rộng hơn thì cột giãn ra,
  // hẹp hơn thì bảng cuộn ngang thay vì bóp cột "Tên hàng"
  const scrollX = columns.reduce((sum, c) => sum + (typeof c.width === 'number' ? c.width : 0), 48)

  const onTableChange: TableProps<SanPhamListItem>['onChange'] = (pagination, _filters, sorter, extra) => {
    if (extra.action === 'sort' && !Array.isArray(sorter)) {
      const key = sorter.columnKey as SanPhamOrderBy | undefined
      patch({
        orderBy:
          sorter.order && key && key !== 'maSKU' ? key : sorter.order === 'descend' ? 'maSKU' : undefined,
        orderDirection: sorter.order === 'descend' ? 'desc' : undefined,
      })
      return
    }
    patch(
      {
        page: pagination.current && pagination.current > 1 ? pagination.current : undefined,
        pageSize: pagination.pageSize && pagination.pageSize !== 20 ? pagination.pageSize : undefined,
      },
      { resetPage: pagination.pageSize !== query.pageSize },
    )
  }

  const exportCsv = async () => {
    setExporting(true)
    try {
      const { pageSize: _ps, currentItem: _ci, ...filters } = apiParams
      void _ps
      void _ci
      const rows = await fetchAllSanPham(filters)
      downloadTextFile(exportFileName(today), sanPhamToCsv(rows, canSeeCost))
      message.success(`Đã xuất ${rows.length} hàng hóa ra file CSV`)
    } catch (e) {
      message.error(`Xuất file thất bại: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  const meta = list.data?.meta
  const tongHop = meta?.tongHop
  const filtered = Boolean(
    query.q ||
    query.maDanhMuc ||
    query.maThuongHieu ||
    query.tonKho ||
    query.hanDung ||
    query.dangKinhDoanh !== undefined,
  )

  return (
    <ListPageLayout
      title="Hàng hóa"
      storageKey="hang-hoa"
      filters={
        <HangHoaFilters
          values={{
            maDanhMuc: query.maDanhMuc,
            maThuongHieu: query.maThuongHieu,
            tonKho: query.tonKho,
            hanDung: query.hanDung,
            dangKinhDoanh: query.dangKinhDoanh,
          }}
          onChange={(changes) => {
            setExpanded([])
            patch(changes)
          }}
        />
      }
      toolbar={
        <>
          <Input.Search
            key={query.q ?? ''}
            allowClear
            defaultValue={query.q}
            placeholder="Tìm theo mã, tên, mã vạch"
            aria-label="Tìm hàng hóa"
            style={{ width: 300 }}
            onSearch={(v) => {
              setExpanded([])
              patch({ q: v.trim() || undefined })
            }}
          />
          {can('HANG_HOA_SUA') ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              Thêm mới
            </Button>
          ) : null}
          <Tooltip title={IMPORT_LATER}>
            <Button icon={<ImportOutlined />} disabled>
              Import
            </Button>
          </Tooltip>
          <Button icon={<PrinterOutlined />} disabled={!chonTem.size} onClick={() => setInTem(true)}>
            In tem{chonTem.size ? ` (${chonTem.size})` : ''}
          </Button>
          <Button
            icon={<DownloadOutlined />}
            onClick={() => void exportCsv()}
            loading={exporting}
            disabled={!meta?.total}
          >
            Xuất file
          </Button>
          <ColumnSettings state={columnState} />
        </>
      }
      banner={
        tongHop ? (
          <ProvenanceBanner
            isSynthetic={tongHop.coDuLieuMoPhong}
            message="Còn dữ liệu mô phỏng — tồn kho, lô hoặc giá vốn chưa phải số kiểm kê thật. Nhập tồn đầu kỳ / kiểm kho để thay."
          />
        ) : null
      }
      summary={
        meta && tongHop ? (
          <SummaryBar
            items={[
              { label: filtered ? 'Kết quả lọc' : 'Tổng số', value: `${meta.total} hàng hóa` },
              { label: 'Tồn theo giá bán', value: formatVnd(tongHop.giaTriTonTheoGiaBan) },
              {
                label: 'Tồn theo giá vốn',
                value:
                  tongHop.giaTriTonTheoGiaVon === undefined ? '' : formatVnd(tongHop.giaTriTonTheoGiaVon),
                hidden: tongHop.giaTriTonTheoGiaVon === undefined,
              },
              { label: 'Hết hàng', value: tongHop.soHetHang },
              { label: 'Có lô hết hạn', value: tongHop.soCoLoHetHan },
            ]}
          />
        ) : null
      }
    >
      {list.isError ? (
        <QueryError
          title="Không tải được danh sách hàng hóa"
          error={list.error}
          onRetry={() => void list.refetch()}
        />
      ) : (
        <Table<SanPhamListItem>
          className="rs-clickable-rows"
          rowKey="maSKU"
          size="middle"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          onChange={onTableChange}
          tableLayout="fixed"
          scroll={{ x: scrollX }}
          sticky={{ offsetHeader: 94 }}
          rowSelection={{
            columnWidth: 40,
            preserveSelectedRowKeys: true,
            selectedRowKeys: [...chonTem.keys()],
            onChange: (_keys, rows) =>
              setChonTem((prev) => {
                // antd trả các dòng đang chọn trên trang này (dòng trang khác là undefined khi giữ khóa)
                const next = new Map<string, SanPhamListItem>()
                for (const k of _keys) {
                  const r = rows.find((x) => x?.maSKU === k) ?? prev.get(String(k))
                  if (r) next.set(r.maSKU, r)
                }
                return next
              }),
          }}
          expandable={{
            expandedRowKeys: expanded,
            expandRowByClick: true,
            onExpand: (open, r) => setExpanded(open ? [r.maSKU] : []),
            expandedRowRender: (r) => <SanPhamDetail maSKU={r.maSKU} embedded />,
          }}
          pagination={{
            current: page,
            pageSize: query.pageSize,
            total: meta?.total ?? 0,
            pageSizeOptions: PAGE_SIZES,
            showSizeChanger: true,
            showTotal: (total, [from, to]) => `${from}–${to} / ${total} hàng hóa`,
          }}
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState
                title={filtered ? 'Không có hàng hóa nào khớp bộ lọc' : 'Chưa có hàng hóa'}
                action={
                  filtered ? (
                    <Button
                      onClick={() =>
                        patch({
                          q: undefined,
                          maDanhMuc: undefined,
                          maThuongHieu: undefined,
                          tonKho: undefined,
                          hanDung: undefined,
                          dangKinhDoanh: undefined,
                        })
                      }
                    >
                      Xóa bộ lọc
                    </Button>
                  ) : undefined
                }
              />
            ),
          }}
        />
      )}
      <InTemModal open={inTem} items={[...chonTem.values()]} onClose={() => setInTem(false)} />
      <SanPhamFormDrawer
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(sp) => {
          patch({ q: sp.maSKU })
          setExpanded([sp.maSKU])
        }}
      />
    </ListPageLayout>
  )
}
