import {
  ArrowLeftOutlined,
  DeleteOutlined,
  ImportOutlined,
  PlusOutlined,
  SendOutlined,
  StopOutlined,
} from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Flex,
  Input,
  Progress,
  Radio,
  Result,
  Skeleton,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { type ReactNode, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  fetchSanPhamList,
  useDatHangNhap,
  useDatHangNhapAction,
  useDatHangNhapList,
  useNccSanPham,
  useSaveDatHangNhap,
} from '../../api/hooks.ts'
import type { DatHangNhap, DatHangNhapTomTat, DonViHienThi, SanPhamListItem } from '../../api/types.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { NccSelect } from '../../components/NccSelect.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { addDays } from '../../domain/date.ts'
import { lineAmount } from '../../domain/money.ts'
import { qtyError } from '../kho/docRules.ts'
import { TrangThaiPhieuTag } from '../kho/TrangThaiPhieuTag.tsx'
import {
  type UnitOption,
  heSoOf,
  lineErrorsFromServer,
  suggestedPrice,
  unitOptions,
  unitRule,
} from './purchaseLines.ts'
import { UnitSelect } from './UnitSelect.tsx'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const TRANG_THAI = ['NHAP', 'DA_GUI', 'NHAN_MOT_PHAN', 'HOAN_THANH', 'DA_HUY'] as const

interface Line {
  key: string
  maSKU: string
  tenSanPham: string
  donViCoBan: DonViHienThi
  units: UnitOption[]
  coTheBan: string
  maDonVi: string
  soLuong?: string
  donGiaDuKien?: number
}

function DatHangNhapView({ doc }: { doc: DatHangNhap }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const action = useDatHangNhapAction()
  const withCost = doc.tongTienDuKien !== undefined
  const run = async (a: 'huy' | 'ket-thuc', lyDo?: string) => {
    try {
      await action.mutateAsync({ ma: doc.maDatHangNhap, action: a, lyDo })
      message.success(
        a === 'huy' ? `Đã hủy đơn ${doc.maDatHangNhap}` : `Đã kết thúc đơn ${doc.maDatHangNhap}`,
      )
    } catch (e) {
      message.error(errorText(e))
    }
  }
  const askCancel = () => {
    let lyDo = ''
    modal.confirm({
      title: `Hủy đơn ${doc.maDatHangNhap}?`,
      content: (
        <Input.TextArea
          rows={2}
          placeholder="Lý do (bắt buộc)"
          onChange={(e) => (lyDo = e.target.value)}
          autoFocus
        />
      ),
      okText: 'Hủy đơn',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: () => (lyDo.trim() ? run('huy', lyDo) : Promise.reject(message.warning('Nhập lý do hủy'))),
    })
  }
  return (
    <Card>
      <Descriptions
        size="small"
        column={{ xs: 1, md: 3 }}
        style={{ marginBottom: 12 }}
        items={[
          { label: 'Trạng thái', children: <TrangThaiPhieuTag trangThai={doc.trangThai} /> },
          { label: 'Nhà cung cấp', children: doc.tenNhaCungCap },
          { label: 'Nguồn', children: doc.nguonDeXuat === 'AI-04' ? 'Đề xuất AI-04 (đã duyệt)' : 'Thủ công' },
          { label: 'Ngày đặt', children: <DateText instant={doc.ngayDatHang} /> },
          { label: 'Dự kiến giao', children: <DateText date={doc.ngayDuKienGiao} /> },
          ...(withCost
            ? [{ label: 'Tổng dự kiến', children: <MoneyText value={doc.tongTienDuKien ?? 0} /> }]
            : []),
          {
            label: 'Phiếu nhập',
            span: 'filled',
            children: doc.phieuNhap.length
              ? doc.phieuNhap.map((p) => (
                  <Link
                    key={p.maPhieuNhap}
                    to={`/giao-dich/nhap-hang/${p.maPhieuNhap}`}
                    className="rs-mono"
                    style={{ marginRight: 8 }}
                  >
                    {p.maPhieuNhap}
                  </Link>
                ))
              : 'Chưa nhận hàng',
          },
          { label: 'Ghi chú', children: doc.ghiChu ?? '—', span: 'filled' },
        ]}
      />
      <Table
        rowKey="dong"
        size="small"
        dataSource={doc.chiTiet}
        pagination={false}
        scroll={{ x: 800 }}
        columns={[
          {
            title: 'Hàng hóa',
            render: (_: unknown, l: DatHangNhap['chiTiet'][number]) => (
              <span>
                <span className="rs-mono">{l.maSKU}</span> {l.tenSanPham}
              </span>
            ),
          },
          {
            title: 'Đặt',
            width: 140,
            align: 'right',
            render: (_: unknown, l: DatHangNhap['chiTiet'][number]) => (
              <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />
            ),
          },
          ...(withCost
            ? [
                {
                  title: 'Đơn giá dự kiến',
                  dataIndex: 'donGiaDuKien',
                  width: 130,
                  align: 'right' as const,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
              ]
            : []),
          {
            title: 'Đã nhận',
            width: 220,
            render: (_: unknown, l: DatHangNhap['chiTiet'][number]) => {
              const pct = Math.min(
                100,
                Math.round((Number(l.soLuongQuyDoiDaNhan) / Number(l.soLuongQuyDoi)) * 100),
              )
              return (
                <Flex align="center" gap={8}>
                  <Progress percent={pct} size="small" style={{ width: 90, margin: 0 }} showInfo={false} />
                  <QtyText value={l.soLuongQuyDoiDaNhan} /> /{' '}
                  <QtyText value={l.soLuongQuyDoi} unit={l.donViCoBan.tenDonVi.toLowerCase()} />
                </Flex>
              )
            },
          },
        ]}
      />
      <Flex gap={8} wrap style={{ marginTop: 12 }}>
        {['DA_GUI', 'NHAN_MOT_PHAN'].includes(doc.trangThai) && can('NHAP_HANG') ? (
          <CtaButton
            icon={<ImportOutlined />}
            onClick={() => navigate(`/giao-dich/nhap-hang/tao-moi?tuDon=${doc.maDatHangNhap}`)}
          >
            Nhập hàng từ đơn này
          </CtaButton>
        ) : null}
        {doc.trangThai === 'NHAN_MOT_PHAN' ? (
          <Button
            loading={action.isPending}
            onClick={() =>
              modal.confirm({
                title: 'Kết thúc đơn?',
                content: 'Phần còn thiếu sẽ không về nữa và được bỏ khỏi "hàng chờ nhập".',
                okText: 'Kết thúc',
                cancelText: 'Không',
                onOk: () => run('ket-thuc'),
              })
            }
          >
            Kết thúc đơn
          </Button>
        ) : null}
        {doc.trangThai === 'DA_GUI' ? (
          <Button danger icon={<StopOutlined />} loading={action.isPending} onClick={askCancel}>
            Hủy đơn
          </Button>
        ) : null}
      </Flex>
    </Card>
  )
}

function DatHangNhapEditor({ doc }: { doc?: DatHangNhap }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const save = useSaveDatHangNhap()
  const action = useDatHangNhapAction()
  const [maNhaCungCap, setNcc] = useState<string | undefined>(doc?.maNhaCungCap)
  const ncsp = useNccSanPham(maNhaCungCap)
  const [ngayDuKienGiao, setNgay] = useState<string | null>(doc?.ngayDuKienGiao ?? null)
  const [lines, setLines] = useState<Line[]>(() =>
    (doc?.chiTiet ?? []).map((l) => ({
      key: crypto.randomUUID(),
      maSKU: l.maSKU,
      tenSanPham: l.tenSanPham,
      donViCoBan: l.donViCoBan,
      units: [{ maDonVi: l.maDonVi, tenDonVi: l.tenDonVi, heSoQuyDoi: l.heSoQuyDoi }],
      coTheBan: '',
      maDonVi: l.maDonVi,
      soLuong: l.soLuong,
      donGiaDuKien: l.donGiaDuKien,
    })),
  )
  const [ghiChu, setGhiChu] = useState(doc?.ghiChu ?? '')
  const [dirty, setDirty] = useState(false)
  const [adding, setAdding] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, Record<string, string>>>({})
  useUnsavedGuard(dirty && !save.isPending)
  const touch = () => setDirty(true)

  // Gợi ý ngày giao theo lead time dài nhất của NCC
  useEffect(() => {
    if (ngayDuKienGiao || !ncsp.data?.length) return
    const lt = Math.max(...ncsp.data.map((r) => r.leadTimeNgay ?? 0))
    if (lt > 0) setNgay(addDays(today, lt))
  }, [ncsp.data, ngayDuKienGiao, today])

  const price = (maSKU: string, heSo: string) =>
    suggestedPrice(ncsp.data?.find((r) => r.maSKU === maSKU)?.giaNhapGanNhat, heSo)
  const fromProduct = (sp: SanPhamListItem): Line => {
    const row = ncsp.data?.find((r) => r.maSKU === sp.maSKU)
    const units = unitOptions(sp)
    const maDonVi = row && units.some((u) => u.maDonVi === row.maDonViNhap) ? row.maDonViNhap : sp.maDonVi
    return {
      key: crypto.randomUUID(),
      maSKU: sp.maSKU,
      tenSanPham: sp.tenSanPham,
      donViCoBan: sp.donVi,
      units,
      coTheBan: sp.soLuongCoTheBan,
      maDonVi,
      donGiaDuKien: price(sp.maSKU, heSoOf(units, maDonVi)),
    }
  }
  const add = (sps: SanPhamListItem[]) => {
    const have = new Set(lines.map((l) => l.maSKU))
    const fresh = sps.filter((s) => !have.has(s.maSKU)).map(fromProduct)
    if (fresh.length) {
      setLines((p) => [...p, ...fresh])
      touch()
    }
    return fresh.length
  }
  const addOutOfStock = async () => {
    if (!maNhaCungCap) return message.warning('Chọn nhà cung cấp trước')
    setAdding(true)
    try {
      const r = await fetchSanPhamList({
        maNhaCungCap,
        tonKho: 'HET_HANG',
        dangKinhDoanh: true,
        pageSize: 100,
        currentItem: 0,
      })
      const n = add(r.data)
      message.info(
        n
          ? `Đã thêm ${n} mặt hàng đang hết hàng của NCC này — nhập số lượng đặt`
          : 'NCC này không có mặt hàng nào đang hết hàng (hoặc đã có trong đơn)',
      )
    } catch (e) {
      message.error(errorText(e))
    } finally {
      setAdding(false)
    }
  }
  const update = (key: string, patch: Partial<Line>) => {
    setLines((p) => p.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    setServerErrors(({ [key]: _d, ...rest }) => (void _d, rest))
    touch()
  }
  const lineError = (l: Line) =>
    serverErrors[l.key]?.soLuong ??
    qtyError(l.soLuong, unitRule(l.donViCoBan, l.units, l.maDonVi), { allowZero: false })
  const issues = lines.filter((l) => lineError(l) || l.donGiaDuKien == null)
  const total = lines.reduce(
    (s, l) =>
      lineError(l) || l.donGiaDuKien == null ? s : s + lineAmount(l.soLuong as string, l.donGiaDuKien),
    0,
  )

  const submit = async (trangThai: 'NHAP' | 'DA_GUI') => {
    if (!maNhaCungCap) return message.warning('Chọn nhà cung cấp')
    if (!lines.length) return message.warning('Đơn chưa có hàng')
    if (issues.length) return message.error(`Còn ${issues.length} dòng chưa hợp lệ`)
    const run = async () => {
      try {
        const saved = await save.mutateAsync({
          ma: doc?.maDatHangNhap,
          body: {
            maNhaCungCap,
            ngayDuKienGiao,
            chiTiet: lines.map((l) => ({
              maSKU: l.maSKU,
              maDonVi: l.maDonVi,
              soLuong: l.soLuong as string,
              donGiaDuKien: l.donGiaDuKien as number,
            })),
            ghiChu: ghiChu.trim() || null,
            trangThai,
          },
        })
        flushSync(() => setDirty(false))
        message.success(
          trangThai === 'DA_GUI' ? `Đã gửi đơn ${saved.maDatHangNhap}` : `Đã lưu nháp ${saved.maDatHangNhap}`,
        )
        navigate(`/giao-dich/dat-hang-nhap/${saved.maDatHangNhap}`, { replace: true })
      } catch (e) {
        if (e instanceof ApiError)
          setServerErrors(
            lineErrorsFromServer(
              e.fieldErrors,
              lines.map((l) => l.key),
            ).byLine,
          )
        message.error(errorText(e))
      }
    }
    if (trangThai === 'NHAP') return run()
    modal.confirm({
      title: 'Gửi đơn cho nhà cung cấp?',
      content:
        'Số lượng đặt được cộng vào "hàng chờ nhập" của từng mặt hàng. Sau khi gửi không sửa được (hủy và lập đơn mới).',
      okText: 'Gửi đơn',
      cancelText: 'Xem lại',
      onOk: run,
    })
  }

  const columns: TableColumnsType<Line> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <div>
          <Typography.Text>{l.tenSanPham}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            <span className="rs-mono">{l.maSKU}</span>
            {l.coTheBan ? (
              <>
                {' '}
                · có thể bán <QtyText value={l.coTheBan} /> {l.donViCoBan.tenDonVi.toLowerCase()}
              </>
            ) : null}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Đơn vị',
      width: 130,
      render: (_: unknown, l) => (
        <UnitSelect
          units={l.units}
          value={l.maDonVi}
          label={`Đơn vị ${l.tenSanPham}`}
          onChange={(maDonVi) =>
            update(l.key, {
              maDonVi,
              donGiaDuKien: price(l.maSKU, heSoOf(l.units, maDonVi)) ?? l.donGiaDuKien,
            })
          }
        />
      ),
    },
    {
      title: 'Số lượng đặt',
      width: 140,
      render: (_: unknown, l) => {
        const err = l.soLuong !== undefined || serverErrors[l.key] ? lineError(l) : null
        return (
          <div>
            <QtyInput
              size="small"
              value={l.soLuong ?? null}
              onChange={(v) => update(l.key, { soLuong: v ?? undefined })}
              status={err ? 'error' : undefined}
              aria-label={`Số lượng đặt ${l.tenSanPham}`}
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
    {
      title: 'Đơn giá dự kiến',
      width: 140,
      render: (_: unknown, l) => (
        <MoneyInput
          size="small"
          value={l.donGiaDuKien ?? null}
          onChange={(v) => update(l.key, { donGiaDuKien: v ?? undefined })}
          aria-label={`Đơn giá dự kiến ${l.tenSanPham}`}
          status={l.donGiaDuKien == null ? 'error' : undefined}
        />
      ),
    },
    {
      title: 'Thành tiền',
      width: 120,
      align: 'right',
      render: (_: unknown, l) =>
        lineError(l) || l.donGiaDuKien == null ? (
          '—'
        ) : (
          <MoneyText value={lineAmount(l.soLuong as string, l.donGiaDuKien)} />
        ),
    },
    {
      title: '',
      width: 44,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Bỏ ${l.tenSanPham}`}
          onClick={() => (setLines((p) => p.filter((x) => x.key !== l.key)), touch())}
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
              <NccSelect value={maNhaCungCap} onChange={(v) => (setNcc(v), touch())} />
            </div>
            <DatePicker
              format="DD/MM/YYYY"
              placeholder="Ngày dự kiến giao"
              value={ngayDuKienGiao ? dayjs(ngayDuKienGiao) : null}
              onChange={(d) => (setNgay(d ? d.format('YYYY-MM-DD') : null), touch())}
              disabledDate={(d) => d.format('YYYY-MM-DD') < today}
              aria-label="Ngày dự kiến giao"
            />
          </Flex>
          <Flex gap={8} wrap>
            <div style={{ flex: 1, minWidth: 280 }}>
              <SanPhamPicker onPick={(sp) => add([sp]) || message.info(`${sp.tenSanPham} đã có trong đơn`)} />
            </div>
            <Button onClick={() => void addOutOfStock()} loading={adding} disabled={!maNhaCungCap}>
              Thêm hàng đang hết của NCC này
            </Button>
          </Flex>
          <Table<Line>
            rowKey="key"
            size="small"
            columns={columns}
            dataSource={lines}
            tableLayout="fixed"
            scroll={{ x: 900 }}
            pagination={false}
            locale={{ emptyText: <EmptyState title="Chưa có hàng trong đơn." /> }}
          />
          <Alert
            type="info"
            showIcon
            title="Đề xuất số lượng nhập từ AI-04 (duyệt đề xuất → tạo đơn nháp) có ở màn hình AI → Đề xuất nhập hàng (Sprint UI-4)."
          />
        </Flex>
      </Card>
      <Card
        title={doc ? `Đơn ${doc.maDatHangNhap}` : 'Đơn đặt hàng mới'}
        extra={doc ? <TrangThaiPhieuTag trangThai={doc.trangThai} /> : null}
        className="rs-doc-summary"
      >
        <Flex vertical gap={10}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Số dòng', children: lines.length },
              { label: 'Tổng dự kiến', children: <MoneyText value={total} /> },
            ]}
          />
          <Input.TextArea
            value={ghiChu}
            onChange={(e) => (setGhiChu(e.target.value), touch())}
            rows={3}
            maxLength={500}
            placeholder="Ghi chú cho NCC"
            aria-label="Ghi chú đơn đặt hàng"
          />
          <Button onClick={() => void submit('NHAP')} loading={save.isPending} disabled={!lines.length}>
            Lưu nháp
          </Button>
          <CtaButton
            icon={<SendOutlined />}
            onClick={() => void submit('DA_GUI')}
            loading={save.isPending}
            disabled={!lines.length}
          >
            Gửi nhà cung cấp
          </CtaButton>
          {doc ? (
            <Button
              danger
              icon={<StopOutlined />}
              loading={action.isPending}
              onClick={() =>
                modal.confirm({
                  title: `Hủy đơn nháp ${doc.maDatHangNhap}?`,
                  okText: 'Hủy đơn',
                  okButtonProps: { danger: true },
                  cancelText: 'Không',
                  onOk: async () => {
                    await action.mutateAsync({ ma: doc.maDatHangNhap, action: 'huy', lyDo: 'Hủy đơn nháp' })
                    setDirty(false)
                  },
                })
              }
            >
              Hủy đơn
            </Button>
          ) : null}
        </Flex>
      </Card>
    </div>
  )
}

/** /giao-dich/dat-hang-nhap/tao-moi và /giao-dich/dat-hang-nhap/:ma */
export function DatHangNhapEditorPage() {
  const { ma } = useParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = useDatHangNhap(isNew ? undefined : ma)
  const navigate = useNavigate()
  let body: ReactNode
  if (isNew) body = <DatHangNhapEditor />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError)
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy đơn đặt hàng" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  else
    body =
      q.data.trangThai === 'NHAP' ? (
        <DatHangNhapEditor key={q.data.maDatHangNhap} doc={q.data} />
      ) : (
        <DatHangNhapView doc={q.data} />
      )
  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/giao-dich/dat-hang-nhap">Đặt hàng nhập</Link> },
          { title: isNew ? 'Tạo đơn' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/giao-dich/dat-hang-nhap')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Tạo đơn đặt hàng nhập' : `Đơn đặt hàng ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}

/** /giao-dich/dat-hang-nhap — plan.md 2.12 */
export function DatHangNhapListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const maNhaCungCap = params.get('ncc') || undefined
  const q = params.get('q')?.trim() || undefined
  const list = useDatHangNhapList({ pageSize: 20, currentItem: (page - 1) * 20, trangThai, maNhaCungCap, q })
  const { can } = usePermissions()
  const columns: TableColumnsType<DatHangNhapTomTat> = [
    {
      title: 'Mã đơn',
      dataIndex: 'maDatHangNhap',
      width: 110,
      render: (v: string) => (
        <Link to={`/giao-dich/dat-hang-nhap/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
          {v}
        </Link>
      ),
    },
    {
      title: 'Ngày đặt',
      dataIndex: 'ngayDatHang',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    { title: 'Nhà cung cấp', dataIndex: 'tenNhaCungCap', ellipsis: true },
    {
      title: 'Dự kiến giao',
      dataIndex: 'ngayDuKienGiao',
      width: 120,
      render: (v: string | null) => <DateText date={v} />,
    },
    { title: 'Số dòng', dataIndex: 'soDong', width: 80, align: 'right' },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Tổng dự kiến',
            dataIndex: 'tongTienDuKien',
            width: 130,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    {
      title: 'Trạng thái',
      dataIndex: 'trangThai',
      width: 140,
      render: (v: string) => <TrangThaiPhieuTag trangThai={v} />,
    },
  ]
  return (
    <ListPageLayout
      title="Đặt hàng nhập"
      storageKey="dat-hang-nhap"
      filters={
        <>
          <FilterSection title="Trạng thái">
            <Radio.Group
              aria-label="Lọc trạng thái đơn"
              value={trangThai ?? ''}
              onChange={(e) => patch({ trangThai: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'NHAP', label: 'Nháp' },
                { value: 'DA_GUI', label: 'Đã gửi NCC' },
                { value: 'NHAN_MOT_PHAN', label: 'Nhận một phần' },
                { value: 'HOAN_THANH', label: 'Hoàn thành' },
                { value: 'DA_HUY', label: 'Đã hủy' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Nhà cung cấp">
            <NccSelect value={maNhaCungCap} onChange={(v) => patch({ ncc: v })} allowInactive />
          </FilterSection>
        </>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã đơn"
            aria-label="Tìm đơn đặt hàng"
            style={{ width: 220 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/giao-dich/dat-hang-nhap/tao-moi')}
          >
            Đặt hàng
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<DatHangNhapTomTat>
          className="rs-clickable-rows"
          rowKey="maDatHangNhap"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 900 }}
          onRow={(r) => ({ onClick: () => navigate(`/giao-dich/dat-hang-nhap/${r.maDatHangNhap}`) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState
                title="Chưa có đơn đặt hàng nhập nào."
                action={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => navigate('/giao-dich/dat-hang-nhap/tao-moi')}
                  >
                    Tạo đơn đặt hàng
                  </Button>
                }
              />
            ),
          }}
        />
      )}
    </ListPageLayout>
  )
}
