import { ArrowLeftOutlined, PlusOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Flex,
  Input,
  Result,
  Select,
  Skeleton,
  Switch,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import { type ReactNode, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useCaHienTai, useCreateTraHang, useHoaDon, useTraHang, useTraHangList } from '../../api/hooks.ts'
import {
  type HoaDon,
  PHUONG_THUC_THANH_TOAN,
  type PhuongThucThanhToan,
  type TraHang,
} from '../../api/types.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { QueryError } from '../../components/QueryError.tsx'
import { formatInstant } from '../../domain/date.ts'
import { compareDecimal, isDecimalString, isPositiveDecimal, subDecimal } from '../../domain/decimal.ts'
import { InvoiceError, refundAmount } from '../../domain/invoice.ts'
import { formatVnd } from '../../domain/money.ts'

function TraHangLines({ t }: { t: TraHang }) {
  return (
    <Table
      size="small"
      rowKey="dong"
      pagination={false}
      dataSource={t.chiTiet}
      columns={[
        {
          title: 'Hàng hóa',
          render: (_: unknown, l) => (
            <span>
              {l.tenSanPham}{' '}
              <Typography.Text type="secondary" className="rs-mono">
                {l.maSKU}
              </Typography.Text>
            </span>
          ),
        },
        {
          title: 'SL trả',
          align: 'right',
          width: 110,
          render: (_: unknown, l) => <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />,
        },
        {
          title: 'Tiền hoàn',
          dataIndex: 'thanhTienHoan',
          align: 'right',
          width: 120,
          render: (v: number) => <MoneyText value={v} />,
        },
        {
          title: 'Kho',
          width: 150,
          render: (_: unknown, l) =>
            l.nhapLaiKho ? (
              <BrandTag tone="green">Nhập lại kho</BrandTag>
            ) : (
              <BrandTag tone="neutral">Hàng hỏng — không nhập</BrandTag>
            ),
        },
        {
          title: 'Lô',
          width: 200,
          render: (_: unknown, l) =>
            l.lo.map((x) => (
              <div key={x.maLoHang} className="rs-mono" style={{ fontSize: 12 }}>
                {x.maLoHang} × {x.soLuongQuyDoi}
              </div>
            )),
        },
      ]}
    />
  )
}

/** Giao dịch → Trả hàng: danh sách phiếu. */
export function TraHangListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const q = params.get('q')?.trim() || undefined
  const list = useTraHangList({ pageSize: 20, currentItem: (page - 1) * 20, q })
  const columns: TableColumnsType<TraHang> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maTraHang',
      width: 110,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Thời gian',
      dataIndex: 'thoiDiem',
      width: 140,
      render: (v: string) => <DateText instant={v} />,
    },
    {
      title: 'Hóa đơn gốc',
      dataIndex: 'maHoaDonGoc',
      width: 120,
      render: (v: string | null) => <span className="rs-mono">{v ?? '—'}</span>,
    },
    { title: 'Số dòng', width: 80, align: 'right', render: (_: unknown, t) => t.chiTiet.length },
    {
      title: 'Tiền hoàn',
      dataIndex: 'tongTienHoan',
      width: 130,
      align: 'right',
      render: (v: number) => (
        <strong>
          <MoneyText value={v} />
        </strong>
      ),
    },
    {
      title: 'Hoàn bằng',
      dataIndex: 'phuongThucHoan',
      width: 120,
      render: (v: PhuongThucThanhToan) => PHUONG_THUC_LABEL[v],
    },
    { title: 'Người tạo', dataIndex: 'tenNguoiTao', width: 140 },
    { title: 'Ghi chú', dataIndex: 'ghiChu', ellipsis: true, render: (v: string | null) => v ?? '' },
  ]
  return (
    <ListPageLayout
      title="Trả hàng"
      storageKey="tra-hang"
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Mã phiếu trả hoặc mã hóa đơn"
            aria-label="Tìm phiếu trả"
            style={{ width: 260 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/giao-dich/tra-hang/tao-moi')}
          >
            Trả hàng
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<TraHang>
          className="rs-clickable-rows"
          rowKey="maTraHang"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 1000 }}
          expandable={{ expandRowByClick: true, expandedRowRender: (t) => <TraHangLines t={t} /> }}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{ emptyText: list.isPending ? ' ' : <EmptyState title="Chưa có phiếu trả hàng nào." /> }}
        />
      )}
    </ListPageLayout>
  )
}

interface ReturnRow {
  dong: number
  soLuong?: string
  nhapLaiKho: boolean
}

function TraHangForm({ hd }: { hd: HoaDon }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const create = useCreateTraHang()
  const ca = useCaHienTai()
  const [rows, setRows] = useState<Record<number, ReturnRow>>({})
  const [pt, setPt] = useState<PhuongThucThanhToan>('TIEN_MAT')
  const [ghiChu, setGhiChu] = useState('')
  const [key] = useState(() => crypto.randomUUID())
  const dirty = Object.values(rows).some((r) => r.soLuong)
  useUnsavedGuard(dirty && !create.isPending)

  const preview = hd.chiTiet.map((l) => {
    const r = rows[l.dong]
    const conLai = subDecimal(l.soLuong, l.soLuongDaTra)
    if (!r?.soLuong) return { dong: l.dong, conLai, tien: 0, error: null as string | null }
    if (!isDecimalString(r.soLuong) || !isPositiveDecimal(r.soLuong))
      return { dong: l.dong, conLai, tien: 0, error: 'Số lượng > 0' }
    try {
      return {
        dong: l.dong,
        conLai,
        tien: refundAmount({
          thucTra: l.thanhTien - l.giamGiaHoaDonPhanBo,
          soLuongMua: l.soLuong,
          soLuongDaTra: l.soLuongDaTra,
          daHoan: l.daHoan,
          soLuongTra: r.soLuong,
        }),
        error: null,
      }
    } catch (e) {
      return { dong: l.dong, conLai, tien: 0, error: e instanceof InvoiceError ? e.message : 'Không hợp lệ' }
    }
  })
  const total = preview.reduce((s, p) => s + p.tien, 0)
  const hasError = preview.some((p) => p.error)
  const selected = Object.values(rows).filter((r) => r.soLuong)

  const submit = () =>
    modal.confirm({
      title: `Hoàn ${formatVnd(total)} cho khách?`,
      content: `Trả ${selected.length} dòng của ${hd.maHoaDon}, hoàn bằng ${PHUONG_THUC_LABEL[pt].toLowerCase()}. Hàng nhập lại kho được cộng vào đúng lô đã bán.`,
      okText: 'Hoàn tiền',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const t = await create.mutateAsync({
            idempotencyKey: key,
            maHoaDonGoc: hd.maHoaDon,
            chiTiet: selected.map((r) => ({
              dong: r.dong,
              soLuong: r.soLuong as string,
              nhapLaiKho: r.nhapLaiKho,
            })),
            phuongThucHoan: pt,
            ghiChu: ghiChu.trim() || null,
          })
          flushSync(() => setRows({}))
          message.success(`Đã tạo phiếu ${t.maTraHang} — hoàn ${formatVnd(t.tongTienHoan)}`)
          navigate(`/giao-dich/tra-hang/${t.maTraHang}`, { replace: true })
        } catch (e) {
          message.error(e instanceof ApiError ? e.message : String(e))
        }
      },
    })

  const columns: TableColumnsType<HoaDon['chiTiet'][number]> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <span>
          {l.tenSanPham}{' '}
          <Typography.Text type="secondary" className="rs-mono">
            {l.maSKU}
          </Typography.Text>
        </span>
      ),
    },
    {
      title: 'Đã mua',
      width: 100,
      align: 'right',
      render: (_: unknown, l) => <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />,
    },
    {
      title: 'Khách đã trả',
      width: 120,
      align: 'right',
      render: (_: unknown, l) => <MoneyText value={l.thanhTien - l.giamGiaHoaDonPhanBo} />,
    },
    {
      title: 'Đã trả lại',
      width: 90,
      align: 'right',
      render: (_: unknown, l) =>
        isPositiveDecimal(l.soLuongDaTra) ? <QtyText value={l.soLuongDaTra} /> : '—',
    },
    {
      title: 'SL trả',
      width: 140,
      render: (_: unknown, l) => {
        const p = preview.find((x) => x.dong === l.dong)
        if (p && compareDecimal(p.conLai, '0') <= 0)
          return <Typography.Text type="secondary">Đã trả hết</Typography.Text>
        return (
          <div>
            <QtyInput
              size="small"
              value={rows[l.dong]?.soLuong ?? null}
              placeholder={`Tối đa ${p?.conLai}`}
              onChange={(v) =>
                setRows((prev) => ({
                  ...prev,
                  [l.dong]: {
                    dong: l.dong,
                    soLuong: v ?? undefined,
                    nhapLaiKho: prev[l.dong]?.nhapLaiKho ?? true,
                  },
                }))
              }
              status={p?.error ? 'error' : undefined}
              aria-label={`Số lượng trả dòng ${l.dong}`}
            />
            {p?.error ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {p.error}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Nhập lại kho',
      width: 110,
      render: (_: unknown, l) => (
        <Switch
          size="small"
          checked={rows[l.dong]?.nhapLaiKho ?? true}
          onChange={(c) =>
            setRows((prev) => ({
              ...prev,
              [l.dong]: { dong: l.dong, soLuong: prev[l.dong]?.soLuong, nhapLaiKho: c },
            }))
          }
          aria-label={`Nhập lại kho dòng ${l.dong}`}
        />
      ),
    },
    {
      title: 'Hoàn dự kiến',
      width: 120,
      align: 'right',
      render: (_: unknown, l) => <MoneyText value={preview.find((x) => x.dong === l.dong)?.tien ?? 0} />,
    },
  ]

  return (
    <div className="rs-doc-layout">
      <Card
        title={`Hóa đơn ${hd.maHoaDon} · ${formatInstant(hd.thoiDiemBan)} · khách trả ${formatVnd(hd.tongThanhToan)}`}
      >
        {hd.trangThai !== 'HOAN_THANH' ? (
          <Alert type="error" showIcon title="Hóa đơn đã hủy — không trả hàng được" />
        ) : (
          <Table
            rowKey="dong"
            size="small"
            pagination={false}
            columns={columns}
            dataSource={hd.chiTiet}
            scroll={{ x: 900 }}
          />
        )}
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
          Hoàn theo số tiền khách thực trả của dòng (đã trừ giảm giá dòng và phần giảm giá hóa đơn phân bổ).
          Trả nốt phần còn lại thì hoàn đúng phần dư.
        </Typography.Text>
      </Card>
      <Card title="Hoàn tiền" className="rs-doc-summary">
        <Flex vertical gap={12}>
          {!ca.data && !ca.isPending ? (
            <Alert
              type="warning"
              showIcon
              title="Chưa mở ca"
              description={<Link to="/ban-hang">Mở ca ở màn hình bán hàng</Link>}
            />
          ) : null}
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Số dòng trả', children: selected.length },
              {
                label: 'Tổng hoàn',
                children: (
                  <strong>
                    <MoneyText value={total} />
                  </strong>
                ),
              },
            ]}
          />
          <div>
            <Typography.Text>Hoàn bằng</Typography.Text>
            <Select<PhuongThucThanhToan>
              value={pt}
              onChange={setPt}
              style={{ width: '100%' }}
              options={PHUONG_THUC_THANH_TOAN.map((p) => ({ value: p, label: PHUONG_THUC_LABEL[p] }))}
              aria-label="Phương thức hoàn tiền"
            />
          </div>
          <Input.TextArea
            rows={2}
            value={ghiChu}
            onChange={(e) => setGhiChu(e.target.value)}
            placeholder="Lý do trả (tùy chọn)"
            maxLength={300}
            aria-label="Ghi chú trả hàng"
          />
          <CtaButton
            size="large"
            disabled={!selected.length || hasError || total < 0 || !ca.data || hd.trangThai !== 'HOAN_THANH'}
            loading={create.isPending}
            onClick={submit}
          >
            Hoàn tiền {total ? formatVnd(total) : ''}
          </CtaButton>
        </Flex>
      </Card>
    </div>
  )
}

/** /giao-dich/tra-hang/tao-moi?hoaDon=HD… và /giao-dich/tra-hang/:ma */
export function TraHangEditorPage() {
  const { ma } = useParams()
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const isNew = !ma || ma === 'tao-moi'
  const maHoaDon = search.get('hoaDon')?.trim().toUpperCase() || undefined
  const hd = useHoaDon(isNew ? maHoaDon : undefined)
  const t = useTraHang(isNew ? undefined : ma)
  let body: ReactNode
  if (isNew) {
    body = (
      <Flex vertical gap={12}>
        <Card>
          <Input.Search
            defaultValue={maHoaDon}
            enterButton="Tìm hóa đơn"
            placeholder="Nhập mã hóa đơn gốc (VD HD000001)"
            aria-label="Mã hóa đơn gốc"
            style={{ maxWidth: 420 }}
            onSearch={(v) => setSearch(v.trim() ? { hoaDon: v.trim().toUpperCase() } : {}, { replace: true })}
          />
        </Card>
        {!maHoaDon ? null : hd.isPending ? (
          <Skeleton active />
        ) : hd.isError ? (
          hd.error instanceof ApiError && hd.error.status === 404 ? (
            <Result status="404" title="Không tìm thấy hóa đơn" subTitle={hd.error.message} />
          ) : (
            <QueryError error={hd.error} onRetry={() => void hd.refetch()} />
          )
        ) : (
          <TraHangForm key={hd.data.maHoaDon} hd={hd.data} />
        )}
      </Flex>
    )
  } else if (t.isPending) body = <Skeleton active />
  else if (t.isError) body = <QueryError error={t.error} onRetry={() => void t.refetch()} />
  else {
    body = (
      <Card>
        <Descriptions
          size="small"
          column={{ xs: 1, md: 3 }}
          style={{ marginBottom: 12 }}
          items={[
            { label: 'Hóa đơn gốc', children: <span className="rs-mono">{t.data.maHoaDonGoc}</span> },
            { label: 'Thời gian', children: <DateText instant={t.data.thoiDiem} /> },
            { label: 'Người tạo', children: t.data.tenNguoiTao },
            { label: 'Tổng hoàn', children: <MoneyText value={t.data.tongTienHoan} /> },
            { label: 'Hoàn bằng', children: PHUONG_THUC_LABEL[t.data.phuongThucHoan] },
            { label: 'Ghi chú', children: t.data.ghiChu ?? '—' },
          ]}
        />
        <TraHangLines t={t.data} />
      </Card>
    )
  }
  return (
    <div style={{ maxWidth: 1500, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/giao-dich/tra-hang">Trả hàng</Link> },
          { title: isNew ? 'Tạo phiếu' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/giao-dich/tra-hang')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Khách trả hàng' : `Phiếu trả hàng ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}
