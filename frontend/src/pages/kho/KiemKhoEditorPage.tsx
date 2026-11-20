import {
  AppstoreAddOutlined,
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  FormOutlined,
  StopOutlined,
} from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Flex,
  Input,
  Modal,
  Result,
  Skeleton,
  Space,
  Switch,
  Table,
  type TableColumnsType,
  TreeSelect,
  Typography,
} from 'antd'
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  fetchAllLoHang,
  useCauHinh,
  useDanhMucList,
  useHuyPhieuKiemKho,
  usePhieuKiemKho,
  useSavePhieuKiemKho,
} from '../../api/hooks.ts'
import type { DonViHienThi, LoHangListItem, PhieuKiemKho, SanPhamListItem } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { compareDecimal, isZeroDecimal, subDecimal, sumDecimal } from '../../domain/decimal.ts'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { lineAmount } from '../../domain/money.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { qtyError } from './docRules.ts'
import { TrangThaiPhieuTag } from './TrangThaiPhieuTag.tsx'

interface Line {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: string | null
  soNgayCanhBaoHSD: number | null
  soLuongNhap: string
  tonHeThong: string
  tonThucTe?: string
  giaVon?: number | null
}

const fromLot = (l: LoHangListItem): Line => ({
  maSKU: l.maSKU,
  tenSanPham: l.tenSanPham,
  donVi: l.donVi,
  maLoHang: l.maLoHang,
  hanSuDung: l.hanSuDung,
  soNgayCanhBaoHSD: l.soNgayCanhBaoHSD,
  soLuongNhap: l.soLuongNhap,
  tonHeThong: l.soLuongTon,
  giaVon: l.giaVonBinhQuan,
})

/** Lỗi số đếm đã nhập (dòng chưa đếm không phải lỗi khi lưu tạm — DMC-01; cân bằng mới bắt buộc đếm hết). */
const countError = (l: Line) => (l.tonThucTe ? qtyError(l.tonThucTe, l.donVi, { allowZero: true }) : null)

/** Phần đếm vượt số đã nhập của lô → thành lô mới (phiếu nhập kiểm kê thừa) khi cân bằng — DMC-02. */
const overflowOf = (l: Line) =>
  l.tonThucTe && !countError(l) && compareDecimal(l.tonThucTe, l.soLuongNhap) > 0
    ? subDecimal(l.tonThucTe, l.soLuongNhap)
    : null

/** Tải lô theo danh sách SKU (API nhận tối đa 100 mã mỗi lần). */
async function lotsForSkus(skus: string[], conTon: boolean): Promise<LoHangListItem[]> {
  const out: LoHangListItem[] = []
  for (let i = 0; i < skus.length; i += 100) {
    out.push(
      ...(await fetchAllLoHang({ maSKU: skus.slice(i, i + 100).join(','), conTon: conTon || undefined })),
    )
  }
  return out
}

/** Xem phiếu đã cân bằng / đã hủy (chỉ đọc). */
function KiemKhoView({ doc }: { doc: PhieuKiemKho }) {
  const { can } = usePermissions()
  const columns: TableColumnsType<PhieuKiemKho['chiTiet'][number]> = [
    {
      title: 'Mã hàng',
      dataIndex: 'maSKU',
      width: 105,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    { title: 'Tên hàng', dataIndex: 'tenSanPham' },
    {
      title: 'Lô',
      dataIndex: 'maLoHang',
      width: 160,
      render: (v: string, l) => (
        <div>
          <span className="rs-mono">{v}</span>
          {l.maLoHangThua ? (
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
              Lô thừa <span className="rs-mono">{l.maLoHangThua}</span>
            </Typography.Text>
          ) : null}
        </div>
      ),
    },
    { title: 'HSD', dataIndex: 'hanSuDung', width: 110, render: (v: string | null) => <DateText date={v} /> },
    {
      title: 'Tồn hệ thống',
      dataIndex: 'tonHeThong',
      align: 'right',
      width: 120,
      render: (v: string) => <QtyText value={v} />,
    },
    {
      title: 'Thực tế',
      dataIndex: 'tonThucTe',
      align: 'right',
      width: 100,
      render: (v: string | null) =>
        v === null ? <Typography.Text type="secondary">Chưa đếm</Typography.Text> : <QtyText value={v} />,
    },
    {
      title: 'Lệch',
      dataIndex: 'chenhLech',
      align: 'right',
      width: 90,
      render: (v: string | null) => <Variance value={v} />,
    },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị lệch',
            dataIndex: 'giaTriChenhLech',
            align: 'right' as const,
            width: 130,
            render: (v: number | null | undefined) => (v == null ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
  ]
  return (
    <Card>
      <Descriptions
        size="small"
        column={{ xs: 1, md: 3 }}
        items={[
          { label: 'Trạng thái', children: <TrangThaiPhieuTag trangThai={doc.trangThai} /> },
          { label: 'Thời gian tạo', children: <DateText instant={doc.thoiDiemTao} /> },
          { label: 'Cân bằng lúc', children: <DateText instant={doc.thoiDiemCanBang} /> },
          { label: 'Lệch tăng', children: <QtyText value={doc.tongChenhLechTang} /> },
          { label: 'Lệch giảm', children: <QtyText value={doc.tongChenhLechGiam} /> },
          ...(doc.tongGiaTriChenhLech === undefined
            ? []
            : [{ label: 'Giá trị lệch', children: <MoneyText value={doc.tongGiaTriChenhLech} /> }]),
          { label: 'Người tạo', children: doc.nguoiTao },
          { label: 'Ghi chú', children: doc.ghiChu ?? '—', span: 2 },
        ]}
        style={{ marginBottom: 16 }}
      />
      {doc.trangThai === 'DA_CAN_BANG' ? (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Đã cân bằng kho: ${doc.soDongLech} dòng lệch được ghi vào thẻ kho (loại "Kiểm kho", chứng từ ${doc.maPhieuKiemKho}${doc.maPhieuNhapThua ? ` và ${doc.maPhieuNhapThua}` : ''}).`}
          description={
            doc.maPhieuNhapThua ? (
              <span>
                Phần đếm vượt số đã nhập của lô được ghi thành lô mới (cùng HSD, giá vốn không đổi) qua phiếu
                nhập kiểm kê thừa{' '}
                <Link to={`/giao-dich/nhap-hang/${doc.maPhieuNhapThua}`} className="rs-mono">
                  {doc.maPhieuNhapThua}
                </Link>
                .
              </span>
            ) : undefined
          }
        />
      ) : null}
      <Table
        rowKey="maLoHang"
        size="small"
        columns={columns}
        dataSource={doc.chiTiet}
        scroll={{ x: 900 }}
        pagination={doc.chiTiet.length > 50 ? { pageSize: 50 } : false}
      />
    </Card>
  )
}

function Variance({ value }: { value: string | null }) {
  if (value === null) return <Typography.Text type="secondary">—</Typography.Text>
  const sign = compareDecimal(value, '0')
  return (
    <span
      className="rs-num"
      style={{
        color: sign > 0 ? BRAND.green : sign < 0 ? BRAND.red : undefined,
        fontWeight: sign ? 600 : 400,
      }}
    >
      {sign > 0 ? '+' : ''}
      {formatQuantity(value)}
    </span>
  )
}

/** Lập / sửa phiếu kiểm kho (phiếu tạm) và cân bằng kho. */
function KiemKhoEditor({ doc }: { doc?: PhieuKiemKho }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const cauHinh = useCauHinh()
  const danhMuc = useDanhMucList()
  const { can } = usePermissions()
  const save = useSavePhieuKiemKho()
  const cancel = useHuyPhieuKiemKho()
  const [lines, setLines] = useState<Line[]>([])
  const [loadingLines, setLoadingLines] = useState(Boolean(doc))
  const [ghiChu, setGhiChu] = useState(doc?.ghiChu ?? '')
  const [dirty, setDirty] = useState(false)
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [filter, setFilter] = useState('')
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [showMissing, setShowMissing] = useState(false)
  const [catOpen, setCatOpen] = useState(false)
  const [cat, setCat] = useState<string>()
  const [adding, setAdding] = useState(false)
  useUnsavedGuard(dirty && !save.isPending)

  // Phiếu tạm đã lưu: lấy lại tồn hệ thống HIỆN TẠI của từng lô (hệ thống tính lại khi cân bằng)
  useEffect(() => {
    if (!doc) return
    let alive = true
    void lotsForSkus([...new Set(doc.chiTiet.map((l) => l.maSKU))], false)
      .then((lots) => {
        if (!alive) return
        const byLot = new Map(lots.map((l) => [l.maLoHang, l]))
        setLines(
          doc.chiTiet.flatMap((l) => {
            const lot = byLot.get(l.maLoHang)
            return lot ? [{ ...fromLot(lot), tonThucTe: l.tonThucTe ?? undefined }] : []
          }),
        )
      })
      .finally(() => alive && setLoadingLines(false))
    return () => {
      alive = false
    }
  }, [doc])

  const addLots = (lots: LoHangListItem[]) => {
    const existing = new Set(lines.map((l) => l.maLoHang))
    const fresh = lots.filter((l) => !existing.has(l.maLoHang)).map(fromLot)
    if (fresh.length) {
      setLines((prev) => [...prev, ...fresh])
      setDirty(true)
    }
    return { added: fresh.length, skipped: lots.length - fresh.length }
  }

  const addProduct = async (sp: SanPhamListItem) => {
    setAdding(true)
    try {
      const lots = await lotsForSkus([sp.maSKU], true)
      if (!lots.length) {
        message.warning(`${sp.tenSanPham}: không có lô nào còn tồn để kiểm`)
        return
      }
      const r = addLots(lots)
      if (!r.added) message.info(`${sp.tenSanPham} đã có trong phiếu`)
    } finally {
      setAdding(false)
    }
  }

  const addCategory = async () => {
    if (!cat) return
    setAdding(true)
    try {
      const lots = await fetchAllLoHang({ maDanhMuc: cat, conTon: true })
      const r = addLots(lots)
      message.success(`Đã thêm ${r.added} lô${r.skipped ? ` (bỏ qua ${r.skipped} lô đã có)` : ''}`)
      setCatOpen(false)
      setCat(undefined)
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e))
    } finally {
      setAdding(false)
    }
  }

  const setCount = (maLoHang: string, value: string | undefined) => {
    setLines((prev) =>
      prev.map((l) => (l.maLoHang === maLoHang ? { ...l, tonThucTe: value ?? undefined } : l)),
    )
    setServerErrors((prev) => {
      const { [maLoHang]: _removed, ...rest } = prev
      void _removed
      return rest
    })
    setDirty(true)
  }

  const fillUncounted = () => {
    const n = lines.filter((l) => !l.tonThucTe).length
    setLines((prev) => prev.map((l) => (l.tonThucTe ? l : { ...l, tonThucTe: l.tonHeThong })))
    setDirty(true)
    message.info(`Đã điền tồn hệ thống cho ${n} dòng chưa đếm`)
  }

  // Lỗi chặn lưu = lỗi máy chủ / số đếm sai. "Chưa đếm" chỉ đánh dấu sau khi bấm cân bằng (lưu tạm vẫn được — DMC-01)
  const blockingError = (l: Line) => serverErrors[l.maLoHang] ?? countError(l)
  const errorOf = (l: Line) => blockingError(l) ?? (showMissing && !l.tonThucTe ? 'Chưa đếm' : null)
  const counted = lines.filter((l) => l.tonThucTe)
  const uncounted = lines.filter((l) => !l.tonThucTe)
  const overflowLines = lines.filter((l) => overflowOf(l))
  const variances = counted
    .filter((l) => !countError(l))
    .map((l) => subDecimal(l.tonThucTe as string, l.tonHeThong))
  const up = sumDecimal(variances.filter((v) => compareDecimal(v, '0') > 0))
  const down = sumDecimal(variances.filter((v) => compareDecimal(v, '0') < 0).map((v) => subDecimal('0', v)))
  const value = counted
    .filter((l) => !countError(l) && l.giaVon != null)
    .reduce((s, l) => s + lineAmount(subDecimal(l.tonThucTe as string, l.tonHeThong), l.giaVon as number), 0)
  const issues = lines.filter((l) => blockingError(l))
  const lineVariance = (l: Line) =>
    l.tonThucTe && !countError(l) ? subDecimal(l.tonThucTe, l.tonHeThong) : null
  const visible = lines.filter((l) => {
    if (onlyIssues && !errorOf(l) && (lineVariance(l) === null || isZeroDecimal(lineVariance(l) as string)))
      return false
    if (!filter) return true
    const f = filter.toLowerCase()
    return (
      l.tenSanPham.toLowerCase().includes(f) ||
      l.maSKU.toLowerCase().includes(f) ||
      l.maLoHang.toLowerCase().includes(f)
    )
  })

  const submit = async (canBang: boolean) => {
    if (!lines.length) return message.warning('Phiếu chưa có dòng nào')
    if (issues.length) {
      setOnlyIssues(true)
      return message.error(`Còn ${issues.length} dòng sai số đếm`)
    }
    if (canBang && uncounted.length) {
      setShowMissing(true)
      setOnlyIssues(true)
      return message.error(
        `Còn ${uncounted.length} dòng chưa đếm — nhập số đếm hoặc bấm "Điền tồn hệ thống cho dòng chưa đếm" trước khi cân bằng`,
      )
    }
    const run = async () => {
      try {
        const saved = await save.mutateAsync({
          ma: doc?.maPhieuKiemKho,
          body: {
            chiTiet: lines.map((l) => ({
              maSKU: l.maSKU,
              maLoHang: l.maLoHang,
              tonThucTe: l.tonThucTe ?? null,
            })),
            ghiChu: ghiChu.trim() || null,
            canBang,
          },
        })
        flushSync(() => setDirty(false)) // chốt "đã lưu" trước khi chuyển trang để bộ chặn rời trang không hỏi nhầm
        message.success(
          canBang
            ? `Đã cân bằng kho — phiếu ${saved.maPhieuKiemKho}`
            : `Đã lưu phiếu tạm ${saved.maPhieuKiemKho}`,
        )
        navigate(`/hang-hoa/kiem-kho/${saved.maPhieuKiemKho}`, { replace: true })
      } catch (e) {
        if (e instanceof ApiError && Object.keys(e.fieldErrors).length) {
          const byLot: Record<string, string> = {}
          for (const [path, msg] of Object.entries(e.fieldErrors)) {
            const i = Number(/^chiTiet\.(\d+)\./.exec(path)?.[1])
            const lot = lines[i]?.maLoHang
            if (lot) byLot[lot] = msg
          }
          setServerErrors(byLot)
          setOnlyIssues(true)
        }
        message.error(e instanceof Error ? e.message : String(e))
      }
    }
    if (!canBang) return run()
    modal.confirm({
      title: 'Cân bằng kho?',
      content: (
        <span>
          {variances.filter((v) => !isZeroDecimal(v)).length} dòng lệch sẽ được ghi vào thẻ kho và cập nhật
          tồn kho ngay. Lệch tăng <strong>{formatQuantity(up)}</strong>, lệch giảm{' '}
          <strong>{formatQuantity(down)}</strong>
          {can('GIA_VON_XEM') ? <> — giá trị {<MoneyText value={value} />}</> : null}.
          {overflowLines.length ? (
            <>
              {' '}
              {overflowLines.length} dòng đếm vượt số đã nhập của lô: phần vượt được ghi thành lô mới (cùng
              HSD, giá vốn không đổi) bằng một phiếu nhập kiểm kê thừa.
            </>
          ) : null}{' '}
          Không hoàn tác được.
        </span>
      ),
      okText: 'Cân bằng kho',
      cancelText: 'Xem lại',
      onOk: run,
    })
  }

  const cancelDoc = () => {
    if (!doc) return
    modal.confirm({
      title: `Hủy phiếu ${doc.maPhieuKiemKho}?`,
      content: 'Phiếu tạm bị hủy sẽ không còn sửa được. Tồn kho không thay đổi.',
      okText: 'Hủy phiếu',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: async () => {
        await cancel.mutateAsync(doc.maPhieuKiemKho)
        setDirty(false)
        message.success(`Đã hủy phiếu ${doc.maPhieuKiemKho}`)
      },
    })
  }

  const rules = cauHinh.data
    ? {
        soNgayCanhBaoHetHan: cauHinh.data.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: cauHinh.data.tonKho.soNgayNgungBanTruocHSD,
      }
    : undefined
  const tree = useMemo(() => {
    const list = danhMuc.data ?? []
    const build = (parent: string | null): Array<Record<string, unknown>> =>
      list
        .filter((d) => d.maDanhMucCha === parent)
        .map((d) => ({
          value: d.maDanhMuc,
          title: `${d.tenDanhMuc} (${d.soSanPham})`,
          children: build(d.maDanhMuc),
        }))
    return build(null)
  }, [danhMuc.data])

  const columns: TableColumnsType<Line> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <div>
          <Typography.Text>{l.tenSanPham}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            <span className="rs-mono">{l.maSKU}</span> · {l.donVi.tenDonVi}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Lô / HSD',
      width: 210,
      render: (_: unknown, l) => (
        <div>
          <span className="rs-mono">{l.maLoHang}</span>
          <div>
            {rules && l.hanSuDung ? (
              <Space size={6}>
                <ExpiryTag
                  status={expiryStatus(l.hanSuDung, today, expiryRulesForSku(rules, l.soNgayCanhBaoHSD))}
                  hsd={l.hanSuDung}
                  today={today}
                />
                <DateText date={l.hanSuDung} />
              </Space>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Không theo dõi HSD
              </Typography.Text>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Tồn hệ thống',
      dataIndex: 'tonHeThong',
      align: 'right',
      width: 115,
      render: (v: string) => <QtyText value={v} />,
    },
    {
      title: 'Thực tế',
      width: 150,
      render: (_: unknown, l) => {
        const err = errorOf(l)
        return (
          <div>
            <QtyInput
              size="small"
              value={l.tonThucTe ?? null}
              onChange={(v) => setCount(l.maLoHang, v ?? undefined)}
              status={err ? 'error' : undefined}
              placeholder="Số đếm"
              aria-label={`Số đếm thực tế lô ${l.maLoHang}`}
              keyboard={false}
              onKeyDown={moveBetweenCounts}
            />
            {err ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {err}
              </Typography.Text>
            ) : overflowOf(l) ? (
              <Typography.Text type="warning" style={{ display: 'block', fontSize: 12 }}>
                Vượt số đã nhập ({formatQuantity(l.soLuongNhap)}) — thừa{' '}
                {formatQuantity(overflowOf(l) as string)} thành lô mới khi cân bằng
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Lệch',
      width: 90,
      align: 'right',
      render: (_: unknown, l) => <Variance value={lineVariance(l)} />,
    },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị lệch',
            width: 125,
            align: 'right' as const,
            render: (_: unknown, l: Line) => {
              const v = lineVariance(l)
              return v === null || l.giaVon == null ? '—' : <MoneyText value={lineAmount(v, l.giaVon)} />
            },
          },
        ]
      : []),
    {
      title: '',
      width: 48,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Bỏ lô ${l.maLoHang}`}
          onClick={() => {
            setLines((prev) => prev.filter((x) => x.maLoHang !== l.maLoHang))
            setDirty(true)
          }}
        />
      ),
    },
  ]

  return (
    <div className="rs-doc-layout">
      <Card>
        <Flex vertical gap={12}>
          <Flex gap={8} wrap>
            <div style={{ flex: 1, minWidth: 280 }}>
              <SanPhamPicker onPick={(sp) => void addProduct(sp)} autoFocus={!doc} />
            </div>
            <Button icon={<AppstoreAddOutlined />} onClick={() => setCatOpen(true)} loading={adding}>
              Thêm theo nhóm hàng
            </Button>
          </Flex>
          <Flex gap={12} wrap align="center" justify="space-between">
            <Space wrap>
              <Input.Search
                allowClear
                size="small"
                placeholder="Lọc dòng trong phiếu"
                aria-label="Lọc dòng trong phiếu"
                onChange={(e) => setFilter(e.target.value.trim())}
                style={{ width: 220 }}
              />
              <Space size={6}>
                <Switch
                  size="small"
                  checked={onlyIssues}
                  onChange={setOnlyIssues}
                  aria-label="Chỉ dòng lệch hoặc lỗi"
                />
                <Typography.Text>Chỉ dòng lệch / lỗi</Typography.Text>
              </Space>
            </Space>
            <Button
              size="small"
              icon={<FormOutlined />}
              disabled={!lines.some((l) => !l.tonThucTe)}
              onClick={fillUncounted}
            >
              Điền tồn hệ thống cho dòng chưa đếm
            </Button>
          </Flex>
          <Table<Line>
            rowKey="maLoHang"
            size="small"
            columns={columns}
            dataSource={visible}
            loading={loadingLines || adding}
            tableLayout="fixed"
            scroll={{ x: 900 }}
            pagination={visible.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
            locale={{
              emptyText: loadingLines ? (
                ' '
              ) : (
                <EmptyState title="Chưa có hàng nào — tìm/quét mã vạch hoặc thêm theo nhóm hàng. Mỗi lô còn tồn là một dòng." />
              ),
            }}
          />
        </Flex>
      </Card>

      <Card
        title={doc ? `Phiếu ${doc.maPhieuKiemKho}` : 'Phiếu kiểm kho mới'}
        extra={doc ? <TrangThaiPhieuTag trangThai={doc.trangThai} /> : null}
        className="rs-doc-summary"
      >
        <Flex vertical gap={12}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Số dòng (lô)', children: lines.length },
              { label: 'Đã đếm', children: `${counted.length}/${lines.length}` },
              { label: 'Lệch tăng', children: <QtyText value={up} /> },
              { label: 'Lệch giảm', children: <QtyText value={down} /> },
              ...(can('GIA_VON_XEM')
                ? [{ label: 'Giá trị lệch', children: <MoneyText value={value} /> }]
                : []),
            ]}
          />
          <Input.TextArea
            value={ghiChu}
            onChange={(e) => (setGhiChu(e.target.value), setDirty(true))}
            placeholder="Ghi chú (khu vực kiểm, người đếm…)"
            rows={3}
            maxLength={500}
            aria-label="Ghi chú phiếu kiểm kho"
          />
          <Alert
            type="info"
            showIcon
            title="Tồn hệ thống được tính lại tại lúc cân bằng. Lưu tạm được khi còn dòng chưa đếm; cân bằng thì phải đếm hết. Đếm vượt số đã nhập của lô thì phần vượt thành lô mới (phiếu nhập kiểm kê thừa)."
          />
          <Button
            icon={<CheckOutlined />}
            onClick={() => void submit(false)}
            loading={save.isPending}
            disabled={!lines.length}
          >
            Lưu tạm
          </Button>
          <CtaButton onClick={() => void submit(true)} loading={save.isPending} disabled={!lines.length}>
            Hoàn thành — cân bằng kho
          </CtaButton>
          {doc ? (
            <Button danger icon={<StopOutlined />} onClick={cancelDoc} loading={cancel.isPending}>
              Hủy phiếu
            </Button>
          ) : null}
        </Flex>
      </Card>

      <Modal
        open={catOpen}
        title="Thêm mọi lô còn tồn của một nhóm hàng"
        okText="Thêm"
        cancelText="Đóng"
        onOk={() => void addCategory()}
        okButtonProps={{ disabled: !cat, loading: adding }}
        onCancel={() => setCatOpen(false)}
      >
        <TreeSelect
          value={cat}
          onChange={setCat}
          treeData={tree}
          showSearch={{ treeNodeFilterProp: 'title' }}
          placeholder="Chọn nhóm hàng (gồm cả nhóm con)"
          style={{ width: '100%' }}
          aria-label="Nhóm hàng cần kiểm"
        />
      </Modal>
    </div>
  )
}

/** /hang-hoa/kiem-kho/tao-moi và /hang-hoa/kiem-kho/:ma */

/**
 * FB-17: đếm nhanh bằng bàn phím — Enter / ↓ sang ô "Thực tế" của dòng kế tiếp, ↑ về dòng trước.
 * (Tắt tăng/giảm số bằng phím mũi tên của ô số để phím mũi tên dùng cho di chuyển.)
 */
function moveBetweenCounts(e: KeyboardEvent<HTMLInputElement>) {
  const step = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
  if (!step || e.nativeEvent.isComposing) return
  const table = e.currentTarget.closest('table')
  if (!table) return
  const inputs = [...table.querySelectorAll<HTMLInputElement>('input[aria-label^="Số đếm thực tế lô "]')]
  const next = inputs[inputs.indexOf(e.currentTarget) + step]
  e.preventDefault()
  if (next) {
    next.focus()
    next.select()
  }
}

export function KiemKhoEditorPage() {
  const { ma } = useParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = usePhieuKiemKho(isNew ? undefined : ma)
  const navigate = useNavigate()
  let body: ReactNode
  if (isNew) body = <KiemKhoEditor />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError) {
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy phiếu kiểm kho" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  } else
    body =
      q.data.trangThai === 'PHIEU_TAM' ? (
        <KiemKhoEditor key={q.data.maPhieuKiemKho + q.data.thoiDiemTao} doc={q.data} />
      ) : (
        <KiemKhoView doc={q.data} />
      )

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/hang-hoa/kiem-kho">Kiểm kho</Link> },
          { title: isNew ? 'Tạo phiếu' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/hang-hoa/kiem-kho')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Tạo phiếu kiểm kho' : `Phiếu kiểm kho ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}
