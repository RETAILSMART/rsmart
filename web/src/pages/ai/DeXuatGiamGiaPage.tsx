import { CheckOutlined, CloseOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Flex,
  Input,
  InputNumber,
  Modal,
  Skeleton,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useAiDeXuatGiamGia, useCauHinh, useDuyetDeXuatGiamGia, useTuChoiDeXuat } from '../../api/hooks.ts'
import type { AiDeXuatGiamGia } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { diffDays } from '../../domain/date.ts'
import { AiEnvelopeBanner, ChungTuTaoLink, PhanHoiTag } from './AiShared.tsx'
import { RUI_RO, labelOr } from './aiLabels.ts'
import { pctError, previewPrice } from './aiRules.ts'

export function DeXuatGiamGiaPage() {
  const { message, modal } = App.useApp()
  const today = useToday()
  const { can } = usePermissions()
  const canApprove = can('AI_DUYET')
  const q = useAiDeXuatGiamGia()
  const cfg = useCauHinh()
  const approve = useDuyetDeXuatGiamGia()
  const reject = useTuChoiDeXuat()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [rejecting, setRejecting] = useState<AiDeXuatGiamGia | null>(null)
  const [lyDo, setLyDo] = useState('')
  const [created, setCreated] = useState<string | null>(null)
  const envelope = q.data?.meta.envelope
  const rules = cfg.data?.quyTacGiamGia
  const pctOf = (r: AiDeXuatGiamGia) => edits[r.maBanGhi] ?? r.proposedDiscountPct

  const onError = (e: unknown) => {
    message.error(e instanceof Error ? e.message : String(e))
    if (
      e instanceof ApiError &&
      (e.code === 'DE_XUAT_DA_CU' || e.code === 'DE_XUAT_DA_XU_LY' || e.code === 'LO_KHONG_CON_BAN')
    )
      void q.refetch()
  }

  const doApprove = (r: AiDeXuatGiamGia) => {
    if (!envelope) return
    const p = pctOf(r)
    modal.confirm({
      title: `Duyệt giảm ${p.replace('.', ',')}% cho lô ${r.maLoHang}?`,
      content:
        'Hệ thống tạo một khuyến mại NHÁP chỉ áp dụng cho số lượng bán ra từ lô này (FEFO), hiệu lực tới trước hạn sử dụng. Giá bán chưa đổi cho tới khi bạn kích hoạt khuyến mại (có kiểm tra sàn biên lãi).',
      okText: 'Duyệt & tạo KM nháp',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const out = await approve.mutateAsync({
            generatedAt: envelope.generatedAt,
            maBanGhi: r.maBanGhi,
            phanTramGiam: p,
          })
          setCreated(out.maKhuyenMai)
          message.success(`Đã tạo khuyến mại nháp ${out.maKhuyenMai}`)
        } catch (e) {
          onError(e)
        }
      },
    })
  }

  const doReject = async () => {
    if (!envelope || !rejecting || !lyDo.trim()) return
    try {
      await reject.mutateAsync({
        moduleId: 'AI-03',
        body: { generatedAt: envelope.generatedAt, maBanGhi: [rejecting.maBanGhi], lyDo: lyDo.trim() },
      })
      message.success('Đã từ chối đề xuất')
      setRejecting(null)
      setLyDo('')
    } catch (e) {
      onError(e)
    }
  }

  const rows = q.data?.data ?? []
  const withCost = rows.some((r) => r.unitCost !== undefined)
  return (
    <PageContainer
      title="Đề xuất giảm giá lô cận hạn (AI-03)"
      description="Theo từng lô sắp hết hạn: mức giảm trong trần an toàn, giá sau giảm và biên lãi. Duyệt để tạo khuyến mại nháp theo lô."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {envelope ? <AiEnvelopeBanner meta={envelope} /> : q.isPending ? <Skeleton active /> : null}
      {created ? (
        <Alert
          type="success"
          showIcon
          closable={{ onClose: () => setCreated(null) }}
          title={
            <span>
              Đã tạo khuyến mại nháp <ChungTuTaoLink ma={created} /> — mở để xem trước biên lãi rồi kích hoạt.
            </span>
          }
        />
      ) : null}
      {rules ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Quy tắc hiện tại: trần giảm {rules.tranGiamToiDaPhanTram}% · biên lãi gộp tối thiểu{' '}
          {rules.bienLaiGopToiThieuPhanTram}% · làm tròn giá theo bội{' '}
          {rules.donViLamTronGia.toLocaleString('vi-VN')}đ (
          <Link to="/thiet-lap/quy-tac-kinh-doanh">Quy tắc kinh doanh</Link>).
        </Typography.Text>
      ) : null}
      <Table<AiDeXuatGiamGia>
        size="small"
        rowKey="maBanGhi"
        loading={q.isFetching}
        dataSource={rows}
        pagination={false}
        scroll={{ x: 1650 }}
        locale={{ emptyText: <EmptyState title="Không có lô cận hạn nào cần giảm giá" /> }}
        columns={[
          {
            title: 'Lô / hàng hóa',
            width: 240,
            render: (_v, r) => (
              <Flex vertical>
                {r.maSKU ? (
                  <Link to={`/hang-hoa/${r.maSKU}`}>{r.tenSanPham}</Link>
                ) : (
                  <span>{r.tenSanPham}</span>
                )}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <span className="rs-mono">{r.maLoHang}</span>
                </Typography.Text>
              </Flex>
            ),
          },
          {
            title: 'HSD',
            dataIndex: 'hanSuDung',
            width: 120,
            render: (d: string) => {
              const left = diffDays(d, today)
              return (
                <Flex vertical>
                  <DateText date={d} />
                  <Typography.Text style={{ fontSize: 12, color: left <= 3 ? BRAND.red : BRAND.orange }}>
                    {left < 0 ? 'đã hết hạn' : left === 0 ? 'hết hạn hôm nay' : `còn ${left} ngày`}
                  </Typography.Text>
                </Flex>
              )
            },
          },
          {
            title: <Tooltip title="Tồn lô lúc AI chạy / hiện tại">Tồn lô</Tooltip>,
            width: 100,
            align: 'right',
            render: (_v, r) => (
              <Flex vertical align="flex-end">
                <span className="rs-num">{r.availableQuantity.toLocaleString('vi-VN')}</span>
                {r.tonLoHienTai !== null && Number(r.tonLoHienTai) !== r.availableQuantity ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    hiện tại <QtyText value={r.tonLoHienTai} />
                  </Typography.Text>
                ) : null}
              </Flex>
            ),
          },
          {
            title: (
              <Tooltip title="Cầu dự báo phân bổ cho lô này tới HSD (FEFO) — tỷ lệ áp lực tồn IPR = tồn / cầu">
                Cầu tới HSD · IPR
              </Tooltip>
            ),
            width: 120,
            align: 'right',
            render: (_v, r) => (
              <span className="rs-num">
                {r.allocatedDemand.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ·{' '}
                {r.inventoryPressureRatio.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}
              </span>
            ),
          },
          {
            title: 'Giá bán',
            width: 100,
            align: 'right',
            render: (_v, r) => <MoneyText value={r.giaBanHienTai ?? r.originalPrice} />,
          },
          ...(withCost
            ? [
                {
                  title: 'Giá vốn',
                  dataIndex: 'unitCost',
                  width: 100,
                  align: 'right' as const,
                  render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
                },
              ]
            : []),
          {
            title: 'Mức giảm',
            width: 150,
            render: (_v, r) => {
              const p = pctOf(r)
              if (!canApprove || r.phanHoi)
                return (
                  <span className="rs-num">
                    {String(r.phanHoi?.giaTriCuoi?.phanTramGiam ?? r.proposedDiscountPct).replace('.', ',')}%
                  </span>
                )
              const err = pctError(p, r.maxSafeDiscountPct)
              return (
                <Flex vertical gap={2}>
                  <Tooltip title={err}>
                    <InputNumber<string>
                      size="small"
                      stringMode
                      min="0"
                      max="100"
                      step="5"
                      decimalSeparator=","
                      value={p}
                      status={err ? 'error' : undefined}
                      suffix="%"
                      style={{ width: 110 }}
                      onChange={(x) => setEdits((e) => ({ ...e, [r.maBanGhi]: x ?? '' }))}
                      aria-label={`Mức giảm lô ${r.maLoHang}`}
                    />
                  </Tooltip>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    AI: {r.proposedDiscountPct.replace('.', ',')}% · trần{' '}
                    {r.maxSafeDiscountPct.replace('.', ',')}%
                  </Typography.Text>
                </Flex>
              )
            },
          },
          {
            title: 'Giá sau giảm',
            width: 130,
            align: 'right',
            render: (_v, r) => {
              const p = pctOf(r)
              if (!rules || pctError(p, r.maxSafeDiscountPct)) return '—'
              const pv = previewPrice(r, p, rules)
              return (
                <Flex vertical align="flex-end">
                  <MoneyText value={pv.giaSauGiam} />
                  {pv.bienLaiGopBps !== null ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }} className="rs-num">
                      biên {(pv.bienLaiGopBps / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
                    </Typography.Text>
                  ) : null}
                </Flex>
              )
            },
          },
          {
            title: 'Rủi ro',
            dataIndex: 'riskLevel',
            width: 100,
            render: (v: string) => {
              const l = labelOr(RUI_RO, v, { label: v, tone: 'neutral' })
              return <BrandTag tone={l.tone}>{l.label}</BrandTag>
            },
          },
          { title: 'Lý do', dataIndex: 'reason', width: 260 },
          {
            title: '',
            width: 210,
            fixed: 'right',
            render: (_v, r) =>
              r.phanHoi ? (
                <PhanHoiTag phanHoi={r.phanHoi} />
              ) : canApprove ? (
                <Flex gap={6} wrap>
                  <Button
                    type="primary"
                    size="small"
                    icon={<CheckOutlined />}
                    disabled={Boolean(pctError(pctOf(r), r.maxSafeDiscountPct)) || !r.maSKU}
                    onClick={() => doApprove(r)}
                  >
                    Duyệt
                  </Button>
                  <Button size="small" icon={<CloseOutlined />} onClick={() => setRejecting(r)}>
                    Từ chối
                  </Button>
                </Flex>
              ) : (
                <PhanHoiTag phanHoi={null} />
              ),
          },
        ]}
      />
      <Modal
        open={Boolean(rejecting)}
        title={rejecting ? `Từ chối đề xuất giảm giá lô ${rejecting.maLoHang}` : ''}
        okText="Từ chối"
        okButtonProps={{ danger: true, disabled: !lyDo.trim(), loading: reject.isPending }}
        cancelText="Hủy"
        onOk={() => void doReject()}
        onCancel={() => setRejecting(null)}
        destroyOnHidden
      >
        <Input.TextArea
          autoFocus
          rows={3}
          maxLength={500}
          showCount
          value={lyDo}
          onChange={(e) => setLyDo(e.target.value)}
          placeholder="Ví dụ: lô vẫn bán tốt; sẽ chuyển dùng nội bộ; đã thỏa thuận đổi trả với NCC…"
          aria-label="Lý do từ chối"
        />
      </Modal>
    </PageContainer>
  )
}
