/**
 * Vận hành AI (Phase 6 · S6) — chủ dự án chốt 18/11/2026: đề xuất AI-02/03/04 chạy ngầm tới khi quản lý bật từng module
 * (kèm bảng so đề xuất ngầm với thực tế); máy chủ chạy AI lúc 02:00 + nút "Chạy AI ngay"; chấm điểm hằng tuần, theo dõi
 * lệch dữ liệu; huấn luyện lại khi đủ 90 ngày hóa đơn, mô hình mới chỉ dùng khi tốt hơn ≥ 8 tuần và quản lý bật.
 */
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Flex,
  Row,
  Skeleton,
  Switch,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import { useAiVanHanh, useChayAi, useDoiCheDoAi, useDoiMoHinhDuBao } from '../../api/hooks.ts'
import { AI_MODULE_DE_XUAT, type AiChapNhan, type AiModuleDeXuat } from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DateText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'

const TEN: Record<AiModuleDeXuat, string> = {
  'AI-02': 'Cảnh báo tồn kho',
  'AI-03': 'Đề xuất giảm giá',
  'AI-04': 'Đề xuất nhập hàng',
}

interface TheoDoi {
  generatedAt?: string
  dataAsOf?: string | null
  archivedDays?: Record<string, number>
  shadow?: {
    'AI-02'?: {
      daysEvaluated: number
      recall: number | null
      precision: number | null
      gatePassed: boolean | null
    }
    'AI-03'?: { lotsEvaluated: number; maeUnits: number | null; biasPct: number | null }
    'AI-04'?: { urgentEvaluated: number; urgentStockoutRate: number | null }
  }
  forecastWeekly?: Array<{ week: string; points: number; wape: number | null }>
  drift?: {
    status: string
    minDays?: number
    realDays?: number
    features: Record<string, { psi: number; level: string }>
  }
  retrain?: {
    realDays: number
    minDays: number
    due: boolean
    activeModel: string
    candidate: null | {
      file: string
      trainDataEnd: string
      eligible?: boolean
      comparison?: {
        weeks: number
        minWeeks: number
        reason?: string | null
        candidate?: { wape: number | null }
        active?: { wape: number | null }
      }
    }
  }
}

const pct = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined
    ? '—'
    : `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: digits })}%`

const TEN_DAC_TRUNG: Record<string, string> = {
  luongBanNgayMatHang: 'Lượng bán / ngày / mặt hàng',
  tyTrongNhomHang: 'Tỷ trọng nhóm hàng',
  tyLeNgayCoKhuyenMai: 'Tỷ lệ ngày có khuyến mại',
}
const MUC_LECH: Record<string, { label: string; tone: 'green' | 'orange' | 'red' }> = {
  ON_DINH: { label: 'Ổn định', tone: 'green' },
  VUA: { label: 'Lệch vừa', tone: 'orange' },
  LON: { label: 'Lệch lớn', tone: 'red' },
}

export function VanHanhAiPage() {
  const { message } = App.useApp()
  const { can } = usePermissions()
  const canManage = can('AI_DUYET')
  const q = useAiVanHanh()
  const run = useChayAi()
  const mode = useDoiCheDoAi()
  const model = useDoiMoHinhDuBao()
  const d = q.data
  const t = (d?.theoDoi ?? null) as TheoDoi | null
  /** Máy chủ không chạy Python (Render): AI chạy trên máy tại cửa hàng, kết quả đẩy lên DB (DMC-31). */
  const mayCuaHang = d?.luotChay?.noiChay === 'MAY_CUA_HANG'
  const err = (e: unknown) => message.error(e instanceof Error ? e.message : String(e))

  const soSanh = (m: AiModuleDeXuat): string => {
    const s = t?.shadow
    if (m === 'AI-02' && s?.['AI-02'])
      return s['AI-02'].daysEvaluated
        ? `${s['AI-02'].daysEvaluated} ngày đã kiểm · bắt được ${pct(s['AI-02'].recall)} lần hết hàng thật (cần ≥ 80%) · đúng ${pct(s['AI-02'].precision)} cảnh báo (cần ≥ 50%)`
        : 'Chưa có ngày nào đủ để so với thực tế'
    if (m === 'AI-03' && s?.['AI-03'])
      return s['AI-03'].lotsEvaluated
        ? `${s['AI-03'].lotsEvaluated} lô đã tới hạn · sai số lượng bán dự kiến ${s['AI-03'].maeUnits?.toLocaleString('vi-VN')} sp/lô · lệch ${s['AI-03'].biasPct ?? '—'}%`
        : 'Chưa có lô nào tới hạn để so'
    if (m === 'AI-04' && s?.['AI-04'])
      return s['AI-04'].urgentEvaluated
        ? `${s['AI-04'].urgentEvaluated} đề xuất "nhập gấp" đã kiểm · ${pct(s['AI-04'].urgentStockoutRate)} thật sự hết hàng trước khi hàng về`
        : 'Chưa có đề xuất "nhập gấp" nào đủ để so'
    return 'Chưa có dữ liệu theo dõi'
  }

  return (
    <PageContainer
      title="Vận hành AI"
      description="AI chạy lúc nào, bật / tắt hiện đề xuất cho nhân viên, AI đoán đúng tới đâu so với thực tế."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <Skeleton active /> : null}
      {d ? (
        <Flex vertical gap={16}>
          <Card size="small" title="Lượt chạy AI">
            <Flex vertical gap={8}>
              {d.luotChay ? (
                <Descriptions size="small" column={{ xs: 1, md: 3 }}>
                  <Descriptions.Item label="Trạng thái">
                    {d.luotChay.dangChay ? (
                      <BrandTag tone="orange">Đang chạy</BrandTag>
                    ) : d.luotChay.thanhCong === false ? (
                      <BrandTag tone="red">Lần trước lỗi</BrandTag>
                    ) : (
                      <BrandTag tone="green">Sẵn sàng</BrandTag>
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="Chạy hằng ngày">
                    {d.luotChay.lichHangNgay
                      ? `${d.luotChay.lichHangNgay} (giờ VN)${mayCuaHang ? ' · trên máy tính tại cửa hàng' : ''}`
                      : 'Chưa bật hẹn giờ'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Lần kế tiếp">
                    {d.luotChay.lanChayTiepTheo ? <DateText instant={d.luotChay.lanChayTiepTheo} /> : '—'}
                  </Descriptions.Item>
                  {d.luotChay.thongBao ? (
                    <Descriptions.Item label="Ghi chú" span={3}>
                      {d.luotChay.thongBao}
                    </Descriptions.Item>
                  ) : null}
                </Descriptions>
              ) : (
                <Alert
                  type="info"
                  showIcon
                  title="Máy chủ chưa bật lớp AI (RSMART_AI_SCHEDULE / RSMART_AI_PYTHON) — khi bật, AI tự chạy lúc 02:00 mỗi đêm."
                />
              )}
              {d.ketQuaChayCuoi ? (
                <Typography.Text type={d.ketQuaChayCuoi.ok ? 'secondary' : 'danger'}>
                  Lượt chạy cuối: {d.ketQuaChayCuoi.ok ? 'thành công' : 'có lỗi'}
                  {d.ketQuaChayCuoi.finishedAt ? (
                    <>
                      {' '}
                      lúc <DateText instant={d.ketQuaChayCuoi.finishedAt} />
                    </>
                  ) : null}
                  {Object.entries(d.ketQuaChayCuoi.modules)
                    .filter(([, v]) => !v.ok)
                    .map(([k, v]) => ` · ${k}: ${v.error ?? 'lỗi'}`)
                    .join('')}
                </Typography.Text>
              ) : null}
              {canManage && mayCuaHang ? (
                <Alert
                  type="info"
                  showIcon
                  title="Máy chủ này không chạy AI — lớp AI chạy trên máy tính tại cửa hàng và tự đẩy kết quả lên đây."
                  description={
                    <>
                      Chạy ngay (ví dụ khi demo): trên máy tính tại cửa hàng gõ{' '}
                      <Typography.Text code>cd backend && npm run ai-atlas</Typography.Text> — khoảng 30 giây
                      sau kết quả mới hiện ở các màn AI.
                    </>
                  }
                />
              ) : canManage ? (
                <Flex gap={8} wrap>
                  <Button
                    type="primary"
                    loading={run.isPending}
                    disabled={!d.luotChay || d.luotChay.dangChay}
                    onClick={() =>
                      run.mutate('HANG_NGAY', {
                        onSuccess: () => void message.success('Đã bắt đầu chạy AI'),
                        onError: err,
                      })
                    }
                  >
                    Chạy AI ngay
                  </Button>
                  <Tooltip title="Chỉ huấn luyện khi đủ 90 ngày hóa đơn thật; mô hình mới chỉ được dùng khi tốt hơn ≥ 8 tuần và quản lý bật">
                    <Button
                      disabled={!d.luotChay || d.luotChay.dangChay || !t?.retrain?.due}
                      onClick={() =>
                        run.mutate('HUAN_LUYEN', {
                          onSuccess: () => void message.success('Đã bắt đầu huấn luyện lại'),
                          onError: err,
                        })
                      }
                    >
                      Huấn luyện lại
                    </Button>
                  </Tooltip>
                </Flex>
              ) : null}
            </Flex>
          </Card>

          <Card size="small" title="Chế độ đề xuất & so với thực tế">
            <Table
              size="small"
              rowKey="m"
              pagination={false}
              dataSource={AI_MODULE_DE_XUAT.map((m) => ({ m }))}
              columns={[
                { title: 'Module', render: (_v, r) => `${TEN[r.m]} (${r.m})`, width: 220 },
                {
                  title: 'Hiện đề xuất',
                  width: 200,
                  render: (_v, r) => {
                    const c = d.cheDo[r.m]
                    return (
                      <Flex vertical>
                        <Switch
                          checked={c.cheDo === 'HIEN'}
                          disabled={!canManage}
                          loading={mode.isPending && mode.variables?.module === r.m}
                          checkedChildren="Hiện"
                          unCheckedChildren="Ngầm"
                          onChange={(on) =>
                            mode.mutate(
                              { module: r.m, cheDo: on ? 'HIEN' : 'NGAM' },
                              {
                                onError: err,
                                onSuccess: () =>
                                  void message.success(
                                    on ? 'Đã bật hiện đề xuất' : 'Đã chuyển sang chạy ngầm',
                                  ),
                              },
                            )
                          }
                          aria-label={`Hiện đề xuất ${TEN[r.m]}`}
                        />
                        {c.macDinh ? (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            mặc định (chưa ai chọn)
                          </Typography.Text>
                        ) : null}
                      </Flex>
                    )
                  },
                },
                { title: 'Đề xuất ngầm so với thực tế', render: (_v, r) => soSanh(r.m) },
              ]}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Chạy ngầm: AI vẫn tính và lưu lại mỗi đêm để so với những gì xảy ra sau đó; nhân viên chưa thấy
              đề xuất, chỉ người duyệt AI xem được. Khi số so sánh đủ tốt, bật "Hiện".
            </Typography.Text>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card size="small" title="Tỷ lệ chấp nhận đề xuất">
                <Table<AiChapNhan>
                  size="small"
                  rowKey="moduleId"
                  pagination={false}
                  dataSource={d.chapNhan}
                  columns={[
                    { title: 'Module', render: (_v, r) => TEN[r.moduleId] },
                    {
                      title: 'Duyệt / sửa / từ chối',
                      render: (_v, r) => `${r.duyet} / ${r.sua} / ${r.tuChoi}`,
                    },
                    { title: '28 ngày', align: 'right', render: (_v, r) => pct(r.tyLeChapNhan28) },
                    {
                      title: 'Lý do từ chối nhiều nhất',
                      render: (_v, r) =>
                        r.lyDoTuChoi[0] ? `${r.lyDoTuChoi[0].lyDo} (${r.lyDoTuChoi[0].soLan})` : '—',
                    },
                  ]}
                />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title="Sai số dự báo theo tuần (dự báo đã hiển thị, bước 1–7)">
                {t?.forecastWeekly?.length ? (
                  <Table
                    size="small"
                    rowKey="week"
                    pagination={false}
                    dataSource={t.forecastWeekly}
                    columns={[
                      { title: 'Tuần từ', dataIndex: 'week' },
                      { title: 'Số điểm', dataIndex: 'points', align: 'right' },
                      {
                        title: 'Sai số (WAPE)',
                        dataIndex: 'wape',
                        align: 'right',
                        render: (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`),
                      },
                    ]}
                  />
                ) : (
                  <Typography.Text type="secondary">
                    Chưa có tuần nào có hóa đơn thật để chấm.
                  </Typography.Text>
                )}
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title="Lệch dữ liệu (28 ngày gần nhất so với 56 ngày trước)">
                {t?.drift?.status === 'DA_TINH' ? (
                  <Table
                    size="small"
                    rowKey="k"
                    pagination={false}
                    dataSource={Object.entries(t.drift.features).map(([k, v]) => ({ k, ...v }))}
                    columns={[
                      { title: 'Dữ liệu', render: (_v, r) => TEN_DAC_TRUNG[r.k] ?? r.k },
                      { title: 'PSI', dataIndex: 'psi', align: 'right' },
                      {
                        title: 'Mức',
                        dataIndex: 'level',
                        render: (v: string) => (
                          <BrandTag tone={MUC_LECH[v]?.tone ?? 'neutral'}>{MUC_LECH[v]?.label ?? v}</BrandTag>
                        ),
                      },
                    ]}
                  />
                ) : (
                  <Typography.Text type="secondary">
                    Cần ≥ {t?.drift?.minDays ?? 84} ngày hóa đơn thật
                    {t?.drift?.realDays ? ` (đang có ${t.drift.realDays})` : ''}.
                  </Typography.Text>
                )}
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title="Huấn luyện lại mô hình dự báo">
                {t?.retrain ? (
                  <Flex vertical gap={6}>
                    <Typography.Text>
                      Hóa đơn thật: {t.retrain.realDays}/{t.retrain.minDays} ngày —{' '}
                      {t.retrain.due ? 'đã đến hạn huấn luyện lại hằng tuần' : 'chưa đến hạn'}.
                    </Typography.Text>
                    <Typography.Text type="secondary">
                      Mô hình đang dùng:{' '}
                      <span className="rs-mono">{d.moHinhDuBao ?? t.retrain.activeModel}</span>
                    </Typography.Text>
                    {t.retrain.candidate ? (
                      <Flex vertical gap={4}>
                        <Typography.Text>
                          Mô hình mới <span className="rs-mono">{t.retrain.candidate.file}</span> (dữ liệu tới{' '}
                          {t.retrain.candidate.trainDataEnd}):{' '}
                          {t.retrain.candidate.comparison
                            ? `${t.retrain.candidate.comparison.weeks}/${t.retrain.candidate.comparison.minWeeks} tuần so sánh · sai số ${t.retrain.candidate.comparison.candidate?.wape ?? '—'}% so với ${t.retrain.candidate.comparison.active?.wape ?? '—'}%`
                            : 'chưa so sánh'}
                        </Typography.Text>
                        {canManage ? (
                          <Flex gap={8}>
                            <Button
                              size="small"
                              type="primary"
                              disabled={
                                !t.retrain.candidate.eligible || d.moHinhDuBao === t.retrain.candidate.file
                              }
                              loading={model.isPending}
                              onClick={() =>
                                model.mutate(t.retrain?.candidate?.file ?? null, {
                                  onError: err,
                                  onSuccess: () => void message.success('Đã dùng mô hình mới'),
                                })
                              }
                            >
                              Dùng mô hình mới
                            </Button>
                            {d.moHinhDuBao ? (
                              <Button size="small" onClick={() => model.mutate(null, { onError: err })}>
                                Về mô hình mặc định
                              </Button>
                            ) : null}
                          </Flex>
                        ) : null}
                      </Flex>
                    ) : null}
                  </Flex>
                ) : (
                  <Typography.Text type="secondary">Chưa có dữ liệu theo dõi.</Typography.Text>
                )}
              </Card>
            </Col>
          </Row>
          {t?.generatedAt ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Số theo dõi tính lúc <DateText instant={t.generatedAt} />
              {t.dataAsOf
                ? `, hóa đơn tới ${t.dataAsOf.split('-').reverse().join('/')}`
                : ' (chưa có hóa đơn thật)'}
              .
            </Typography.Text>
          ) : null}
        </Flex>
      ) : null}
    </PageContainer>
  )
}
