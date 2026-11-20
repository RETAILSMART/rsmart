import { CheckOutlined, CloseOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  Flex,
  Input,
  Modal,
  Segmented,
  Select,
  Skeleton,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useAiDeXuatNhap, useDuyetDeXuatNhap, useTuChoiDeXuat } from '../../api/hooks.ts'
import type { AiDeXuatNhap, DuyetNhapKetQua } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { isDecimalString } from '../../domain/decimal.ts'
import { formatVnd, lineAmount } from '../../domain/money.ts'
import { matchesQuery } from '../../domain/text.ts'
import { AiEnvelopeBanner, CheDoNgamBanner, ChungTuTaoLink, PhanHoiTag } from './AiShared.tsx'
import {
  CHINH_SACH_NHAP,
  LEAD_TIME_STATUS,
  NGUON_ABC_XYZ,
  TRANG_THAI_NHAP,
  UU_TIEN_NHAP,
  pct,
} from './aiLabels.ts'
import { canAct, qtyError } from './aiRules.ts'

const CHE_DO = ['can-nhap', 'da-xu-ly', 'tat-ca'] as const
const UU_TIEN = Object.keys(UU_TIEN_NHAP) as AiDeXuatNhap['priority'][]
const parsePriorities = (raw: string) =>
  raw.split(',').filter((p): p is AiDeXuatNhap['priority'] => (UU_TIEN as string[]).includes(p))
const n1 = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })

export function DeXuatNhapPage() {
  const { message, modal } = App.useApp()
  const { can } = usePermissions()
  const [params, patch] = useSearchParamState()
  const cheDo = enumParam(params, 'cheDo', CHE_DO) ?? 'can-nhap'
  const qText = params.get('q') ?? ''
  // FB-08: lọc theo mức ưu tiên (nhiều mức, lưu trên URL: ?uuTien=URGENT_REORDER,REORDER_NOW)
  const uuTien = parsePriorities(params.get('uuTien') ?? '')
  const q = useAiDeXuatNhap(cheDo)
  // S6: chạy ngầm → không duyệt / từ chối được
  const canApprove = can('AI_DUYET') && q.data?.meta.cheDo?.cheDo !== 'NGAM'
  const approve = useDuyetDeXuatNhap()
  const reject = useTuChoiDeXuat()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<string[]>([])
  const [rejectOpen, setRejectOpen] = useState(false)
  const [lyDo, setLyDo] = useState('')
  const [result, setResult] = useState<DuyetNhapKetQua | null>(null)
  const [serverErrors, setServerErrors] = useState<string[]>([])

  const envelope = q.data?.meta.envelope
  // Không bọc useMemo: lọc vài trăm dòng mỗi lần vẽ là rẻ, và React Compiler tự ghi nhớ
  const levels = new Set<string>(uuTien)
  const groups = (q.data?.data ?? [])
    .map((g) => ({
      ...g,
      records: g.records.filter(
        (r) =>
          (!levels.size || levels.has(r.priority)) &&
          (!qText || matchesQuery(`${r.maSKU ?? ''} ${r.maBanGhi} ${r.tenSanPham}`, qText)),
      ),
    }))
    .filter((g) => g.records.length)
  const priorityCounts = new Map<string, number>()
  for (const g of q.data?.data ?? [])
    for (const r of g.records) priorityCounts.set(r.priority, (priorityCounts.get(r.priority) ?? 0) + 1)
  const byKey = new Map(groups.flatMap((g) => g.records.map((r) => [r.maBanGhi, r] as const)))
  const sel = selected.filter((k) => byKey.has(k) && canAct(byKey.get(k) as AiDeXuatNhap))
  const qtyOf = (r: AiDeXuatNhap) => edits[r.maBanGhi] ?? r.recommendedOrderQty
  const costOf = (r: AiDeXuatNhap) =>
    r.donGiaDuKien != null && isDecimalString(qtyOf(r)) ? lineAmount(qtyOf(r), r.donGiaDuKien) : null
  const selRows = sel.map((k) => byKey.get(k) as AiDeXuatNhap)
  const selErrors = selRows.filter((r) => qtyError(r, qtyOf(r)))
  const selNcc = new Set(selRows.map((r) => r.maNhaCungCap ?? '_'))
  const selCost = selRows.reduce((s, r) => s + (costOf(r) ?? 0), 0)
  const withCost = groups.some((g) => g.tongTien !== undefined)
  const actionable = groups.reduce((s, g) => s + g.records.filter(canAct).length, 0)

  const handleError = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'DE_XUAT_DA_CU') {
      message.warning(e.message)
      void q.refetch()
      return
    }
    const fields =
      e instanceof ApiError
        ? (e.details as { truongLoi?: Record<string, string> } | undefined)?.truongLoi
        : undefined
    setServerErrors(fields ? Object.values(fields) : [])
    message.error(e instanceof Error ? e.message : String(e))
  }

  const doApprove = () => {
    if (!envelope || !sel.length) return
    modal.confirm({
      title: `Duyệt ${sel.length} đề xuất nhập hàng?`,
      content: `Hệ thống tạo ${selNcc.size} đơn đặt hàng nhập ở trạng thái NHÁP (một đơn cho mỗi nhà cung cấp)${withCost ? `, tổng dự kiến ${formatVnd(selCost)}` : ''}. Tồn kho chưa thay đổi cho tới khi bạn gửi đơn và nhập hàng.`,
      okText: 'Duyệt & tạo đơn nháp',
      cancelText: 'Xem lại',
      onOk: async () => {
        setServerErrors([])
        try {
          const out = await approve.mutateAsync({
            generatedAt: envelope.generatedAt,
            chiTiet: sel.map((k) => ({ maBanGhi: k, soLuong: qtyOf(byKey.get(k) as AiDeXuatNhap) })),
            ghiChu: null,
          })
          setResult(out)
          setSelected([])
          message.success(`Đã tạo ${out.donNhap.length} đơn đặt hàng nhập nháp`)
        } catch (e) {
          handleError(e)
        }
      },
    })
  }

  const doReject = async () => {
    if (!envelope || !lyDo.trim()) return
    try {
      await reject.mutateAsync({
        moduleId: 'AI-04',
        body: { generatedAt: envelope.generatedAt, maBanGhi: sel, lyDo: lyDo.trim() },
      })
      message.success(`Đã từ chối ${sel.length} đề xuất`)
      setSelected([])
      setRejectOpen(false)
      setLyDo('')
    } catch (e) {
      handleError(e)
    }
  }

  return (
    <PageContainer
      title="Đề xuất nhập hàng (AI-04)"
      description="Gom theo nhà cung cấp. Sửa số lượng nếu cần, duyệt để tạo đơn đặt hàng nhập nháp, hoặc từ chối kèm lý do."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {envelope ? <AiEnvelopeBanner meta={envelope} /> : q.isPending ? <Skeleton active /> : null}
      <CheDoNgamBanner cheDo={q.data?.meta.cheDo} />
      {result ? (
        <Alert
          type="success"
          showIcon
          closable={{ onClose: () => setResult(null) }}
          title="Đã tạo đơn đặt hàng nhập nháp"
          description={
            <Flex gap="4px 16px" wrap>
              {result.donNhap.map((d) => (
                <span key={d.maDatHangNhap}>
                  <ChungTuTaoLink ma={d.maDatHangNhap} /> · {d.soDong} dòng
                </span>
              ))}
              <span>Mở đơn để kiểm tra rồi gửi nhà cung cấp.</span>
            </Flex>
          }
        />
      ) : null}
      {serverErrors.length ? (
        <Alert
          type="error"
          showIcon
          closable={{ onClose: () => setServerErrors([]) }}
          title="Một số đề xuất chưa duyệt được"
          description={
            <ul style={{ margin: 0, paddingInlineStart: 18 }}>
              {serverErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          }
        />
      ) : null}
      <Flex gap={8} wrap align="center" justify="space-between">
        <Flex gap={8} wrap align="center">
          <Segmented
            value={cheDo}
            onChange={(v) => {
              setSelected([])
              patch({ cheDo: v === 'can-nhap' ? undefined : String(v) })
            }}
            options={[
              { value: 'can-nhap', label: 'Cần nhập' },
              { value: 'da-xu-ly', label: 'Đã xử lý' },
              { value: 'tat-ca', label: 'Tất cả' },
            ]}
            aria-label="Chế độ xem"
          />
          <Input.Search
            allowClear
            defaultValue={qText}
            placeholder="Tìm mã, tên hàng"
            style={{ width: 240 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
            aria-label="Tìm hàng hóa"
          />
          <Select<AiDeXuatNhap['priority'][]>
            mode="multiple"
            allowClear
            maxTagCount="responsive"
            value={uuTien}
            placeholder="Mọi mức ưu tiên"
            style={{ width: 260 }}
            onChange={(v) => {
              setSelected([])
              patch({ uuTien: v.join(',') || undefined })
            }}
            options={UU_TIEN.filter((p) => priorityCounts.has(p) || uuTien.includes(p)).map((p) => ({
              value: p,
              label: `${UU_TIEN_NHAP[p].label} (${priorityCounts.get(p) ?? 0})`,
            }))}
            aria-label="Lọc theo mức ưu tiên"
          />
        </Flex>
        {canApprove ? (
          <Flex gap={8} wrap align="center">
            <Typography.Text type="secondary">
              Đã chọn {sel.length}
              {sel.length ? ` · ${selNcc.size} NCC` : ''}
              {sel.length && withCost ? ` · ${formatVnd(selCost)}` : ''}
            </Typography.Text>
            <Button icon={<CloseOutlined />} disabled={!sel.length} onClick={() => setRejectOpen(true)}>
              Từ chối
            </Button>
            <Tooltip
              title={selErrors.length ? `${selErrors.length} dòng có số lượng không hợp lệ` : undefined}
            >
              <Button
                type="primary"
                icon={<CheckOutlined />}
                disabled={!sel.length || selErrors.length > 0}
                loading={approve.isPending}
                onClick={doApprove}
              >
                Duyệt & tạo đơn nháp
              </Button>
            </Tooltip>
          </Flex>
        ) : (
          <Typography.Text type="secondary">
            {can('AI_DUYET')
              ? 'Đang chạy ngầm — bật "Hiện" ở AI › Vận hành AI để duyệt.'
              : 'Bạn chỉ có quyền xem — quản lý / chủ cửa hàng duyệt đề xuất.'}
          </Typography.Text>
        )}
      </Flex>
      {q.data ? (
        <SummaryBar
          items={[
            { label: 'Nhà cung cấp', value: groups.length },
            { label: 'Đề xuất chờ duyệt', value: actionable },
            {
              label: 'Tiền dự kiến (chờ duyệt)',
              value: formatVnd(groups.reduce((s, g) => s + (g.tongTien ?? 0), 0)),
              hidden: !withCost,
            },
          ]}
        />
      ) : null}
      {q.data && !groups.length ? (
        <EmptyState
          title={
            qText || uuTien.length
              ? 'Không có đề xuất khớp bộ lọc'
              : cheDo === 'can-nhap'
                ? 'Không có đề xuất nào cần duyệt — xem "Điều cần biết" ở trên để biết vì sao (VD: số bán đã cũ)'
                : 'Không có đề xuất nào trong chế độ này'
          }
        />
      ) : null}
      {groups.map((g) => {
        // FB-08: chọn nhanh mọi dòng "Nhập gấp" còn duyệt được của NCC này
        const urgent = g.dangHopTac
          ? g.records.filter((r) => r.priority === 'URGENT_REORDER' && canAct(r)).map((r) => r.maBanGhi)
          : []
        const urgentDone = urgent.length > 0 && urgent.every((k) => sel.includes(k))
        return (
          <Card
            key={g.maNhaCungCap ?? '_'}
            size="small"
            title={
              <Flex gap={8} align="center" wrap>
                {g.maNhaCungCap ? (
                  <Link to={`/doi-tac/nha-cung-cap?q=${g.maNhaCungCap}`}>{g.tenNhaCungCap}</Link>
                ) : (
                  <span>{g.tenNhaCungCap}</span>
                )}
                {g.maNhaCungCap && !g.dangHopTac ? <BrandTag tone="red">Ngừng hợp tác</BrandTag> : null}
                {!g.maNhaCungCap ? <BrandTag tone="orange">Cần gán NCC trước khi duyệt</BrandTag> : null}
                <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
                  {g.records.length} mặt hàng
                </Typography.Text>
              </Flex>
            }
            extra={
              <Flex gap={12} align="center">
                {canApprove && urgent.length ? (
                  <Button
                    size="small"
                    disabled={urgentDone}
                    onClick={() => setSelected((prev) => [...new Set([...prev, ...urgent])])}
                  >
                    {urgentDone
                      ? `Đã chọn ${urgent.length} dòng nhập gấp`
                      : `Chọn ${urgent.length} dòng nhập gấp`}
                  </Button>
                ) : null}
                {g.tongLaiGopCoTheMat ? (
                  <Tooltip title="Tổng lãi gộp có thể mất nếu không nhập các dòng chờ duyệt (thiếu hàng kỳ vọng × biên lãi) — AI xếp NCC và mặt hàng theo số này">
                    <Typography.Text type="secondary">
                      Lãi có thể mất: <MoneyText value={g.tongLaiGopCoTheMat} />
                    </Typography.Text>
                  </Tooltip>
                ) : null}
                {g.tongTien !== undefined ? (
                  <span>
                    Chờ duyệt: <MoneyText value={g.tongTien} />
                  </span>
                ) : null}
              </Flex>
            }
          >
            <Table<AiDeXuatNhap>
              size="small"
              rowKey="maBanGhi"
              dataSource={g.records}
              pagination={g.records.length > 10 ? { pageSize: 10, size: 'small' } : false}
              scroll={{ x: 1890 }}
              rowSelection={
                canApprove
                  ? {
                      selectedRowKeys: sel.filter((k) => g.records.some((r) => r.maBanGhi === k)),
                      getCheckboxProps: (r) => ({
                        disabled: !canAct(r) || !g.dangHopTac,
                        'aria-label': `Chọn ${r.tenSanPham}`,
                      }),
                      onChange: (keys) => {
                        const mine = new Set(g.records.map((r) => r.maBanGhi))
                        setSelected((prev) => [...prev.filter((k) => !mine.has(k)), ...(keys as string[])])
                      },
                    }
                  : undefined
              }
              columns={[
                {
                  title: 'Ưu tiên',
                  dataIndex: 'priority',
                  width: 130,
                  render: (p: AiDeXuatNhap['priority'], r) => (
                    <Tooltip title={`${p} · ${TRANG_THAI_NHAP[r.status]}`}>
                      <span>
                        <BrandTag tone={UU_TIEN_NHAP[p]?.tone ?? 'neutral'}>
                          {UU_TIEN_NHAP[p]?.label ?? p}
                        </BrandTag>
                      </span>
                    </Tooltip>
                  ),
                },
                {
                  title: 'Hàng hóa',
                  dataIndex: 'tenSanPham',
                  width: 230,
                  render: (t: string, r) => (
                    <Flex vertical>
                      {r.maSKU ? <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link> : <span>{t}</span>}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        <span className="rs-mono">{r.maSKU ?? r.maBanGhi}</span>
                        {r.gopTuMaCu.length ? ` · gộp ${r.gopTuMaCu.join(', ')}` : ''}
                      </Typography.Text>
                    </Flex>
                  ),
                },
                {
                  title: (
                    <Tooltip title="Nhóm ABC (doanh thu) – XYZ (độ biến động) và mức phục vụ AI dùng để tính số lượng">
                      Nhóm · mức phục vụ
                    </Tooltip>
                  ),
                  dataIndex: 'abcXyz',
                  width: 140,
                  render: (v: string | null, r) => (
                    <Tooltip
                      title={`${CHINH_SACH_NHAP[r.policy].giaiThich} Nhóm ${NGUON_ABC_XYZ[r.abcXyzSource] ?? r.abcXyzSource}. Chu kỳ đặt ${r.reviewPeriodDays} ngày.`}
                    >
                      <Flex vertical align="flex-start">
                        <span>
                          {v ? <BrandTag tone={v.startsWith('A') ? 'green' : 'neutral'}>{v}</BrandTag> : '—'}
                          {r.serviceLevel !== null ? (
                            <span className="rs-num">
                              {r.policy === 'NEWSVENDOR' ? ' tỷ lệ ' : ' '}
                              {pct(r.serviceLevel)}
                            </span>
                          ) : null}
                        </span>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {CHINH_SACH_NHAP[r.policy].label}
                        </Typography.Text>
                      </Flex>
                    </Tooltip>
                  ),
                },
                {
                  title: 'Tồn hiện tại',
                  dataIndex: 'currentAvailableStock',
                  width: 90,
                  align: 'right',
                  render: (v: number) => <span className="rs-num">{n1(v)}</span>,
                },
                {
                  title: <Tooltip title="Tồn dự kiến khi hàng về (sau lead time)">Tồn khi về</Tooltip>,
                  dataIndex: 'expectedStockAtArrival',
                  width: 90,
                  align: 'right',
                  render: (v: number) => (
                    <span className="rs-num" style={{ color: v <= 0 ? BRAND.red : undefined }}>
                      {n1(v)}
                    </span>
                  ),
                },
                {
                  title: (
                    <Tooltip title="Khả năng hết hàng trước khi hàng về, từ khoảng dự báo P50/P90 của AI-01">
                      Hết trước khi về
                    </Tooltip>
                  ),
                  dataIndex: 'stockoutProbabilityBeforeArrival',
                  width: 100,
                  align: 'right',
                  render: (v: number | null) =>
                    v === null ? (
                      '—'
                    ) : (
                      <span className="rs-num" style={{ color: v >= 0.3 ? BRAND.red : undefined }}>
                        {pct(v)}
                      </span>
                    ),
                },
                {
                  title: (
                    <Tooltip title="Điểm đặt hàng lại (ROP): tồn cần để đủ bán trong thời gian giao hàng ở mức phục vụ đã chọn">
                      Điểm đặt lại
                    </Tooltip>
                  ),
                  dataIndex: 'reorderPoint',
                  width: 70,
                  align: 'right',
                  render: (v: number) => <span className="rs-num">{n1(v)}</span>,
                },
                {
                  title: 'Thời gian giao',
                  dataIndex: 'leadTimeDays',
                  width: 100,
                  render: (v: number | null, r) => (
                    <span>
                      {v === null ? '—' : `${v} ngày`}{' '}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        ({LEAD_TIME_STATUS[r.leadTimeStatus] ?? r.leadTimeStatus})
                      </Typography.Text>
                    </span>
                  ),
                },
                {
                  title: 'SL đặt',
                  dataIndex: 'recommendedOrderQty',
                  width: 130,
                  render: (v: string, r) => {
                    const theoDonViNhap = r.soLuongTheoDonViNhap ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        AI: {Number(r.soLuongTheoDonViNhap).toLocaleString('vi-VN')} {r.donViNhap}
                      </Typography.Text>
                    ) : null
                    if (!canApprove || !canAct(r))
                      return (
                        <Flex vertical>
                          <span className="rs-num">
                            {Number(r.phanHoi?.giaTriCuoi?.soLuong ?? v).toLocaleString('vi-VN')}{' '}
                            {r.donVi?.tenDonVi ?? ''}
                          </span>
                          {theoDonViNhap}
                        </Flex>
                      )
                    const err = qtyError(r, qtyOf(r))
                    return (
                      <Tooltip
                        title={
                          err ??
                          (edits[r.maBanGhi] !== undefined && edits[r.maBanGhi] !== v
                            ? `AI đề xuất ${v}`
                            : undefined)
                        }
                      >
                        <Flex vertical>
                          <QtyInput
                            size="small"
                            value={qtyOf(r)}
                            status={err ? 'error' : undefined}
                            suffix={r.donVi?.tenDonVi}
                            onChange={(x) => setEdits((e) => ({ ...e, [r.maBanGhi]: x ?? '' }))}
                            aria-label={`Số lượng đặt ${r.tenSanPham}`}
                          />
                          {theoDonViNhap}
                        </Flex>
                      </Tooltip>
                    )
                  },
                },
                ...(withCost
                  ? [
                      {
                        title: 'Tiền dự kiến',
                        width: 120,
                        align: 'right' as const,
                        render: (_v: unknown, r: AiDeXuatNhap) => {
                          const c = costOf(r)
                          return (
                            <Flex vertical align="flex-end">
                              {c === null ? '—' : <MoneyText value={c} />}
                              {r.priorityScoreVnd ? (
                                <Tooltip title="Lãi gộp có thể mất nếu không nhập (thiếu hàng kỳ vọng × biên lãi)">
                                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                    mất lãi ~{formatVnd(r.priorityScoreVnd)}
                                  </Typography.Text>
                                </Tooltip>
                              ) : null}
                            </Flex>
                          )
                        },
                      },
                    ]
                  : []),
                {
                  title: 'Giao dự kiến',
                  dataIndex: 'expectedDeliveryDate',
                  width: 100,
                  render: (d: string | null) => <DateText date={d} />,
                },
                {
                  title: 'Lý do',
                  dataIndex: 'reason',
                  width: 300,
                  // FB-12: 2 dòng đầu, "Xem thêm" để đọc đủ (gồm lý do chọn NCC)
                  render: (t: string, r) => (
                    <Typography.Paragraph
                      style={{ marginBottom: 0 }}
                      ellipsis={{
                        rows: 2,
                        expandable: 'collapsible',
                        symbol: (open: boolean) => (open ? 'Thu gọn' : 'Xem thêm'),
                      }}
                    >
                      {t}
                      {r.supplierSelectionReason ? ` NCC: ${r.supplierSelectionReason}` : ''}
                    </Typography.Paragraph>
                  ),
                },
                {
                  title: 'Trạng thái',
                  width: 130,
                  render: (_v, r) =>
                    (r.status === 'NO_ORDER_NEEDED' || r.status === 'INSUFFICIENT_DATA') && !r.phanHoi ? (
                      <BrandTag tone="neutral">{TRANG_THAI_NHAP[r.status]}</BrandTag>
                    ) : (
                      <PhanHoiTag phanHoi={r.phanHoi} />
                    ),
                },
              ]}
            />
          </Card>
        )
      })}
      <Modal
        open={rejectOpen}
        title={`Từ chối ${sel.length} đề xuất nhập hàng`}
        okText="Từ chối"
        okButtonProps={{ danger: true, disabled: !lyDo.trim(), loading: reject.isPending }}
        cancelText="Hủy"
        onOk={() => void doReject()}
        onCancel={() => setRejectOpen(false)}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">
          Lý do giúp đo chất lượng đề xuất và huấn luyện lại AI (lưu vào phản hồi AI).
        </Typography.Paragraph>
        <Input.TextArea
          autoFocus
          rows={3}
          maxLength={500}
          showCount
          value={lyDo}
          onChange={(e) => setLyDo(e.target.value)}
          placeholder="Ví dụ: kho còn hàng ở kệ sau; NCC đang hết hàng; sắp đổi mẫu mã…"
          aria-label="Lý do từ chối"
        />
      </Modal>
    </PageContainer>
  )
}
