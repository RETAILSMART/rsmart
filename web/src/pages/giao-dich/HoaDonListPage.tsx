import { PrinterOutlined, RollbackOutlined, StopOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  DatePicker,
  Input,
  Radio,
  Skeleton,
  Space,
  Table,
  type TableColumnsType,
  Tabs,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useHoaDon, useHoaDonList, useHuyHoaDon } from '../../api/hooks.ts'
import {
  type HoaDon,
  type HoaDonTomTat,
  PHUONG_THUC_THANH_TOAN,
  type PhuongThucThanhToan,
} from '../../api/types.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { QueryError } from '../../components/QueryError.tsx'
import { addDays, formatLocalDate, isValidLocalDate } from '../../domain/date.ts'
import { compareDecimal, isPositiveDecimal } from '../../domain/decimal.ts'
import { formatVnd } from '../../domain/money.ts'
import { ReceiptModal } from '../pos/HoaDonIn.tsx'

const TRANG_THAI = ['HOAN_THANH', 'DA_HUY'] as const

function HoaDonDetail({ ma, onPrint }: { ma: string; onPrint: (hd: HoaDon) => void }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const q = useHoaDon(ma)
  const huy = useHuyHoaDon()
  const { can } = usePermissions()
  if (q.isPending) return <Skeleton active paragraph={{ rows: 3 }} />
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const hd = q.data
  const conTra = hd.chiTiet.some((l) => compareDecimal(l.soLuongDaTra, l.soLuong) < 0)

  const cancel = () => {
    let lyDo = ''
    modal.confirm({
      title: `Hủy hóa đơn ${hd.maHoaDon}?`,
      content: (
        <Input.TextArea
          rows={2}
          placeholder="Lý do hủy (bắt buộc)"
          onChange={(e) => (lyDo = e.target.value)}
          aria-label="Lý do hủy"
        />
      ),
      okText: 'Hủy hóa đơn',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: async () => {
        if (!lyDo.trim()) {
          message.error('Nhập lý do hủy')
          throw new Error('thiếu lý do')
        }
        try {
          await huy.mutateAsync({ ma: hd.maHoaDon, lyDo })
          message.success(`Đã hủy ${hd.maHoaDon} — hàng đã nhập lại đúng lô`)
        } catch (e) {
          message.error(e instanceof Error ? e.message : String(e))
          throw e
        }
      },
    })
  }

  return (
    <Tabs
      size="small"
      tabBarExtraContent={
        <Space>
          <Button size="small" icon={<PrinterOutlined />} onClick={() => onPrint(hd)}>
            In lại
          </Button>
          {hd.trangThai === 'HOAN_THANH' && can('TRA_HANG') && conTra ? (
            <Button
              size="small"
              icon={<RollbackOutlined />}
              onClick={() => navigate(`/giao-dich/tra-hang/tao-moi?hoaDon=${hd.maHoaDon}`)}
            >
              Trả hàng
            </Button>
          ) : null}
          {hd.trangThai === 'HOAN_THANH' && can('HOA_DON_HUY') ? (
            <Button size="small" danger icon={<StopOutlined />} onClick={cancel}>
              Hủy hóa đơn
            </Button>
          ) : null}
        </Space>
      }
      items={[
        {
          key: 'hang',
          label: `Hàng hóa (${hd.chiTiet.length})`,
          children: (
            <Table
              size="small"
              rowKey="dong"
              pagination={false}
              dataSource={hd.chiTiet}
              columns={[
                {
                  title: 'Hàng hóa',
                  render: (_: unknown, l) => (
                    <span>
                      {l.laHangTang ? <BrandTag tone="orange">Quà tặng</BrandTag> : null} {l.tenSanPham}{' '}
                      <Typography.Text type="secondary" className="rs-mono">
                        {l.maSKU}
                      </Typography.Text>
                      {!l.laHangTang && l.khuyenMai.length ? (
                        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                          {l.khuyenMai
                            .map((k) => `KM ${k.tenKhuyenMai} −${formatVnd(k.soTienGiam)}`)
                            .join(' · ')}
                        </Typography.Text>
                      ) : null}
                    </span>
                  ),
                },
                {
                  title: 'SL',
                  align: 'right',
                  width: 110,
                  render: (_: unknown, l) => <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />,
                },
                {
                  title: 'Đơn giá',
                  dataIndex: 'donGia',
                  align: 'right',
                  width: 110,
                  render: (v: number) => <MoneyText value={v} />,
                },
                {
                  title: 'Giảm',
                  dataIndex: 'giamGiaDong',
                  align: 'right',
                  width: 100,
                  render: (v: number) => (v ? <MoneyText value={v} /> : '—'),
                },
                {
                  title: 'Thành tiền',
                  dataIndex: 'thanhTien',
                  align: 'right',
                  width: 120,
                  render: (v: number) => <MoneyText value={v} />,
                },
                {
                  title: 'Lô (FEFO)',
                  width: 220,
                  render: (_: unknown, l) =>
                    l.lo.map((x) => (
                      <div key={x.maLoHang} className="rs-mono" style={{ fontSize: 12 }}>
                        {x.maLoHang} × {x.soLuongQuyDoi}
                        {x.hanSuDung ? ` · HSD ${formatLocalDate(x.hanSuDung)}` : ''}
                      </div>
                    )),
                },
                {
                  title: 'Đã trả',
                  width: 80,
                  align: 'right',
                  render: (_: unknown, l) =>
                    isPositiveDecimal(l.soLuongDaTra) ? <QtyText value={l.soLuongDaTra} /> : '—',
                },
              ]}
              scroll={{ x: 900 }}
            />
          ),
        },
        {
          key: 'tt',
          label: 'Thanh toán',
          children: (
            <Space orientation="vertical">
              {hd.maKhachHang ? (
                <span>
                  Khách hàng: <span className="rs-mono">{hd.maKhachHang}</span> — {hd.tenKhachHang}
                </span>
              ) : null}
              {hd.khuyenMaiHoaDon.map((k) => (
                <span key={k.maKhuyenMai}>
                  KM hóa đơn {k.tenKhuyenMai} ({k.maKhuyenMai}): −<MoneyText value={k.soTienGiam} />
                </span>
              ))}
              {hd.giamGiaHoaDon ? (
                <span>
                  Giảm giá hóa đơn (thủ công): −<MoneyText value={hd.giamGiaHoaDon} />
                </span>
              ) : null}
              {hd.thanhToan.map((t, i) => (
                <span key={i}>
                  {PHUONG_THUC_LABEL[t.phuongThuc]}: <MoneyText value={t.soTien} />
                  {t.maGiaoDich ? (
                    <Typography.Text type="secondary"> · mã {t.maGiaoDich}</Typography.Text>
                  ) : null}
                </span>
              ))}
              {hd.tienKhachDua !== null ? (
                <span>
                  Khách đưa {formatVnd(hd.tienKhachDua)} · thối {formatVnd(hd.tienThua ?? 0)}
                </span>
              ) : null}
              {hd.lyDoHuy ? <Typography.Text type="danger">Lý do hủy: {hd.lyDoHuy}</Typography.Text> : null}
              {hd.ghiChu ? <span>Ghi chú: {hd.ghiChu}</span> : null}
            </Space>
          ),
        },
        {
          key: 'tra',
          label: `Trả hàng (${hd.traHang.length})`,
          children: hd.traHang.length ? (
            <Space orientation="vertical">
              {hd.traHang.map((t) => (
                <Typography.Link
                  key={t.maTraHang}
                  onClick={() => navigate(`/giao-dich/tra-hang/${t.maTraHang}`)}
                >
                  {t.maTraHang} · <DateText instant={t.thoiDiem} /> · hoàn {formatVnd(t.tongTienHoan)}
                </Typography.Link>
              ))}
            </Space>
          ) : (
            <EmptyState title="Chưa có phiếu trả hàng" />
          ),
        },
      ]}
    />
  )
}

/** Giao dịch → Hóa đơn (plan.md 2.9). */
export function HoaDonListPage() {
  const today = useToday()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const tuNgayRaw = params.get('tuNgay')
  const denNgayRaw = params.get('denNgay')
  const tuNgay = tuNgayRaw && isValidLocalDate(tuNgayRaw) ? tuNgayRaw : undefined
  const denNgay = denNgayRaw && isValidLocalDate(denNgayRaw) ? denNgayRaw : undefined
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const phuongThuc = enumParam<PhuongThucThanhToan>(params, 'phuongThuc', PHUONG_THUC_THANH_TOAN)
  const q = params.get('q')?.trim() || undefined
  const list = useHoaDonList({
    pageSize: 20,
    currentItem: (page - 1) * 20,
    tuNgay,
    denNgay,
    trangThai,
    phuongThuc,
    q,
  })
  const [expanded, setExpanded] = useState<string[]>([])
  const [printing, setPrinting] = useState<HoaDon | null>(null)

  const presets: Array<{ value: string; label: string; range: [string, string] | null }> = [
    { value: 'all', label: 'Tất cả', range: null },
    { value: 'today', label: 'Hôm nay', range: [today, today] },
    { value: 'yesterday', label: 'Hôm qua', range: [addDays(today, -1), addDays(today, -1)] },
    { value: '7d', label: '7 ngày qua', range: [addDays(today, -6), today] },
    { value: 'month', label: 'Tháng này', range: [`${today.slice(0, 8)}01`, today] },
  ]
  const preset =
    presets.find((p) => (p.range ? p.range[0] === tuNgay && p.range[1] === denNgay : !tuNgay && !denNgay))
      ?.value ?? 'custom'

  const columns: TableColumnsType<HoaDonTomTat> = [
    {
      title: 'Mã hóa đơn',
      dataIndex: 'maHoaDon',
      width: 115,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Thời gian',
      dataIndex: 'thoiDiemBan',
      width: 140,
      render: (v: string, r) => (
        <>
          <DateText instant={v} />
          {r.banOffline ? (
            <span title="Bán khi mất mạng — thời gian là lúc bán trên máy POS" style={{ marginLeft: 4 }}>
              <BrandTag tone="orange">Offline</BrandTag>
            </span>
          ) : null}
        </>
      ),
    },
    { title: 'Khách hàng', dataIndex: 'tenKhachHang', width: 110 },
    {
      title: 'Tổng tiền hàng',
      dataIndex: 'tongTienHang',
      align: 'right',
      width: 130,
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Giảm giá HĐ',
      dataIndex: 'giamGiaHoaDon',
      align: 'right',
      width: 110,
      render: (v: number) => (v ? <MoneyText value={v} /> : '—'),
    },
    {
      title: 'Khách trả',
      dataIndex: 'tongThanhToan',
      align: 'right',
      width: 130,
      render: (v: number) => (
        <strong>
          <MoneyText value={v} />
        </strong>
      ),
    },
    {
      title: 'Thanh toán',
      dataIndex: 'phuongThuc',
      width: 170,
      render: (v: PhuongThucThanhToan[]) => (
        <Space size={4} wrap>
          {v.map((p) => (
            <BrandTag key={p} tone="neutral">
              {PHUONG_THUC_LABEL[p]}
            </BrandTag>
          ))}
        </Space>
      ),
    },
    { title: 'Thu ngân', dataIndex: 'tenNguoiBan', width: 130, ellipsis: true },
    {
      title: 'Trạng thái',
      width: 150,
      render: (_: unknown, h) => (
        <Space size={4} wrap>
          {h.trangThai === 'HOAN_THANH' ? (
            <BrandTag tone="green">Hoàn thành</BrandTag>
          ) : (
            <BrandTag tone="red">Đã hủy</BrandTag>
          )}
          {h.coTraHang ? <BrandTag tone="orange">Có trả hàng</BrandTag> : null}
        </Space>
      ),
    },
  ]

  return (
    <ListPageLayout
      title="Hóa đơn"
      storageKey="hoa-don"
      filters={
        <>
          <FilterSection title="Thời gian">
            <Radio.Group
              aria-label="Lọc thời gian"
              value={preset}
              onChange={(e) => {
                const p = presets.find((x) => x.value === e.target.value)
                if (p) patch({ tuNgay: p.range?.[0], denNgay: p.range?.[1] })
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                ...presets.map((p) => ({ value: p.value, label: p.label })),
                { value: 'custom', label: 'Tùy chọn', disabled: true },
              ]}
            />
            <DatePicker.RangePicker
              size="small"
              format="DD/MM/YYYY"
              style={{ marginTop: 8, width: '100%' }}
              value={tuNgay && denNgay ? [dayjs(tuNgay), dayjs(denNgay)] : null}
              onChange={(r) =>
                patch({ tuNgay: r?.[0]?.format('YYYY-MM-DD'), denNgay: r?.[1]?.format('YYYY-MM-DD') })
              }
              aria-label="Khoảng ngày"
            />
          </FilterSection>
          <FilterSection title="Trạng thái">
            <Radio.Group
              aria-label="Lọc trạng thái hóa đơn"
              value={trangThai ?? ''}
              onChange={(e) => patch({ trangThai: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'HOAN_THANH', label: 'Hoàn thành' },
                { value: 'DA_HUY', label: 'Đã hủy' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Phương thức thanh toán">
            <Radio.Group
              aria-label="Lọc phương thức"
              value={phuongThuc ?? ''}
              onChange={(e) => patch({ phuongThuc: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                ...PHUONG_THUC_THANH_TOAN.map((p) => ({ value: p, label: PHUONG_THUC_LABEL[p] })),
              ]}
            />
          </FilterSection>
        </>
      }
      toolbar={
        <Input.Search
          key={q ?? ''}
          allowClear
          defaultValue={q}
          placeholder="Tìm theo mã hóa đơn"
          aria-label="Tìm hóa đơn"
          style={{ width: 260 }}
          onSearch={(v) => patch({ q: v.trim() || undefined })}
        />
      }
      summary={
        list.data ? (
          <SummaryBar
            items={[
              { label: 'Hóa đơn hoàn thành', value: list.data.meta.tongHop.soHoaDon },
              { label: 'Doanh thu (khách trả)', value: formatVnd(list.data.meta.tongHop.doanhThu) },
              { label: 'Tổng giảm giá', value: formatVnd(list.data.meta.tongHop.giamGia) },
            ]}
          />
        ) : null
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<HoaDonTomTat>
          className="rs-clickable-rows"
          rowKey="maHoaDon"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 1185 }}
          expandable={{
            expandedRowKeys: expanded,
            expandRowByClick: true,
            onExpand: (open, r) => setExpanded(open ? [r.maHoaDon] : []),
            expandedRowRender: (r) => <HoaDonDetail ma={r.maHoaDon} onPrint={setPrinting} />,
          }}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `${t} hóa đơn`,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState title="Chưa có hóa đơn nào trong khoảng lọc — bán hàng ở màn hình POS." />
            ),
          }}
        />
      )}
      <ReceiptModal
        hd={printing}
        title={printing ? `In lại ${printing.maHoaDon}` : undefined}
        onClose={() => setPrinting(null)}
      />
    </ListPageLayout>
  )
}
