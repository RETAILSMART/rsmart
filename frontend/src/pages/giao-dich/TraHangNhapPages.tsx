import { ArrowLeftOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Flex,
  Input,
  Radio,
  Result,
  Select,
  Skeleton,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import { type ReactNode, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  fetchAllLoHang,
  useCauHinh,
  useCreateTraHangNhap,
  usePhieuNhapList,
  useTraHangNhap,
  useTraHangNhapList,
} from '../../api/hooks.ts'
import type { DonViHienThi, LoHangListItem, SanPhamListItem, TraHangNhap } from '../../api/types.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { NccSelect } from '../../components/NccSelect.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { formatLocalDate } from '../../domain/date.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { lineAmount } from '../../domain/money.ts'
import { qtyError } from '../kho/docRules.ts'
import { TrangThaiPhieuTag } from '../kho/TrangThaiPhieuTag.tsx'
import { lineErrorsFromServer } from './purchaseLines.ts'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Line {
  maLoHang: string
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  hanSuDung: string | null
  soNgayCanhBaoHSD: number | null
  tonLo: string
  soLuong?: string
  donGiaTra?: number
}

const fromLot = (l: LoHangListItem): Line => ({
  maLoHang: l.maLoHang,
  maSKU: l.maSKU,
  tenSanPham: l.tenSanPham,
  donVi: l.donVi,
  hanSuDung: l.hanSuDung,
  soNgayCanhBaoHSD: l.soNgayCanhBaoHSD,
  tonLo: l.soLuongTon,
  donGiaTra: l.giaNhap,
})

function TraHangNhapView({ doc }: { doc: TraHangNhap }) {
  const withCost = doc.tongTien !== undefined
  return (
    <Card>
      <Descriptions
        size="small"
        column={{ xs: 1, md: 3 }}
        style={{ marginBottom: 12 }}
        items={[
          { label: 'Trạng thái', children: <TrangThaiPhieuTag trangThai={doc.trangThai} /> },
          { label: 'Nhà cung cấp', children: doc.tenNhaCungCap },
          { label: 'Thời gian', children: <DateText instant={doc.thoiDiem} /> },
          {
            label: 'Phiếu nhập gốc',
            children: doc.maPhieuNhapGoc ? (
              <Link to={`/giao-dich/nhap-hang/${doc.maPhieuNhapGoc}`} className="rs-mono">
                {doc.maPhieuNhapGoc}
              </Link>
            ) : (
              '—'
            ),
          },
          ...(withCost
            ? [
                { label: 'Tổng giá trị trả', children: <MoneyText value={doc.tongTien ?? 0} /> },
                { label: 'NCC hoàn tiền', children: <MoneyText value={doc.nccDaHoanTien ?? 0} /> },
                {
                  label: 'Trừ công nợ',
                  children: <MoneyText value={(doc.tongTien ?? 0) - (doc.nccDaHoanTien ?? 0)} />,
                },
              ]
            : []),
          { label: 'Người tạo', children: doc.nguoiTao },
          { label: 'Ghi chú', children: doc.ghiChu ?? '—', span: 'filled' },
        ]}
      />
      <Alert
        type="success"
        showIcon
        style={{ marginBottom: 12 }}
        title={`Đã trừ kho ${doc.chiTiet.length} lô (bút toán "Trả hàng nhập"); giá vốn bình quân giữ nguyên.`}
      />
      <Table
        rowKey="dong"
        size="small"
        dataSource={doc.chiTiet}
        pagination={false}
        columns={[
          {
            title: 'Hàng hóa',
            render: (_: unknown, l: TraHangNhap['chiTiet'][number]) => (
              <span>
                <span className="rs-mono">{l.maSKU}</span> {l.tenSanPham}
              </span>
            ),
          },
          {
            title: 'Lô',
            dataIndex: 'maLoHang',
            width: 140,
            render: (v: string) => <span className="rs-mono">{v}</span>,
          },
          {
            title: 'HSD',
            dataIndex: 'hanSuDung',
            width: 110,
            render: (v: string | null) => <DateText date={v} />,
          },
          {
            title: 'SL trả',
            width: 120,
            align: 'right',
            render: (_: unknown, l: TraHangNhap['chiTiet'][number]) => (
              <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />
            ),
          },
          ...(withCost
            ? [
                {
                  title: 'Đơn giá trả',
                  dataIndex: 'donGiaTra',
                  width: 120,
                  align: 'right' as const,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
                {
                  title: 'Thành tiền',
                  dataIndex: 'thanhTien',
                  width: 120,
                  align: 'right' as const,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
              ]
            : []),
        ]}
      />
    </Card>
  )
}

function TraHangNhapEditor() {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const cfg = useCauHinh().data
  const { can } = usePermissions()
  const create = useCreateTraHangNhap()
  const [maNhaCungCap, setNcc] = useState<string | undefined>()
  const [maPhieuNhapGoc, setGoc] = useState<string | undefined>()
  const goc = usePhieuNhapList({ pageSize: 50, currentItem: 0, maNhaCungCap, trangThai: 'HOAN_THANH' })
  const [lines, setLines] = useState<Line[]>([])
  const [hoan, setHoan] = useState(0)
  const [phuongThuc, setPhuongThuc] = useState<'TIEN_MAT' | 'CHUYEN_KHOAN'>('TIEN_MAT')
  const [ghiChu, setGhiChu] = useState('')
  const [loading, setLoading] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, Record<string, string>>>({})
  useUnsavedGuard(lines.length > 0 && !create.isPending)

  const addLots = (lots: LoHangListItem[]) => {
    const have = new Set(lines.map((l) => l.maLoHang))
    const fresh = lots.filter((l) => !have.has(l.maLoHang)).map(fromLot)
    setLines((p) => [...p, ...fresh])
    return fresh.length
  }
  const addProduct = async (sp: SanPhamListItem) => {
    if (!maNhaCungCap) return message.warning('Chọn nhà cung cấp trước')
    setLoading(true)
    try {
      const lots = await fetchAllLoHang({
        maSKU: sp.maSKU,
        maNhaCungCap,
        conTon: true,
        maChungTuNhap: maPhieuNhapGoc,
      })
      if (!lots.length)
        message.warning(
          `${sp.tenSanPham}: không còn lô nào nhập từ nhà cung cấp này${maPhieuNhapGoc ? ` theo phiếu ${maPhieuNhapGoc}` : ''}`,
        )
      else if (!addLots(lots)) message.info('Các lô này đã có trong phiếu')
    } catch (e) {
      message.error(errorText(e))
    } finally {
      setLoading(false)
    }
  }
  const addAllOfReceipt = async () => {
    if (!maNhaCungCap || !maPhieuNhapGoc) return
    setLoading(true)
    try {
      const n = addLots(await fetchAllLoHang({ maNhaCungCap, maChungTuNhap: maPhieuNhapGoc, conTon: true }))
      message.info(`Đã thêm ${n} lô còn tồn của phiếu ${maPhieuNhapGoc}`)
    } catch (e) {
      message.error(errorText(e))
    } finally {
      setLoading(false)
    }
  }
  const update = (ma: string, patch: Partial<Line>) => {
    setLines((p) => p.map((l) => (l.maLoHang === ma ? { ...l, ...patch } : l)))
    setServerErrors(({ [ma]: _d, ...rest }) => (void _d, rest))
  }
  const lineError = (l: Line) =>
    serverErrors[l.maLoHang]?.soLuongQuyDoi ??
    serverErrors[l.maLoHang]?.maLoHang ??
    qtyError(l.soLuong, l.donVi, { allowZero: false, max: l.tonLo, maxLabel: 'Lô chỉ còn' })
  const issues = lines.filter((l) => lineError(l) || l.donGiaTra == null)
  const tongTien = lines.reduce(
    (s, l) => (lineError(l) || l.donGiaTra == null ? s : s + lineAmount(l.soLuong as string, l.donGiaTra)),
    0,
  )

  const submit = () => {
    if (!maNhaCungCap) return message.warning('Chọn nhà cung cấp')
    if (!lines.length) return message.warning('Phiếu chưa có lô nào')
    if (issues.length) return message.error(`Còn ${issues.length} dòng chưa hợp lệ`)
    if (hoan > tongTien) return message.error('NCC hoàn nhiều hơn giá trị trả')
    modal.confirm({
      title: 'Hoàn thành trả hàng nhập?',
      content: (
        <span>
          Trừ kho {lines.length} lô, tổng giá trị <MoneyText value={tongTien} />: NCC hoàn ngay{' '}
          <MoneyText value={hoan} /> (vào quỹ chung), trừ công nợ <MoneyText value={tongTien - hoan} />. Không
          hoàn tác được.
        </span>
      ),
      okText: 'Trả hàng',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const saved = await create.mutateAsync({
            maNhaCungCap,
            maPhieuNhapGoc: maPhieuNhapGoc ?? null,
            chiTiet: lines.map((l) => ({
              maLoHang: l.maLoHang,
              soLuongQuyDoi: l.soLuong as string,
              donGiaTra: l.donGiaTra as number,
            })),
            nccDaHoanTien: hoan,
            phuongThucHoan: phuongThuc,
            ghiChu: ghiChu.trim() || null,
          })
          flushSync(() => setLines([]))
          message.success(`Đã trả hàng — phiếu ${saved.maTraHangNhap}`)
          navigate(`/giao-dich/tra-hang-nhap/${saved.maTraHangNhap}`, { replace: true })
        } catch (e) {
          if (e instanceof ApiError)
            setServerErrors(
              lineErrorsFromServer(
                e.fieldErrors,
                lines.map((l) => l.maLoHang),
              ).byLine,
            )
          message.error(errorText(e))
        }
      },
    })
  }

  const rules = cfg
    ? {
        soNgayCanhBaoHetHan: cfg.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: cfg.tonKho.soNgayNgungBanTruocHSD,
      }
    : undefined
  const columns: TableColumnsType<Line> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <div>
          <Typography.Text>{l.tenSanPham}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }} className="rs-mono">
            {l.maSKU}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Lô / HSD',
      width: 200,
      render: (_: unknown, l) => (
        <div>
          <span className="rs-mono">{l.maLoHang}</span>
          <div>
            {rules && l.hanSuDung ? (
              <ExpiryTag
                status={expiryStatus(l.hanSuDung, today, expiryRulesForSku(rules, l.soNgayCanhBaoHSD))}
                hsd={l.hanSuDung}
                today={today}
              />
            ) : null}{' '}
            <DateText date={l.hanSuDung} />
          </div>
        </div>
      ),
    },
    {
      title: 'Tồn lô',
      dataIndex: 'tonLo',
      width: 90,
      align: 'right',
      render: (v: string, l) => <QtyText value={v} unit={l.donVi.tenDonVi.toLowerCase()} />,
    },
    {
      title: 'SL trả',
      width: 130,
      render: (_: unknown, l) => {
        const err = l.soLuong !== undefined || serverErrors[l.maLoHang] ? lineError(l) : null
        return (
          <div>
            <QtyInput
              size="small"
              value={l.soLuong ?? null}
              onChange={(v) => update(l.maLoHang, { soLuong: v ?? undefined })}
              status={err ? 'error' : undefined}
              aria-label={`Số lượng trả lô ${l.maLoHang}`}
            />
            {err ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {err}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Đơn giá trả',
            width: 130,
            render: (_: unknown, l: Line) => (
              <MoneyInput
                size="small"
                value={l.donGiaTra ?? null}
                onChange={(v) => update(l.maLoHang, { donGiaTra: v ?? undefined })}
                aria-label={`Đơn giá trả lô ${l.maLoHang}`}
              />
            ),
          },
          {
            title: 'Thành tiền',
            width: 120,
            align: 'right' as const,
            render: (_: unknown, l: Line) =>
              lineError(l) || l.donGiaTra == null ? (
                '—'
              ) : (
                <MoneyText value={lineAmount(l.soLuong as string, l.donGiaTra)} />
              ),
          },
        ]
      : []),
    {
      title: '',
      width: 44,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Bỏ lô ${l.maLoHang}`}
          onClick={() => setLines((p) => p.filter((x) => x.maLoHang !== l.maLoHang))}
        />
      ),
    },
  ]
  return (
    <div className="rs-doc-layout">
      <Card>
        <Flex vertical gap={12}>
          <Flex gap={12} wrap>
            <div style={{ width: 320 }}>
              <NccSelect
                value={maNhaCungCap}
                allowInactive
                onChange={(v) => {
                  setNcc(v)
                  setGoc(undefined)
                  setLines([])
                }}
              />
            </div>
            <Select
              allowClear
              placeholder="Phiếu nhập gốc (tùy chọn)"
              style={{ width: 260 }}
              value={maPhieuNhapGoc}
              onChange={(v: string | undefined) => setGoc(v)}
              disabled={!maNhaCungCap}
              aria-label="Phiếu nhập gốc"
              options={(goc.data?.data ?? []).map((p) => ({
                value: p.maPhieuNhap,
                label: `${p.maPhieuNhap} · ${formatLocalDate(p.ngayNghiepVu)}${p.loaiPhieu === 'TON_DAU_KY' ? ' (tồn đầu kỳ)' : ''}`,
              }))}
            />
            {maPhieuNhapGoc ? (
              <Button onClick={() => void addAllOfReceipt()} loading={loading}>
                Thêm mọi lô còn tồn của phiếu
              </Button>
            ) : null}
          </Flex>
          <SanPhamPicker
            onPick={(sp) => void addProduct(sp)}
            placeholder="Thêm lô của một hàng: gõ tên, mã hoặc quét mã vạch"
          />
          <Table<Line>
            rowKey="maLoHang"
            size="small"
            columns={columns}
            dataSource={lines}
            loading={loading}
            tableLayout="fixed"
            scroll={{ x: 900 }}
            pagination={false}
            locale={{
              emptyText: (
                <EmptyState title="Chọn nhà cung cấp rồi thêm lô cần trả (chỉ lô nhập từ NCC đó)." />
              ),
            }}
          />
        </Flex>
      </Card>
      <Card title="Phiếu trả hàng nhập mới" className="rs-doc-summary">
        <Flex vertical gap={10}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Số lô', children: lines.length },
              ...(can('GIA_VON_XEM')
                ? [{ label: 'Tổng giá trị trả', children: <MoneyText value={tongTien} /> }]
                : []),
            ]}
          />
          <label>
            <Typography.Text>NCC hoàn tiền ngay (vào quỹ chung)</Typography.Text>
            <MoneyInput
              value={hoan}
              onChange={(v) => setHoan(v ?? 0)}
              max={tongTien}
              aria-label="Nhà cung cấp hoàn tiền"
              status={hoan > tongTien ? 'error' : undefined}
            />
          </label>
          <Radio.Group
            value={phuongThuc}
            onChange={(e) => setPhuongThuc(e.target.value as 'TIEN_MAT' | 'CHUYEN_KHOAN')}
            disabled={!hoan}
            options={[
              { value: 'TIEN_MAT', label: 'Tiền mặt' },
              { value: 'CHUYEN_KHOAN', label: 'Chuyển khoản' },
            ]}
          />
          <Flex justify="space-between">
            <Typography.Text>Trừ vào công nợ NCC</Typography.Text>
            <MoneyText value={Math.max(0, tongTien - hoan)} />
          </Flex>
          <Input.TextArea
            value={ghiChu}
            onChange={(e) => setGhiChu(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Lý do trả (hàng lỗi, cận date…)"
            aria-label="Ghi chú phiếu trả hàng nhập"
          />
          <CtaButton onClick={submit} loading={create.isPending} disabled={!lines.length}>
            Hoàn thành — trả hàng
          </CtaButton>
        </Flex>
      </Card>
    </div>
  )
}

/** /giao-dich/tra-hang-nhap/tao-moi và /giao-dich/tra-hang-nhap/:ma */
export function TraHangNhapEditorPage() {
  const { ma } = useParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = useTraHangNhap(isNew ? undefined : ma)
  const navigate = useNavigate()
  let body: ReactNode
  if (isNew) body = <TraHangNhapEditor />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError)
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy phiếu" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  else body = <TraHangNhapView doc={q.data} />
  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/giao-dich/tra-hang-nhap">Trả hàng nhập</Link> },
          { title: isNew ? 'Tạo phiếu' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/giao-dich/tra-hang-nhap')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Trả hàng cho nhà cung cấp' : `Phiếu trả hàng nhập ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}

/** /giao-dich/tra-hang-nhap — plan.md 2.14 */
export function TraHangNhapListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const maNhaCungCap = params.get('ncc') || undefined
  const q = params.get('q')?.trim() || undefined
  const list = useTraHangNhapList({ pageSize: 20, currentItem: (page - 1) * 20, maNhaCungCap, q })
  const { can } = usePermissions()
  const columns: TableColumnsType<TraHangNhap> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maTraHangNhap',
      width: 110,
      render: (v: string) => (
        <Link to={`/giao-dich/tra-hang-nhap/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
          {v}
        </Link>
      ),
    },
    {
      title: 'Thời gian',
      dataIndex: 'thoiDiem',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    { title: 'Nhà cung cấp', dataIndex: 'tenNhaCungCap', ellipsis: true },
    { title: 'Số lô', width: 80, align: 'right', render: (_: unknown, r) => r.chiTiet.length },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị trả',
            dataIndex: 'tongTien',
            width: 120,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
          {
            title: 'NCC hoàn',
            dataIndex: 'nccDaHoanTien',
            width: 110,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    { title: 'Ghi chú', dataIndex: 'ghiChu', ellipsis: true, render: (v: string | null) => v ?? '' },
  ]
  return (
    <ListPageLayout
      title="Trả hàng nhập"
      storageKey="tra-hang-nhap"
      filters={
        <FilterSection title="Nhà cung cấp">
          <NccSelect value={maNhaCungCap} onChange={(v) => patch({ ncc: v })} allowInactive />
        </FilterSection>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã phiếu"
            aria-label="Tìm phiếu trả hàng nhập"
            style={{ width: 220 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/giao-dich/tra-hang-nhap/tao-moi')}
          >
            Trả hàng nhập
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<TraHangNhap>
          className="rs-clickable-rows"
          rowKey="maTraHangNhap"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 850 }}
          onRow={(r) => ({ onClick: () => navigate(`/giao-dich/tra-hang-nhap/${r.maTraHangNhap}`) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Chưa có phiếu trả hàng nhập nào." />,
          }}
        />
      )}
    </ListPageLayout>
  )
}
