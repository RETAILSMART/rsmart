import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  Input,
  Row,
  Segmented,
  Select,
  Skeleton,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import { Link } from 'react-router'
import { useAiCanhBao, useAiDuBao, useAiHieuQuaKm } from '../../api/hooks.ts'
import {
  AI_LOAI_CANH_BAO_PHU,
  type AiBangDiem,
  type AiCanhBaoTonKho,
  type AiHieuQuaKm,
  type AiMucCanhBao,
  type PhuongPhapDuBao,
} from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DailyChart } from '../../components/charts/DailyChart.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { formatLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { AiEnvelopeBanner, CheDoNgamBanner } from './AiShared.tsx'
import {
  AN_TOAN_TAI_CHINH,
  CANH_BAO_PHU,
  GIAI_THICH_BASELINE,
  KET_QUA_KM,
  LEAD_TIME_STATUS,
  MUC_CANH_BAO,
  NHAN_LICH_SU,
  PHUONG_PHAP_TEN,
  TANG_TRUONG,
  labelOr,
  nhanDuBao,
  pct as tyLe,
} from './aiLabels.ts'

const units = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
const pct = (v: number | null) =>
  v === null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`

const vndOrDash = (v: number | null) => (v === null ? '—' : formatVnd(v))

// ================================================================ AI-01 Dự báo nhu cầu
export function DuBaoPage() {
  const [params, patch] = useSearchParamState()
  const maSKU = params.get('maSKU') || null
  const q = useAiDuBao(maSKU)
  const d = q.data
  const sku = d?.sku
  const histLabel = NHAN_LICH_SU[d?.nguonLichSu ?? 'MO_PHONG']
  const baseline = d?.phuongPhap === 'BASELINE_MA14'
  const coMoHinh = Boolean(sku?.duBao.some((p) => p.modelExpectedUnits !== null))
  const coP90 = Boolean(sku?.duBao.some((p) => p.p90 !== null))
  const points = sku
    ? [
        ...sku.lichSu.map((p) => ({ ngay: p.ngay, value: p.soLuong, group: 'lichSu' })),
        ...sku.duBao.map((p) => ({ ngay: p.ngay, value: p.expectedUnits, group: 'duBao' })),
        ...sku.duBao.flatMap((p) => (p.p90 === null ? [] : [{ ngay: p.ngay, value: p.p90, group: 'p90' }])),
      ]
    : d
      ? [
          ...d.lichSuCuaHang.map((p) => ({ ngay: p.ngay, value: p.soLuong, group: 'lichSu' })),
          ...d.cuaHang.map((p) => ({ ngay: p.ngay, value: p.expectedUnits, group: 'duBao' })),
        ]
      : []
  return (
    <PageContainer
      title="Dự báo nhu cầu (AI-01)"
      description="Lịch sử 28 ngày và dự báo 7 ngày tới theo từng mặt hàng; mặc định là tổng cửa hàng."
      extra={
        <Flex gap={8} wrap style={{ maxWidth: '100%' }}>
          <div style={{ width: 340, maxWidth: '100%' }}>
            <SanPhamPicker
              placeholder="Chọn hàng hóa: gõ tên, mã hoặc quét mã vạch"
              onPick={(sp) => patch({ maSKU: sp.maSKU })}
            />
          </div>
          {maSKU ? <Button onClick={() => patch({ maSKU: undefined })}>Tổng cửa hàng</Button> : null}
        </Flex>
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!d && q.isPending ? <Skeleton active /> : null}
      {d ? (
        <>
          <AiEnvelopeBanner meta={d.meta} />
          <Card
            size="small"
            title={
              sku ? (
                <span>
                  <Link to={`/hang-hoa/${sku.maSKU}`}>{sku.tenSanPham}</Link>{' '}
                  <Typography.Text type="secondary" className="rs-mono" style={{ fontSize: 12 }}>
                    {sku.maSKU}
                  </Typography.Text>
                </span>
              ) : (
                'Tổng cửa hàng (mọi mặt hàng, đơn vị cơ bản)'
              )
            }
          >
            {points.length ? (
              <DailyChart
                title={sku ? `Dự báo ${sku.tenSanPham}` : 'Dự báo tổng cửa hàng'}
                kind="line"
                valueLabel={sku?.donVi ? `Số lượng (${sku.donVi.tenDonVi})` : 'Số lượng'}
                formatValue={units}
                groups={[
                  { key: 'lichSu', label: histLabel, color: BRAND.green },
                  { key: 'duBao', label: nhanDuBao(d.phuongPhap), color: BRAND.chartAlt },
                  ...(coP90 ? [{ key: 'p90', label: 'Mức cao (P90)', color: BRAND.orange }] : []),
                ]}
                points={points}
                footer={
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {d.nguonLichSu === 'HOA_DON'
                      ? `Lịch sử: hóa đơn hoàn thành 28 ngày tới ngày dữ liệu cuối của AI-01. ${baseline ? GIAI_THICH_BASELINE : ''}`
                      : d.nguonLichSu === 'KHOI_DONG'
                        ? 'Lịch sử KHỞI ĐỘNG: ngày trước khi mở bán là số mô phỏng (không phải số bán của RSMart), từ ngày mở bán là hóa đơn thật — đủ 28 ngày bán thật thì chỉ dùng hóa đơn.'
                        : 'Lịch sử là dữ liệu mô phỏng mà AI-01 dùng để huấn luyện (chưa có hóa đơn thật).'}{' '}
                    Dải tin cậy P10–P90 sẽ hiện ở đây khi AI-01 có dự báo xác suất (lộ trình AI sprint S3).
                  </Typography.Text>
                }
              />
            ) : (
              <EmptyState title="AI-01 không có dự báo cho mặt hàng này (có thể là hàng mới, chưa có lịch sử)" />
            )}
          </Card>
          {sku?.duBao.length ? (
            <Table
              size="small"
              rowKey="ngay"
              pagination={false}
              dataSource={sku.duBao}
              columns={[
                { title: 'Ngày', dataIndex: 'ngay', render: (x: string) => <DateText date={x} /> },
                {
                  title: baseline ? 'Dự báo (trung bình 14 ngày)' : 'Kỳ vọng (trung bình)',
                  dataIndex: 'expectedUnits',
                  align: 'right',
                  render: (v: number) => <span className="rs-num">{units(v)}</span>,
                },
                {
                  title: (
                    <Tooltip title="Số nguyên dùng cho vận hành (làm tròn từ kỳ vọng)">Số vận hành</Tooltip>
                  ),
                  dataIndex: 'operationalUnits',
                  align: 'right',
                  render: (v: number) => <span className="rs-num">{units(v)}</span>,
                },
                ...(coP90
                  ? [
                      {
                        title: (
                          <Tooltip title="90% khả năng bán không vượt mức này — dùng cho tồn an toàn">
                            Mức cao (P90)
                          </Tooltip>
                        ),
                        dataIndex: 'p90',
                        align: 'right' as const,
                        render: (v: number | null) =>
                          v === null ? '—' : <span className="rs-num">{units(v)}</span>,
                      },
                    ]
                  : []),
                ...(coMoHinh
                  ? [
                      {
                        title: (
                          <Tooltip title="Mô hình AI (huấn luyện trên dữ liệu mô phỏng) chạy song song — chỉ để so, không dùng cho đề xuất">
                            Mô hình AI (so sánh)
                          </Tooltip>
                        ),
                        dataIndex: 'modelExpectedUnits',
                        align: 'right' as const,
                        render: (v: number | null) =>
                          v === null ? '—' : <span className="rs-num">{units(v)}</span>,
                      },
                    ]
                  : []),
              ]}
            />
          ) : null}
          {d.bangDiem ? <BangDiemCard bang={d.bangDiem} dangDung={d.phuongPhap} /> : null}
        </>
      ) : null}
    </PageContainer>
  )
}

/** Bảng điểm các phương pháp trên hóa đơn thật (Phase 6 · S3) — đạt điều kiện thì quản lý bật trong Thiết lập. */
function BangDiemCard({ bang, dangDung }: { bang: AiBangDiem; dangDung: string }) {
  const dk = bang.dieuKien
  return (
    <Card
      size="small"
      title={`Bảng điểm phương pháp dự báo — ${bang.soTuan} tuần hóa đơn`}
      extra={<Link to="/thiet-lap/quy-tac-kinh-doanh">Đổi phương pháp trong Thiết lập</Link>}
    >
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        Mỗi tuần đã qua, AI dự báo lại bằng từng phương pháp (chỉ dùng dữ liệu trước tuần đó) rồi so với bán
        thực, nhóm hàng bán nhanh + vừa. Đạt điều kiện thay trung bình 14 ngày: ≥ {dk.soTuanToiThieu} tuần,
        sai số ≤ {dk.tyLeWapeToiDa.toLocaleString('vi-VN')} lần, lệch ≤ {dk.lechToiDaPhanTram}%, độ phủ P90{' '}
        {dk.doPhuP90.map((x) => x.toLocaleString('vi-VN')).join('–')}. Đạt điều kiện chỉ là gợi ý — quản lý
        bật mới dùng.
      </Typography.Paragraph>
      <Table
        size="small"
        rowKey="ma"
        pagination={false}
        dataSource={bang.phuongPhap}
        columns={[
          { title: 'Phương pháp', dataIndex: 'ten' },
          {
            title: 'Sai số (WAPE)',
            dataIndex: 'wape',
            align: 'right',
            render: (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`),
          },
          {
            title: 'Lệch',
            dataIndex: 'lechPhanTram',
            align: 'right',
            render: (v: number | null) =>
              v === null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString('vi-VN')}%`,
          },
          {
            title: 'Độ phủ P90',
            dataIndex: 'doPhuP90',
            align: 'right',
            render: (v: number | null) => (v === null ? '—' : v.toLocaleString('vi-VN')),
          },
          {
            title: 'So với TB 14 ngày',
            dataIndex: 'tyLeSoVoiTb14',
            align: 'right',
            render: (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')} lần`),
          },
          {
            title: 'Trạng thái',
            key: 'trangThai',
            render: (_, r) =>
              r.ma === dangDung ? (
                <BrandTag tone="green">Đang dùng</BrandTag>
              ) : r.datDieuKien ? (
                <BrandTag tone="orange">Đạt điều kiện</BrandTag>
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {r.lyDo.join('; ') || '—'}
                </Typography.Text>
              ),
          },
        ]}
      />
    </Card>
  )
}

// ================================================================ AI-02 Cảnh báo tồn kho
const MUC: AiMucCanhBao[] = ['OUT_OF_STOCK', 'STOCKOUT_RISK', 'LOW_STOCK', 'NORMAL', 'INSUFFICIENT_DATA']
const PAGE = 20

export function CanhBaoTonKhoPage() {
  const [params, patch] = useSearchParamState()
  const mucDo = enumParam(params, 'mucDo', MUC)
  const canhBaoPhu = enumParam(params, 'canhBaoPhu', AI_LOAI_CANH_BAO_PHU)
  const page = intParam(params, 'page', 1)
  const qText = params.get('q') ?? ''
  const q = useAiCanhBao({
    pageSize: PAGE,
    currentItem: (page - 1) * PAGE,
    mucDo,
    canhBaoPhu,
    q: qText || undefined,
  })
  const meta = q.data?.meta
  const counts = meta?.tongHop ?? {}
  const countsPhu = meta?.tongHopPhu ?? {}
  return (
    <PageContainer
      title="Cảnh báo tồn kho (AI-02)"
      description="Theo xác suất hết hàng từ khoảng dự báo AI-01: nguy cơ hết hàng khi khả năng hết trước khi kịp nhập ≥ 30%, tồn thấp khi khả năng hết trong chu kỳ đặt tới ≥ 30%. Kèm cảnh báo lô sắp hết hạn, hàng không bán được, lệch sổ kho."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {meta ? <AiEnvelopeBanner meta={meta.envelope} /> : q.isPending ? <Skeleton active /> : null}
      <CheDoNgamBanner cheDo={meta?.cheDo} />
      <Flex gap={8} wrap align="center">
        <Segmented
          value={mucDo ?? 'ALL'}
          onChange={(v) => patch({ mucDo: v === 'ALL' ? undefined : String(v) })}
          options={[
            { value: 'ALL', label: `Tất cả (${Object.values(counts).reduce((s, n) => s + n, 0)})` },
            ...MUC.map((m) => ({ value: m, label: `${MUC_CANH_BAO[m].label} (${counts[m] ?? 0})` })),
          ]}
          aria-label="Mức cảnh báo"
        />
        <Select
          allowClear
          value={canhBaoPhu}
          placeholder="Cảnh báo phụ"
          style={{ width: 230 }}
          onChange={(v?: string) => patch({ canhBaoPhu: v || undefined, page: undefined })}
          options={AI_LOAI_CANH_BAO_PHU.map((k) => ({
            value: k,
            label: `${CANH_BAO_PHU[k].label} (${countsPhu[k] ?? 0})`,
          }))}
          aria-label="Lọc cảnh báo phụ"
        />
        <Input.Search
          allowClear
          defaultValue={qText}
          placeholder="Tìm mã, tên hàng"
          style={{ width: 240 }}
          onSearch={(v) => patch({ q: v.trim() || undefined })}
          aria-label="Tìm hàng hóa"
        />
      </Flex>
      <Table<AiCanhBaoTonKho>
        size="small"
        rowKey="maBanGhi"
        loading={q.isFetching}
        dataSource={q.data?.data ?? []}
        scroll={{ x: 1100 }}
        pagination={{
          current: page,
          pageSize: PAGE,
          total: meta?.total ?? 0,
          showSizeChanger: false,
          onChange: (p) => patch({ page: p === 1 ? undefined : p }),
        }}
        columns={[
          {
            title: 'Mức',
            dataIndex: 'alertLevel',
            width: 150,
            render: (m: AiMucCanhBao, r) => (
              <Flex vertical gap={4} align="flex-start">
                <Tooltip title={m}>
                  <span>
                    <BrandTag tone={MUC_CANH_BAO[m]?.tone ?? 'neutral'}>
                      {MUC_CANH_BAO[m]?.label ?? m}
                    </BrandTag>
                  </span>
                </Tooltip>
                {r.canhBaoPhu.map((a) => (
                  <Tooltip key={a.loai} title={a.chiTiet}>
                    <span>
                      <BrandTag tone={CANH_BAO_PHU[a.loai].tone}>{CANH_BAO_PHU[a.loai].label}</BrandTag>
                    </span>
                  </Tooltip>
                ))}
              </Flex>
            ),
          },
          {
            title: 'Hàng hóa',
            dataIndex: 'tenSanPham',
            width: 240,
            render: (t: string, r) => (
              <span>
                {r.maSKU ? <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link> : t}{' '}
                <Typography.Text type="secondary" className="rs-mono" style={{ fontSize: 12 }}>
                  {r.maSKU ?? r.maBanGhi}
                </Typography.Text>
              </span>
            ),
          },
          {
            title: (
              <Tooltip title="Tồn có thể bán lúc AI chạy / theo dữ liệu cửa hàng hiện tại">
                Tồn khả dụng
              </Tooltip>
            ),
            width: 120,
            align: 'right',
            render: (_v, r) => (
              <Flex vertical align="flex-end">
                <span className="rs-num">{units(r.currentAvailableStock)}</span>
                {r.coTheBanHienTai !== null && Number(r.coTheBanHienTai) !== r.currentAvailableStock ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    hiện tại {Number(r.coTheBanHienTai).toLocaleString('vi-VN')}
                  </Typography.Text>
                ) : null}
              </Flex>
            ),
          },
          {
            title: 'Cầu 7 ngày',
            dataIndex: 'total7dDemand',
            width: 96,
            align: 'right',
            render: (v: number) => <span className="rs-num">{units(v)}</span>,
          },
          {
            title: 'Đủ bán',
            dataIndex: 'runwayDays',
            width: 90,
            align: 'right',
            render: (v: number | null) =>
              v === null ? '—' : <span className="rs-num">{units(v)} ngày</span>,
          },
          {
            title: (
              <Tooltip title="Khả năng hết hàng trước khi kịp nhập (cửa sổ ≥ thời gian giao hàng) và trong chu kỳ đặt tới, tính từ khoảng dự báo P50/P90 của AI-01">
                Khả năng hết hàng
              </Tooltip>
            ),
            dataIndex: 'stockoutProbability',
            width: 130,
            align: 'right',
            render: (v: number | null, r) =>
              v === null ? (
                <Tooltip
                  title={
                    r.riskMethod === 'DETERMINISTIC_MEAN'
                      ? 'Dự báo không có khoảng tin cậy — phân mức theo nhu cầu trung bình'
                      : undefined
                  }
                >
                  <span>—</span>
                </Tooltip>
              ) : (
                <Flex vertical align="flex-end">
                  <span className="rs-num">
                    {tyLe(v)} / {r.protectionDays} ngày
                  </span>
                  {r.stockoutProbabilityCycle !== null ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {tyLe(r.stockoutProbabilityCycle)} / {(r.protectionDays ?? 0) + 7} ngày
                    </Typography.Text>
                  ) : null}
                </Flex>
              ),
          },
          {
            title: 'Thời gian giao',
            dataIndex: 'leadTimeDays',
            width: 110,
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
            title: 'Lý do & khuyến nghị',
            dataIndex: 'riskReason',
            render: (t: string, r) => (
              <Flex vertical>
                <span>{t}</span>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {r.recommendation}
                </Typography.Text>
              </Flex>
            ),
          },
          {
            title: '',
            width: 140,
            render: (_v, r) =>
              r.alertLevel === 'OUT_OF_STOCK' ||
              r.alertLevel === 'STOCKOUT_RISK' ||
              r.alertLevel === 'LOW_STOCK' ? (
                <Link
                  to={`/ai/de-xuat-nhap-hang?cheDo=tat-ca&q=${encodeURIComponent(r.maSKU ?? r.maBanGhi)}`}
                >
                  Tạo đề xuất nhập
                </Link>
              ) : null,
          },
        ]}
      />
    </PageContainer>
  )
}

// ================================================================ AI-05 Hiệu quả khuyến mại
export function HieuQuaKhuyenMaiPage() {
  const [params, patch] = useSearchParamState()
  const nhom = enumParam(params, 'nhom', ['A', 'B'] as const)
  const q = useAiHieuQuaKm()
  const all = q.data?.data ?? []
  const rows = all.filter((r) => !nhom || (nhom === 'A') === r.coTrongCuaHang)
  const violations = all.filter((r) => r.financialSafety !== 'SAFE')
  return (
    <PageContainer
      title="Hiệu quả khuyến mại (AI-05)"
      description="Scorecard từng chương trình: tăng doanh số, lãi gộp tăng thêm, sụt giảm sau KM, phân loại và an toàn tài chính."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data ? <AiEnvelopeBanner meta={q.data.meta.envelope} /> : q.isPending ? <Skeleton active /> : null}
      {violations.length ? (
        <Alert
          type="error"
          showIcon
          title={`${violations.length} chương trình vi phạm rào chắn tài chính`}
          description={violations
            .map(
              (v) =>
                `${v.promotionName} — ${labelOr(AN_TOAN_TAI_CHINH, v.financialSafety, { label: '', tone: 'red' }).label}`,
            )
            .join('; ')}
        />
      ) : null}
      <Flex gap={8} wrap align="center">
        <Segmented
          value={nhom ?? 'ALL'}
          onChange={(v) => patch({ nhom: v === 'ALL' ? undefined : String(v) })}
          options={[
            { value: 'ALL', label: `Tất cả (${all.length})` },
            { value: 'A', label: `KM của cửa hàng (${all.filter((r) => r.coTrongCuaHang).length})` },
            {
              value: 'B',
              label: `Kịch bản giả định của AI (${all.filter((r) => !r.coTrongCuaHang).length})`,
            },
          ]}
          aria-label="Nhóm chương trình"
        />
      </Flex>
      <Row gutter={[16, 16]}>
        <Col span={24}>
          <SummaryBar
            items={Object.entries(
              rows.reduce<Record<string, number>>(
                (m, r) => ({ ...m, [r.outcomeStatus]: (m[r.outcomeStatus] ?? 0) + 1 }),
                {},
              ),
            ).map(([k, n]) => ({
              label: labelOr(KET_QUA_KM, k, { label: k, tone: 'neutral' }).label,
              value: n,
            }))}
          />
        </Col>
      </Row>
      <Table<AiHieuQuaKm>
        size="small"
        rowKey="maBanGhi"
        loading={q.isFetching}
        dataSource={rows}
        scroll={{ x: 1370 }}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        expandable={{
          expandedRowRender: (r) => (
            <Flex vertical gap={4}>
              {r.evaluationNotes.map((n) => (
                <Typography.Text key={n}>{n}</Typography.Text>
              ))}
              {r.netIncrementalGrossProfit !== null ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Lãi tăng thêm so với số liệu nền {vndOrDash(r.incrementalGrossProfitCf)} − ăn mòn hàng cùng
                  nhóm {vndOrDash(r.cannibalizationGrossProfit)} − kéo cầu sớm sau KM{' '}
                  {vndOrDash(r.pullForwardGrossProfit)} − hàng tặng {vndOrDash(r.giftCost)} = lãi ròng{' '}
                  {vndOrDash(r.netIncrementalGrossProfit)}
                  {r.netCiLow !== null && r.netCiHigh !== null
                    ? ` · khoảng tin cậy 95%: ${formatVnd(r.netCiLow)} … ${formatVnd(r.netCiHigh)} (từ ${r.placeboWindows} cửa sổ không KM)`
                    : ` · chưa đủ cửa sổ không KM để ước lượng độ bất định (có ${r.placeboWindows})`}
                </Typography.Text>
              ) : null}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Doanh thu trong KM {r.duringRevenue === null ? '—' : formatVnd(Math.round(r.duringRevenue))} ·
                nền 14 ngày trước KM{' '}
                {r.baselineRevenue === null ? '—' : formatVnd(Math.round(r.baselineRevenue))}
                {r.baselineMethod
                  ? ` · số liệu nền phản thực: ${PHUONG_PHAP_TEN[r.baselineMethod as PhuongPhapDuBao] ?? r.baselineMethod}`
                  : ''}
              </Typography.Text>
            </Flex>
          ),
        }}
        columns={[
          {
            title: 'Chương trình',
            dataIndex: 'promotionName',
            width: 260,
            render: (t: string, r) => (
              <Flex vertical>
                {r.coTrongCuaHang ? <Link to={`/khuyen-mai/${r.promotionId}`}>{t}</Link> : <span>{t}</span>}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <span className="rs-mono">{r.promotionId}</span>
                  {r.coTrongCuaHang ? '' : ' · giả định'}
                </Typography.Text>
              </Flex>
            ),
          },
          {
            title: 'Thời gian',
            width: 170,
            render: (_v, r) => (
              <span className="rs-num">
                {formatLocalDate(r.startDate)} – {formatLocalDate(r.endDate)}
              </span>
            ),
          },
          {
            title: 'Tăng doanh số',
            dataIndex: 'salesUpliftPct',
            width: 110,
            align: 'right',
            render: (v: number | null) => <span className="rs-num">{pct(v)}</span>,
          },
          {
            title: 'Tăng lãi gộp',
            dataIndex: 'gpUpliftPct',
            width: 110,
            align: 'right',
            render: (v: number | null) => <span className="rs-num">{pct(v)}</span>,
          },
          {
            title: 'Lãi gộp tăng thêm',
            dataIndex: 'incrementalGrossProfit',
            width: 140,
            align: 'right',
            render: (v: number | null) =>
              v === null ? (
                '—'
              ) : (
                <span style={{ color: v < 0 ? BRAND.red : undefined }}>
                  <MoneyText value={Math.round(v)} />
                </span>
              ),
          },
          {
            title: (
              <Tooltip title="Lãi tăng thêm so với số liệu nền phản thực, đã trừ ăn mòn hàng cùng nhóm, kéo cầu sớm 14 ngày sau KM và hàng tặng; dòng dưới là khoảng tin cậy 95%. Chỉ kết luận khi khoảng không chứa 0.">
                Lãi ròng tăng thêm
              </Tooltip>
            ),
            dataIndex: 'netIncrementalGrossProfit',
            width: 170,
            align: 'right',
            render: (v: number | null, r) =>
              v === null ? (
                '—'
              ) : (
                <Flex vertical align="flex-end">
                  <span style={{ color: v < 0 ? BRAND.red : undefined }}>
                    <MoneyText value={v} />
                  </span>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }} className="rs-num">
                    {r.netCiLow !== null && r.netCiHigh !== null
                      ? `${formatVnd(r.netCiLow)} … ${formatVnd(r.netCiHigh)}`
                      : 'chưa có khoảng tin cậy'}
                  </Typography.Text>
                </Flex>
              ),
          },
          {
            title: 'Sụt sau KM',
            dataIndex: 'postPromoDipPct',
            width: 96,
            align: 'right',
            render: (v: number | null) => <span className="rs-num">{pct(v)}</span>,
          },
          {
            title: 'Tăng trưởng',
            dataIndex: 'growthTier',
            width: 130,
            render: (v: string | null) => (v ? (TANG_TRUONG[v] ?? v) : '—'),
          },
          {
            title: 'Kết luận',
            dataIndex: 'outcomeStatus',
            width: 170,
            render: (v: string) => {
              const l = labelOr(KET_QUA_KM, v, { label: v, tone: 'neutral' })
              return <BrandTag tone={l.tone}>{l.label}</BrandTag>
            },
          },
          {
            title: 'An toàn tài chính',
            dataIndex: 'financialSafety',
            width: 170,
            render: (v: string) => {
              const l = labelOr(AN_TOAN_TAI_CHINH, v, { label: v, tone: 'red' })
              return <BrandTag tone={l.tone}>{l.label}</BrandTag>
            },
          },
        ]}
      />
    </PageContainer>
  )
}
