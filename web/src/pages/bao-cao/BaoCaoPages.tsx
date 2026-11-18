import { DownloadOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Flex,
  Input,
  Row,
  Segmented,
  Skeleton,
  Table,
  Tabs,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router'
import {
  fetchBaoCaoHangHoa,
  fetchXuatNhapTon,
  useBaoCaoBanHang,
  useBaoCaoHangHoa,
  useBaoCaoHanSuDung,
  useBaoCaoKhachHoi,
  useCauHinh,
  useCuoiNgay,
  useXuatNhapTon,
} from '../../api/hooks.ts'
import type { BaoCaoHangHoaDong, PhuongThucThanhToan, XuatNhapTonDong } from '../../api/types.ts'
import { MAX_PAGE_SIZE, PHUONG_THUC_THANH_TOAN } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { NHOM_THU_CHI_LABEL, PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DailyChart } from '../../components/charts/DailyChart.tsx'
import { compactVnd } from '../../components/charts/chartScale.ts'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyText, QtyText } from '../../components/format.tsx'
import { SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import {
  type LocalDate,
  addDays,
  formatInstant,
  formatLocalDate,
  isValidLocalDate,
} from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { type CsvCell, downloadTextFile, toCsv } from '../../lib/csv.ts'
import { cuoiNgayToCsv } from './reportCsv.ts'

const MAX_EXPORT = 10_000

/** Khoảng ngày trên URL (tuNgay/denNgay); sai/thiếu → mặc định. */
function useRange(params: URLSearchParams, fallback: [LocalDate, LocalDate]): [LocalDate, LocalDate] {
  const tu = params.get('tuNgay')
  const den = params.get('denNgay')
  return tu && den && isValidLocalDate(tu) && isValidLocalDate(den) && tu <= den ? [tu, den] : fallback
}

function RangeInput({
  value,
  onChange,
  min,
  max,
}: {
  value: [LocalDate, LocalDate]
  onChange: (r: [LocalDate, LocalDate]) => void
  min?: LocalDate
  max: LocalDate
}) {
  return (
    <DatePicker.RangePicker
      format="DD/MM/YYYY"
      allowClear={false}
      value={[dayjs(value[0]), dayjs(value[1])]}
      disabledDate={(d) =>
        d.format('YYYY-MM-DD') > max || (min !== undefined && d.format('YYYY-MM-DD') < min)
      }
      onChange={(r) =>
        r?.[0] && r[1] ? onChange([r[0].format('YYYY-MM-DD'), r[1].format('YYYY-MM-DD')]) : undefined
      }
      aria-label="Khoảng ngày"
    />
  )
}

function ExportButton({ onExport, disabled }: { onExport: () => Promise<void> | void; disabled?: boolean }) {
  const { message } = App.useApp()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      icon={<DownloadOutlined />}
      loading={busy}
      disabled={disabled}
      onClick={async () => {
        setBusy(true)
        try {
          await onExport()
          message.success('Đã xuất file CSV (mở được bằng Excel)')
        } catch (e) {
          message.error(e instanceof Error ? e.message : String(e))
        } finally {
          setBusy(false)
        }
      }}
    >
      Xuất Excel
    </Button>
  )
}

// ================================================================ Cuối ngày
export function CuoiNgayPage() {
  const today = useToday()
  const [params, patch] = useSearchParamState()
  const raw = params.get('ngay')
  const ngay = raw && isValidLocalDate(raw) && raw <= today ? raw : today
  const q = useCuoiNgay(ngay)
  const { can } = usePermissions()
  const d = q.data
  return (
    <PageContainer
      title="Báo cáo cuối ngày"
      description="Bán hàng, thu chi và tiền theo phương thức thanh toán trong một ngày — chỉ từ chứng từ thật."
      extra={
        <Flex gap={8} wrap>
          <DatePicker
            format="DD/MM/YYYY"
            allowClear={false}
            value={dayjs(ngay)}
            disabledDate={(x) => x.format('YYYY-MM-DD') > today}
            onChange={(v) => patch({ ngay: v ? v.format('YYYY-MM-DD') : undefined })}
            aria-label="Ngày báo cáo"
          />
          <ExportButton
            disabled={!d}
            onExport={() =>
              d &&
              downloadTextFile(`RSMart_cuoi-ngay_${ngay}.csv`, cuoiNgayToCsv(d, can('BAO_CAO_LOI_NHUAN')))
            }
          />
        </Flex>
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!d && q.isPending ? <Skeleton active /> : null}
      {d ? (
        <>
          <SummaryBar
            items={[
              { label: 'Số đơn', value: d.kpi.soDon.toLocaleString('vi-VN') },
              { label: 'Doanh thu', value: formatVnd(d.kpi.doanhThu) },
              { label: 'Trả hàng', value: formatVnd(d.kpi.traHang) },
              { label: 'Doanh thu thuần', value: formatVnd(d.kpi.doanhThuThuan) },
              {
                label: 'Lãi gộp',
                value: d.kpi.laiGop !== undefined ? formatVnd(d.kpi.laiGop) : '',
                hidden: d.kpi.laiGop === undefined,
              },
              { label: 'Hóa đơn hủy', value: d.soHoaDonHuy, hidden: !d.soHoaDonHuy },
            ]}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={8}>
              <Card size="small" title="Theo phương thức thanh toán" style={{ height: '100%' }}>
                <Table
                  size="small"
                  pagination={false}
                  rowKey="p"
                  dataSource={PHUONG_THUC_THANH_TOAN.map((p: PhuongThucThanhToan) => ({
                    p,
                    soTien: d.theoPhuongThuc[p],
                  }))}
                  columns={[
                    {
                      title: 'Phương thức',
                      dataIndex: 'p',
                      render: (p: PhuongThucThanhToan) => PHUONG_THUC_LABEL[p],
                    },
                    {
                      title: 'Thu',
                      dataIndex: 'soTien',
                      align: 'right',
                      render: (v: number) => <MoneyText value={v} />,
                    },
                  ]}
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Tiền khách trả cho hóa đơn hoàn thành trong ngày (đã trừ tiền thừa).
                </Typography.Text>
              </Card>
            </Col>
            <Col xs={24} lg={16}>
              <Card size="small" title="Theo ca" style={{ height: '100%' }}>
                {d.theoCa.length ? (
                  <Table
                    size="small"
                    pagination={false}
                    rowKey="maCa"
                    dataSource={d.theoCa}
                    scroll={{ x: 640 }}
                    columns={[
                      {
                        title: 'Ca',
                        dataIndex: 'maCa',
                        render: (m: string) => <span className="rs-mono">{m}</span>,
                      },
                      { title: 'Thu ngân', dataIndex: 'tenNguoiDung' },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'trangThai',
                        render: (t: string) =>
                          t === 'DANG_MO' ? (
                            <BrandTag tone="green">Đang mở</BrandTag>
                          ) : (
                            <BrandTag tone="neutral">Đã đóng</BrandTag>
                          ),
                      },
                      { title: 'Hóa đơn', dataIndex: 'soHoaDon', align: 'right' },
                      {
                        title: 'Doanh thu',
                        dataIndex: 'doanhThu',
                        align: 'right',
                        render: (v: number) => <MoneyText value={v} />,
                      },
                      {
                        title: 'Tiền mặt thu',
                        dataIndex: 'tienMatThu',
                        align: 'right',
                        render: (v: number) => <MoneyText value={v} />,
                      },
                      {
                        title: 'Tiền mặt chi',
                        dataIndex: 'tienMatChi',
                        align: 'right',
                        render: (v: number) => <MoneyText value={v} />,
                      },
                      {
                        title: 'Chênh lệch',
                        dataIndex: 'chenhLech',
                        align: 'right',
                        render: (v: number | null) =>
                          v === null ? (
                            '—'
                          ) : (
                            <span style={{ color: v ? BRAND.red : undefined }}>
                              <MoneyText value={v} />
                            </span>
                          ),
                      },
                    ]}
                  />
                ) : (
                  <EmptyState title="Không có ca làm việc trong ngày" />
                )}
              </Card>
            </Col>
          </Row>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={16}>
              <Card size="small" title="Hàng bán trong ngày">
                {d.hangBan.length ? (
                  <Table
                    size="small"
                    rowKey="maSKU"
                    dataSource={d.hangBan}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    columns={[
                      {
                        title: 'Hàng hóa',
                        dataIndex: 'tenSanPham',
                        render: (t: string, r) => <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link>,
                      },
                      {
                        title: 'Số lượng',
                        dataIndex: 'soLuong',
                        align: 'right',
                        render: (s: string, r) => <QtyText value={s} unit={r.tenDonVi} />,
                      },
                      {
                        title: 'Doanh thu',
                        dataIndex: 'doanhThu',
                        align: 'right',
                        render: (v: number) => <MoneyText value={v} />,
                      },
                      ...(can('BAO_CAO_LOI_NHUAN')
                        ? [
                            {
                              title: 'Lãi gộp',
                              dataIndex: 'laiGop',
                              align: 'right' as const,
                              render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                            },
                          ]
                        : []),
                    ]}
                  />
                ) : (
                  <EmptyState title="Chưa bán hàng trong ngày" />
                )}
              </Card>
            </Col>
            <Col xs={24} lg={8}>
              <Flex vertical gap={16}>
                <Card size="small" title="Theo nhân viên">
                  {d.theoNhanVien.length ? (
                    <Table
                      size="small"
                      pagination={false}
                      rowKey="maNguoiDung"
                      dataSource={d.theoNhanVien}
                      columns={[
                        { title: 'Nhân viên', dataIndex: 'tenNguoiDung' },
                        { title: 'HĐ', dataIndex: 'soHoaDon', align: 'right', width: 56 },
                        {
                          title: 'Doanh thu',
                          dataIndex: 'doanhThu',
                          align: 'right',
                          render: (v: number) => <MoneyText value={v} />,
                        },
                      ]}
                    />
                  ) : (
                    <EmptyState title="Không có hóa đơn" />
                  )}
                </Card>
                <Card size="small" title="Thu chi (sổ quỹ)">
                  {d.thuChi.length ? (
                    <Table
                      size="small"
                      pagination={false}
                      rowKey={(r) => `${r.loaiPhieu}-${r.nhomThuChi}`}
                      dataSource={d.thuChi}
                      columns={[
                        {
                          title: 'Nhóm',
                          dataIndex: 'nhomThuChi',
                          render: (n: keyof typeof NHOM_THU_CHI_LABEL, r) =>
                            `${r.loaiPhieu === 'THU' ? 'Thu' : 'Chi'} · ${NHOM_THU_CHI_LABEL[n]}`,
                        },
                        { title: 'Phiếu', dataIndex: 'soPhieu', align: 'right', width: 56 },
                        {
                          title: 'Số tiền',
                          dataIndex: 'soTien',
                          align: 'right',
                          render: (v: number) => <MoneyText value={v} />,
                        },
                      ]}
                    />
                  ) : (
                    <EmptyState title="Không có phiếu thu/chi" />
                  )}
                  <Link to={`/so-quy?ky=custom&tuNgay=${ngay}&denNgay=${ngay}`}>
                    Xem sổ quỹ ngày {formatLocalDate(ngay)}
                  </Link>
                </Card>
              </Flex>
            </Col>
          </Row>
        </>
      ) : null}
    </PageContainer>
  )
}

// ================================================================ Bán hàng
const NHOM = ['ngay', 'tuan', 'thang'] as const

export function BanHangReportPage() {
  const today = useToday()
  const [params, patch] = useSearchParamState()
  const range = useRange(params, [addDays(today, -29), today])
  const nhom = enumParam(params, 'nhom', NHOM) ?? 'ngay'
  const q = useBaoCaoBanHang({ tuNgay: range[0], denNgay: range[1], nhom })
  const { can } = usePermissions()
  const d = q.data
  const withProfit = d?.tongHop.laiGop !== undefined
  const hasSim = d?.dong.some((r) => r.coMoPhong) ?? false
  const exportCsv = () => {
    if (!d) return
    const headers = [
      'Kỳ',
      'Từ ngày',
      'Đến ngày',
      'Số đơn',
      'Doanh thu (VND)',
      'Trả hàng (VND)',
      'Doanh thu thuần (VND)',
      ...(withProfit ? ['Lãi gộp (VND)'] : []),
      'Nguồn số liệu',
    ]
    const rows = d.dong.map((r): CsvCell[] => [
      r.ky,
      formatLocalDate(r.tuNgay),
      formatLocalDate(r.denNgay),
      r.soDon,
      r.doanhThu,
      r.traHang,
      r.doanhThuThuan,
      ...(withProfit ? [r.laiGop ?? null] : []),
      r.soDon === null ? 'Mô phỏng' : r.coMoPhong ? 'Thật + mô phỏng' : 'Thật',
    ])
    downloadTextFile(`RSMart_ban-hang_${range[0]}_${range[1]}.csv`, toCsv(headers, rows))
  }
  return (
    <PageContainer
      title="Báo cáo bán hàng"
      description="Doanh thu, trả hàng, doanh thu thuần theo thời gian."
      extra={
        <Flex gap={8} wrap>
          <RangeInput value={range} max={today} onChange={(r) => patch({ tuNgay: r[0], denNgay: r[1] })} />
          <Segmented
            value={nhom}
            onChange={(v) => patch({ nhom: v === 'ngay' ? undefined : String(v) })}
            options={[
              { value: 'ngay', label: 'Ngày' },
              { value: 'tuan', label: 'Tuần' },
              { value: 'thang', label: 'Tháng' },
            ]}
            aria-label="Gom theo"
          />
          <ExportButton disabled={!d} onExport={exportCsv} />
        </Flex>
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!d && q.isPending ? <Skeleton active /> : null}
      {d ? (
        <>
          <SummaryBar
            items={[
              { label: 'Doanh thu', value: formatVnd(d.tongHop.doanhThu) },
              { label: 'Trả hàng', value: formatVnd(d.tongHop.traHang) },
              { label: 'Doanh thu thuần', value: formatVnd(d.tongHop.doanhThuThuan) },
              {
                label: 'Lãi gộp',
                value: d.tongHop.laiGop !== undefined ? formatVnd(d.tongHop.laiGop) : '',
                hidden: !withProfit,
              },
              { label: 'Số đơn (hóa đơn thật)', value: (d.tongHop.soDon ?? 0).toLocaleString('vi-VN') },
            ]}
          />
          {hasSim ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              <BrandTag tone="orange">Gồm số liệu mô phỏng</BrandTag> Ngày trước khi khởi tạo hệ thống chưa có
              hóa đơn: dùng số liệu mô phỏng theo ngày × mặt hàng (không có số đơn, không trừ kho) để minh
              họa.
            </Typography.Text>
          ) : null}
          <Card size="small">
            <DailyChart
              title="Doanh thu thuần theo kỳ"
              kind="column"
              valueLabel="Doanh thu thuần"
              formatValue={(v) => formatVnd(v)}
              formatTick={compactVnd}
              groups={[
                { key: 'that', label: 'Hóa đơn thật', color: BRAND.green },
                { key: 'moPhong', label: 'Có số liệu mô phỏng', color: BRAND.chartAlt, textured: true },
              ]}
              points={d.dong.map((r) => ({
                ngay: r.tuNgay,
                value: r.doanhThuThuan,
                group: r.coMoPhong ? 'moPhong' : 'that',
              }))}
            />
          </Card>
          <Table
            size="small"
            rowKey="ky"
            dataSource={d.dong}
            pagination={{ pageSize: 31, hideOnSinglePage: true }}
            columns={[
              {
                title: 'Kỳ',
                dataIndex: 'tuNgay',
                render: (_t: string, r) =>
                  r.tuNgay === r.denNgay
                    ? formatLocalDate(r.tuNgay)
                    : `${formatLocalDate(r.tuNgay)} – ${formatLocalDate(r.denNgay)}`,
              },
              {
                title: 'Số đơn',
                dataIndex: 'soDon',
                align: 'right',
                render: (v: number | null) => (v === null ? '—' : v),
              },
              {
                title: 'Doanh thu',
                dataIndex: 'doanhThu',
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
              {
                title: 'Trả hàng',
                dataIndex: 'traHang',
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
              {
                title: 'Doanh thu thuần',
                dataIndex: 'doanhThuThuan',
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
              ...(can('BAO_CAO_LOI_NHUAN')
                ? [
                    {
                      title: 'Lãi gộp',
                      dataIndex: 'laiGop',
                      align: 'right' as const,
                      render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                    },
                  ]
                : []),
              {
                title: 'Nguồn',
                dataIndex: 'coMoPhong',
                render: (m: boolean, r) =>
                  r.soDon === null ? (
                    <BrandTag tone="orange">Mô phỏng</BrandTag>
                  ) : m ? (
                    <BrandTag tone="orange">Thật + mô phỏng</BrandTag>
                  ) : (
                    <BrandTag tone="green">Thật</BrandTag>
                  ),
              },
            ]}
          />
        </>
      ) : null}
    </PageContainer>
  )
}

// ================================================================ Hàng hóa
const TABS = ['ban-hang', 'xuat-nhap-ton', 'han-su-dung'] as const
const PAGE = 20

function BanHangHangHoaTab({ today }: { today: LocalDate }) {
  const [params, patch] = useSearchParamState()
  const { can } = usePermissions()
  const withProfit = can('BAO_CAO_LOI_NHUAN')
  const range = useRange(params, [addDays(today, -6), today])
  const orderBy = enumParam(params, 'orderBy', ['doanhThu', 'soLuong', 'laiGop'] as const) ?? 'doanhThu'
  const page = intParam(params, 'page', 1)
  const qText = params.get('q') ?? ''
  const base = {
    tuNgay: range[0],
    denNgay: range[1],
    q: qText || undefined,
    orderBy: orderBy === 'laiGop' && !withProfit ? undefined : orderBy,
  }
  const q = useBaoCaoHangHoa({ ...base, pageSize: PAGE, currentItem: (page - 1) * PAGE })
  const exportCsv = async () => {
    const rows: BaoCaoHangHoaDong[] = []
    for (let currentItem = 0; ; currentItem += MAX_PAGE_SIZE) {
      const r = await fetchBaoCaoHangHoa({ ...base, pageSize: MAX_PAGE_SIZE, currentItem })
      rows.push(...r.data)
      if (rows.length >= r.meta.total || !r.data.length) break
      if (rows.length >= MAX_EXPORT) throw new Error(`Quá ${MAX_EXPORT} dòng — hãy lọc bớt`)
    }
    const headers = [
      'Mã hàng',
      'Tên hàng',
      'Nhóm hàng',
      'Đơn vị',
      'Số lượng',
      'Doanh thu (VND)',
      ...(withProfit ? ['Giá vốn (VND)', 'Lãi gộp (VND)', 'Biên lãi (%)'] : []),
      'Nguồn số liệu',
    ]
    downloadTextFile(
      `RSMart_hang-hoa-ban_${range[0]}_${range[1]}.csv`,
      toCsv(
        headers,
        rows.map((r): CsvCell[] => [
          r.maSKU,
          r.tenSanPham,
          r.tenDanhMuc,
          r.tenDonVi,
          r.soLuong,
          r.doanhThu,
          ...(withProfit ? [r.giaVon ?? null, r.laiGop ?? null, r.bienLai ?? null] : []),
          r.coMoPhong ? 'Có mô phỏng' : 'Thật',
        ]),
      ),
    )
  }
  const meta = q.data?.meta
  return (
    <Flex vertical gap={12}>
      <Flex gap={8} wrap>
        <RangeInput value={range} max={today} onChange={(r) => patch({ tuNgay: r[0], denNgay: r[1] })} />
        <Input.Search
          allowClear
          defaultValue={qText}
          placeholder="Tìm mã, tên hàng"
          style={{ width: 240 }}
          onSearch={(v) => patch({ q: v.trim() || undefined })}
          aria-label="Tìm hàng hóa"
        />
        <Segmented
          value={orderBy}
          onChange={(v) => patch({ orderBy: v === 'doanhThu' ? undefined : String(v) })}
          options={[
            { value: 'doanhThu', label: 'Doanh thu' },
            { value: 'soLuong', label: 'Số lượng' },
            ...(withProfit ? [{ value: 'laiGop', label: 'Lãi gộp' }] : []),
          ]}
          aria-label="Sắp theo"
        />
        <ExportButton disabled={!q.data} onExport={exportCsv} />
      </Flex>
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {meta ? (
        <SummaryBar
          items={[
            { label: 'Mặt hàng có bán', value: meta.tongHop.soLuongMatHang.toLocaleString('vi-VN') },
            { label: 'Doanh thu', value: formatVnd(meta.tongHop.doanhThu) },
            {
              label: 'Giá vốn',
              value: formatVnd(meta.tongHop.giaVon ?? 0),
              hidden: meta.tongHop.giaVon === undefined,
            },
            {
              label: 'Lãi gộp',
              value: formatVnd(meta.tongHop.laiGop ?? 0),
              hidden: meta.tongHop.laiGop === undefined,
            },
            { label: 'Nguồn', value: meta.tongHop.coMoPhong ? 'Gồm số liệu mô phỏng' : 'Hóa đơn thật' },
          ]}
        />
      ) : null}
      <Table
        size="small"
        rowKey="maSKU"
        loading={q.isFetching}
        dataSource={q.data?.data ?? []}
        scroll={{ x: 900 }}
        pagination={{
          current: page,
          pageSize: PAGE,
          total: meta?.total ?? 0,
          showSizeChanger: false,
          onChange: (p) => patch({ page: p === 1 ? undefined : p }),
        }}
        locale={{ emptyText: <EmptyState title="Không có hàng bán trong khoảng ngày này" /> }}
        columns={[
          {
            title: 'Hàng hóa',
            dataIndex: 'tenSanPham',
            render: (t: string, r) => (
              <span>
                <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link>{' '}
                <Typography.Text type="secondary" className="rs-mono" style={{ fontSize: 12 }}>
                  {r.maSKU}
                </Typography.Text>
              </span>
            ),
          },
          { title: 'Nhóm hàng', dataIndex: 'tenDanhMuc', width: 180 },
          {
            title: 'Số lượng',
            dataIndex: 'soLuong',
            align: 'right',
            width: 140,
            render: (s: string, r) => <QtyText value={s} unit={r.tenDonVi} />,
          },
          {
            title: 'Doanh thu',
            dataIndex: 'doanhThu',
            align: 'right',
            width: 130,
            render: (v: number) => <MoneyText value={v} />,
          },
          ...(withProfit
            ? [
                {
                  title: 'Giá vốn',
                  dataIndex: 'giaVon',
                  align: 'right' as const,
                  width: 130,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
                {
                  title: 'Lãi gộp',
                  dataIndex: 'laiGop',
                  align: 'right' as const,
                  width: 130,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
                {
                  title: 'Biên',
                  dataIndex: 'bienLai',
                  align: 'right' as const,
                  width: 70,
                  render: (v?: string) =>
                    v === undefined ? '—' : <span className="rs-num">{v.replace('.', ',')}%</span>,
                },
              ]
            : []),
          {
            title: 'Nguồn',
            dataIndex: 'coMoPhong',
            width: 110,
            render: (m: boolean) =>
              m ? <BrandTag tone="orange">Có mô phỏng</BrandTag> : <BrandTag tone="green">Thật</BrandTag>,
          },
        ]}
      />
    </Flex>
  )
}

const XNT_COLUMNS: Array<{ key: keyof XuatNhapTonDong; title: string }> = [
  { key: 'tonDauKy', title: 'Tồn đầu kỳ' },
  { key: 'nhap', title: 'Nhập' },
  { key: 'xuatBan', title: 'Xuất bán' },
  { key: 'khachTra', title: 'Khách trả' },
  { key: 'traNcc', title: 'Trả NCC' },
  { key: 'xuatHuy', title: 'Xuất hủy' },
  { key: 'kiemKho', title: 'Kiểm kho (±)' },
  { key: 'tonCuoiKy', title: 'Tồn cuối kỳ' },
]

function XuatNhapTonTab({ today }: { today: LocalDate }) {
  const [params, patch] = useSearchParamState()
  const cauHinh = useCauHinh()
  const start = cauHinh.data?.ngayKhoiTao ?? today
  const range = useRange(params, [start, today])
  const page = intParam(params, 'page', 1)
  const qText = params.get('q') ?? ''
  const coPhatSinh = params.get('coPhatSinh') === 'true'
  const base = { tuNgay: range[0], denNgay: range[1], q: qText || undefined, coPhatSinh }
  const q = useXuatNhapTon({ ...base, pageSize: PAGE, currentItem: (page - 1) * PAGE })
  const meta = q.data?.meta
  const withCost = meta?.tongHop.giaTriCuoiKy !== undefined
  const exportCsv = async () => {
    const rows: XuatNhapTonDong[] = []
    for (let currentItem = 0; ; currentItem += MAX_PAGE_SIZE) {
      const r = await fetchXuatNhapTon({ ...base, pageSize: MAX_PAGE_SIZE, currentItem })
      rows.push(...r.data)
      if (rows.length >= r.meta.total || !r.data.length) break
      if (rows.length >= MAX_EXPORT) throw new Error(`Quá ${MAX_EXPORT} dòng — hãy lọc bớt`)
    }
    const headers = [
      'Mã hàng',
      'Tên hàng',
      'Đơn vị',
      ...XNT_COLUMNS.map((c) => c.title),
      ...(withCost ? ['Giá trị đầu kỳ', 'Giá trị nhập', 'Giá trị xuất', 'Giá trị cuối kỳ'] : []),
    ]
    downloadTextFile(
      `RSMart_xuat-nhap-ton_${range[0]}_${range[1]}.csv`,
      toCsv(
        headers,
        rows.map((r): CsvCell[] => [
          r.maSKU,
          r.tenSanPham,
          r.tenDonVi,
          ...XNT_COLUMNS.map((c) => r[c.key] as string),
          ...(withCost
            ? [r.giaTriDauKy ?? null, r.giaTriNhap ?? null, r.giaTriXuat ?? null, r.giaTriCuoiKy ?? null]
            : []),
        ]),
      ),
    )
  }
  return (
    <Flex vertical gap={12}>
      <Flex gap={8} wrap align="center">
        <RangeInput
          value={range}
          min={start}
          max={today}
          onChange={(r) => patch({ tuNgay: r[0], denNgay: r[1] })}
        />
        <Input.Search
          allowClear
          defaultValue={qText}
          placeholder="Tìm mã, tên hàng"
          style={{ width: 240 }}
          onSearch={(v) => patch({ q: v.trim() || undefined })}
          aria-label="Tìm hàng hóa"
        />
        <Checkbox
          checked={coPhatSinh}
          onChange={(e) => patch({ coPhatSinh: e.target.checked ? 'true' : undefined })}
        >
          Chỉ hàng có phát sinh
        </Checkbox>
        <ExportButton disabled={!q.data} onExport={exportCsv} />
      </Flex>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Tính từ sổ kho (thẻ kho): Tồn cuối = Tồn đầu + Nhập − Xuất bán + Khách trả − Trả NCC − Xuất hủy ± Kiểm
        kho. Sổ kho bắt đầu từ ngày khởi tạo {cauHinh.data ? formatLocalDate(cauHinh.data.ngayKhoiTao) : ''}{' '}
        (tồn đầu = tồn mở sổ).
      </Typography.Text>
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {meta ? (
        <SummaryBar
          items={[
            { label: 'Mặt hàng', value: meta.tongHop.soMatHang.toLocaleString('vi-VN') },
            { label: 'Giá trị đầu kỳ', value: formatVnd(meta.tongHop.giaTriDauKy ?? 0), hidden: !withCost },
            { label: 'Giá trị nhập', value: formatVnd(meta.tongHop.giaTriNhap ?? 0), hidden: !withCost },
            { label: 'Giá trị xuất', value: formatVnd(meta.tongHop.giaTriXuat ?? 0), hidden: !withCost },
            { label: 'Giá trị cuối kỳ', value: formatVnd(meta.tongHop.giaTriCuoiKy ?? 0), hidden: !withCost },
          ]}
        />
      ) : null}
      <Table
        size="small"
        rowKey="maSKU"
        loading={q.isFetching}
        dataSource={q.data?.data ?? []}
        scroll={{ x: 1200 }}
        pagination={{
          current: page,
          pageSize: PAGE,
          total: meta?.total ?? 0,
          showSizeChanger: false,
          onChange: (p) => patch({ page: p === 1 ? undefined : p }),
        }}
        columns={[
          {
            title: 'Hàng hóa',
            dataIndex: 'tenSanPham',
            fixed: 'left',
            width: 260,
            render: (t: string, r) => (
              <span>
                <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link>{' '}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  ({r.tenDonVi})
                </Typography.Text>
              </span>
            ),
          },
          ...XNT_COLUMNS.map((c) => ({
            title: c.title,
            dataIndex: c.key,
            align: 'right' as const,
            width: 96,
            render: (v: string) => (
              <span style={{ fontWeight: c.key === 'tonCuoiKy' ? 600 : undefined }}>
                <QtyText value={v} />
              </span>
            ),
          })),
          ...(withCost
            ? [
                {
                  title: 'Giá trị cuối kỳ',
                  dataIndex: 'giaTriCuoiKy',
                  align: 'right' as const,
                  width: 130,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
              ]
            : []),
        ]}
      />
    </Flex>
  )
}

const HSD_LINK: Record<string, string | undefined> = {
  HET_HAN: '/hang-hoa?hanDung=CO_LO_HET_HAN',
  DUOI_3_NGAY: '/hang-hoa?hanDung=SAP_HET_HAN',
  TU_4_DEN_7: '/hang-hoa?hanDung=SAP_HET_HAN',
  KHONG_THEO_DOI: '/hang-hoa?hanDung=KHONG_THEO_DOI',
}

function HanSuDungTab() {
  const q = useBaoCaoHanSuDung()
  const withCost = q.data?.nhom.some((n) => n.giaTri !== undefined) ?? false
  return (
    <Flex vertical gap={12}>
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Các lô còn tồn, nhóm theo số ngày còn lại tới hạn sử dụng (giờ Việt Nam). Lô đã hết hạn bị loại khỏi
        tồn có thể bán và chờ xuất hủy.
      </Typography.Text>
      <Table
        size="small"
        rowKey="ma"
        loading={q.isPending}
        pagination={false}
        dataSource={q.data?.nhom ?? []}
        columns={[
          {
            title: 'Nhóm',
            dataIndex: 'nhan',
            render: (t: string, r) => {
              const tone =
                r.ma === 'HET_HAN'
                  ? 'red'
                  : r.ma === 'DUOI_3_NGAY' || r.ma === 'TU_4_DEN_7'
                    ? 'orange'
                    : r.ma === 'KHONG_THEO_DOI'
                      ? 'neutral'
                      : 'green'
              return <BrandTag tone={tone}>{t}</BrandTag>
            },
          },
          { title: 'Số lô', dataIndex: 'soLo', align: 'right' },
          {
            title: 'Tồn (đơn vị cơ bản)',
            dataIndex: 'soLuongTon',
            align: 'right',
            render: (v: string) => <QtyText value={v} />,
          },
          ...(withCost
            ? [
                {
                  title: 'Giá trị (giá vốn)',
                  dataIndex: 'giaTri',
                  align: 'right' as const,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
              ]
            : []),
          {
            title: '',
            dataIndex: 'ma',
            render: (m: string) => (HSD_LINK[m] ? <Link to={HSD_LINK[m] as string}>Xem hàng</Link> : null),
          },
        ]}
      />
      <Flex gap={16}>
        <Link to="/hang-hoa/xuat-huy">Lập phiếu xuất hủy lô hết hạn</Link>
        <Link to="/ai/de-xuat-giam-gia">Đề xuất giảm giá (AI-03)</Link>
      </Flex>
    </Flex>
  )
}

export function HangHoaReportPage() {
  const today = useToday()
  const [params, patch] = useSearchParamState()
  const tab = enumParam(params, 'tab', TABS) ?? 'ban-hang'
  return (
    <PageContainer
      title="Báo cáo hàng hóa"
      description="Bán hàng & lợi nhuận theo mặt hàng, xuất nhập tồn, hạn sử dụng."
    >
      <Card size="small">
        <Tabs
          activeKey={tab}
          destroyOnHidden
          onChange={(k) =>
            patch({
              tab: k === 'ban-hang' ? undefined : k,
              tuNgay: undefined,
              denNgay: undefined,
              q: undefined,
              orderBy: undefined,
              coPhatSinh: undefined,
            })
          }
          items={[
            { key: 'ban-hang', label: 'Bán hàng & lợi nhuận', children: <BanHangHangHoaTab today={today} /> },
            { key: 'xuat-nhap-ton', label: 'Xuất nhập tồn', children: <XuatNhapTonTab today={today} /> },
            { key: 'han-su-dung', label: 'Hạn sử dụng', children: <HanSuDungTab /> },
          ]}
        />
      </Card>
    </PageContainer>
  )
}

// ================================================================ Khách hỏi mà hết hàng (Nhu_cau_bi_mat)
export function KhachHoiReportPage() {
  const today = useToday()
  const [params, patch] = useSearchParamState()
  const range = useRange(params, [addDays(today, -6), today])
  const q = useBaoCaoKhachHoi({ tuNgay: range[0], denNgay: range[1] })
  const d = q.data
  const exportCsv = () => {
    if (!d) return
    const rows: CsvCell[][] = [
      ...d.theoMatHang.map((r): CsvCell[] => [
        r.maSKU,
        r.tenSanPham,
        r.tenDonVi,
        r.soLan,
        r.soNgay,
        r.soLuongUocTinh,
        r.soLuongCoTheBan,
        formatInstant(r.lanCuoi),
      ]),
      ...d.hangChuaKinhDoanh.map((r): CsvCell[] => [
        '',
        `${r.moTa} (chưa kinh doanh)`,
        '',
        r.soLan,
        null,
        null,
        null,
        formatInstant(r.lanCuoi),
      ]),
    ]
    downloadTextFile(
      `RSMart_khach-hoi-het-hang_${range[0]}_${range[1]}.csv`,
      toCsv(
        [
          'Mã hàng',
          'Hàng hóa',
          'Đơn vị',
          'Số lần hỏi',
          'Số ngày',
          'Khách cần (tổng)',
          'Có thể bán hiện tại',
          'Lần cuối',
        ],
        rows,
      ),
    )
  }
  return (
    <PageContainer
      title="Khách hỏi mà hết hàng"
      description="Những lần khách hỏi mua mà cửa hàng không có (đủ) hàng — thu ngân ghi bằng F7 trên màn bán hàng."
      extra={
        <Flex gap={8} wrap>
          <RangeInput value={range} max={today} onChange={(r) => patch({ tuNgay: r[0], denNgay: r[1] })} />
          <ExportButton onExport={exportCsv} disabled={!d?.tongLan} />
        </Flex>
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? (
        <Skeleton active />
      ) : d && d.tongLan === 0 ? (
        <Card size="small">
          <EmptyState title="Chưa có lần ghi nào trong khoảng này — khi khách hỏi mua mà hết hàng, thu ngân bấm F7 (hoặc nút “Khách hỏi mà hết hàng”) trên màn bán hàng để ghi lại." />
        </Card>
      ) : d ? (
        <Flex vertical gap={12}>
          <SummaryBar
            items={[
              { label: 'Số lần khách hỏi', value: d.tongLan.toLocaleString('vi-VN') },
              { label: 'Mặt hàng đang bán', value: d.theoMatHang.length.toLocaleString('vi-VN') },
              { label: 'Hàng chưa kinh doanh', value: d.hangChuaKinhDoanh.length.toLocaleString('vi-VN') },
            ]}
          />
          <Card size="small" title="Mặt hàng đang bán bị hỏi mà hết / không đủ">
            <Table
              size="small"
              rowKey="maSKU"
              dataSource={d.theoMatHang}
              pagination={d.theoMatHang.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
              locale={{ emptyText: 'Không có' }}
              columns={[
                {
                  title: 'Hàng hóa',
                  dataIndex: 'tenSanPham',
                  render: (t: string, r) => (
                    <span>
                      <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link>{' '}
                      <Typography.Text type="secondary" className="rs-mono" style={{ fontSize: 12 }}>
                        {r.maSKU}
                      </Typography.Text>
                    </span>
                  ),
                },
                { title: 'Số lần hỏi', dataIndex: 'soLan', align: 'right' },
                { title: 'Số ngày', dataIndex: 'soNgay', align: 'right' },
                {
                  title: 'Khách cần (tổng)',
                  dataIndex: 'soLuongUocTinh',
                  align: 'right',
                  render: (v: string, r) => (v === '0' ? '—' : <QtyText value={v} unit={r.tenDonVi} />),
                },
                {
                  title: 'Có thể bán hiện tại',
                  dataIndex: 'soLuongCoTheBan',
                  align: 'right',
                  render: (v: string, r) =>
                    v === '0' ? (
                      <BrandTag tone="red">Hết hàng</BrandTag>
                    ) : (
                      <QtyText value={v} unit={r.tenDonVi} />
                    ),
                },
                { title: 'Lần cuối', dataIndex: 'lanCuoi', render: (v: string) => formatInstant(v) },
              ]}
            />
            <Flex gap={16} style={{ marginTop: 8 }}>
              <Link to="/ai/de-xuat-nhap-hang">Đề xuất nhập hàng (AI-04)</Link>
              <Link to="/giao-dich/dat-hang-nhap">Đặt hàng nhập</Link>
            </Flex>
          </Card>
          <Card size="small" title="Hàng cửa hàng chưa kinh doanh">
            <Table
              size="small"
              rowKey="moTa"
              dataSource={d.hangChuaKinhDoanh}
              pagination={false}
              locale={{ emptyText: 'Không có' }}
              columns={[
                { title: 'Khách hỏi (mô tả)', dataIndex: 'moTa' },
                { title: 'Số lần hỏi', dataIndex: 'soLan', align: 'right' },
                { title: 'Lần cuối', dataIndex: 'lanCuoi', render: (v: string) => formatInstant(v) },
              ]}
            />
          </Card>
          <Card
            size="small"
            title={`Các lần ghi gần đây${d.tongLan > d.ganDay.length ? ` (${d.ganDay.length} lần mới nhất)` : ''}`}
          >
            <Table
              size="small"
              rowKey="id"
              dataSource={d.ganDay}
              pagination={d.ganDay.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
              columns={[
                { title: 'Thời điểm', dataIndex: 'thoiDiem', render: (v: string) => formatInstant(v) },
                {
                  title: 'Hàng khách hỏi',
                  key: 'hang',
                  render: (_: unknown, r) => r.tenSanPham ?? `${r.moTaHangHoa ?? ''} (chưa kinh doanh)`,
                },
                {
                  title: 'Khách cần',
                  dataIndex: 'soLuongUocTinh',
                  align: 'right',
                  render: (v: string | null, r) =>
                    v ? <QtyText value={v} unit={r.tenDonVi ?? undefined} /> : '—',
                },
                { title: 'Thu ngân', dataIndex: 'tenNguoiDung' },
                { title: 'Ca', dataIndex: 'maCa', render: (v: string | null) => v ?? '—' },
              ]}
            />
          </Card>
        </Flex>
      ) : null}
    </PageContainer>
  )
}
