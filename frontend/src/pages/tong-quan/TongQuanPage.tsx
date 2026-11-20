import { ArrowDownOutlined, ArrowUpOutlined, RobotOutlined, WarningOutlined } from '@ant-design/icons'
import { Alert, Card, Col, Flex, Row, Segmented, Skeleton, Table, Typography } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { useDatHangNhacViec, useTongQuan } from '../../api/hooks.ts'
import type { KpiNgay, TongQuan } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DailyChart } from '../../components/charts/DailyChart.tsx'
import { compactVnd } from '../../components/charts/chartScale.ts'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { formatLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { SyntheticBadge } from '../ai/AiShared.tsx'
import { deltaPct } from './deltaPct.ts'

function Delta({
  today,
  yesterday,
  upIsGood = true,
}: {
  today: number
  yesterday: number
  upIsGood?: boolean
}) {
  const pct = deltaPct(today, yesterday)
  if (pct === null) return <Typography.Text type="secondary">Hôm qua chưa có số liệu</Typography.Text>
  const good = pct === 0 ? null : pct > 0 === upIsGood
  const color = good === null ? BRAND.textSecondary : good ? BRAND.green : BRAND.red
  return (
    <span style={{ color }} className="rs-num">
      {pct > 0 ? <ArrowUpOutlined /> : pct < 0 ? <ArrowDownOutlined /> : null} {pct.toLocaleString('vi-VN')}%
      so với hôm qua
    </span>
  )
}

function KpiTiles({ homNay, homQua }: { homNay: KpiNgay; homQua: KpiNgay }) {
  const tiles: Array<{
    key: string
    label: string
    value: string
    today: number
    yesterday: number
    upIsGood?: boolean
  }> = [
    {
      key: 'doanhThu',
      label: 'Doanh thu',
      value: formatVnd(homNay.doanhThu),
      today: homNay.doanhThu,
      yesterday: homQua.doanhThu,
    },
    {
      key: 'soDon',
      label: 'Số đơn',
      value: homNay.soDon.toLocaleString('vi-VN'),
      today: homNay.soDon,
      yesterday: homQua.soDon,
    },
    {
      key: 'traHang',
      label: 'Trả hàng',
      value: formatVnd(homNay.traHang),
      today: homNay.traHang,
      yesterday: homQua.traHang,
      upIsGood: false,
    },
    {
      key: 'doanhThuThuan',
      label: 'Doanh thu thuần',
      value: formatVnd(homNay.doanhThuThuan),
      today: homNay.doanhThuThuan,
      yesterday: homQua.doanhThuThuan,
    },
  ]
  if (homNay.laiGop !== undefined && homQua.laiGop !== undefined)
    tiles.push({
      key: 'laiGop',
      label: 'Lãi gộp',
      value: formatVnd(homNay.laiGop),
      today: homNay.laiGop,
      yesterday: homQua.laiGop,
    })
  return (
    <Row gutter={[16, 16]} role="list" aria-label="Kết quả bán hàng hôm nay">
      {tiles.map((t) => (
        <Col
          key={t.key}
          xs={12}
          md={8}
          xl={tiles.length === 5 ? undefined : 6}
          flex={tiles.length === 5 ? '1 1 0' : undefined}
          role="listitem"
        >
          <Card size="small" style={{ height: '100%' }}>
            <Typography.Text type="secondary">{t.label}</Typography.Text>
            <div
              style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.3 }}
              className="rs-num"
              data-testid={`kpi-${t.key}`}
            >
              {t.value}
            </div>
            <div style={{ fontSize: 12 }}>
              <Delta today={t.today} yesterday={t.yesterday} upIsGood={t.upIsGood} />
            </div>
          </Card>
        </Col>
      ))}
    </Row>
  )
}

function RevenueCard({ data }: { data: TongQuan }) {
  const [days, setDays] = useState<7 | 30>(30)
  const rows = data.doanhThu30Ngay.slice(-days)
  const hasSim = rows.some((r) => r.moPhong)
  const firstReal = data.doanhThu30Ngay.find((r) => !r.moPhong)?.ngay
  return (
    <Card
      size="small"
      title="Doanh thu theo ngày"
      extra={
        <Segmented
          size="small"
          value={days}
          onChange={(v) => setDays(v as 7 | 30)}
          options={[
            { value: 7, label: '7 ngày' },
            { value: 30, label: '30 ngày' },
          ]}
          aria-label="Khoảng thời gian"
        />
      }
    >
      <DailyChart
        title="Doanh thu theo ngày"
        kind="column"
        valueLabel="Doanh thu"
        formatValue={(v) => formatVnd(v)}
        formatTick={compactVnd}
        groups={[
          { key: 'that', label: 'Hóa đơn thật', color: BRAND.green },
          { key: 'moPhong', label: 'Mô phỏng (chưa có hóa đơn)', color: BRAND.chartAlt, textured: true },
        ]}
        points={rows.map((r) => ({ ngay: r.ngay, value: r.doanhThu, group: r.moPhong ? 'moPhong' : 'that' }))}
        footer={
          hasSim ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Trước {firstReal ? formatLocalDate(firstReal) : 'ngày khởi tạo'} cửa hàng chưa có hóa đơn trên
              hệ thống: cột vân chéo là số liệu <b>mô phỏng</b> (dữ liệu huấn luyện AI, dời ngày cho khớp
              lịch), chỉ để minh họa — không phải doanh thu thật.
            </Typography.Text>
          ) : null
        }
      />
    </Card>
  )
}

function AlertsCard({ data }: { data: TongQuan }) {
  const c = data.canhBao
  const { can } = usePermissions()
  const dh = useDatHangNhacViec(can('BAN_HANG')).data
  return (
    <Card
      size="small"
      title={
        <span>
          <WarningOutlined style={{ color: BRAND.orange }} /> Cảnh báo kho
        </span>
      }
      style={{ height: '100%' }}
    >
      <Flex vertical gap={12}>
        <div>
          <Flex justify="space-between">
            <Typography.Text strong>Hết hàng</Typography.Text>
            <Link to="/hang-hoa?tonKho=HET_HANG">{c.soHetHang.toLocaleString('vi-VN')} mặt hàng</Link>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {c.hetHang.map((h, i) => (
              <span key={h.maSKU}>
                {i ? ', ' : ''}
                <Link to={`/hang-hoa/${h.maSKU}`}>{h.tenSanPham}</Link>
              </span>
            ))}
            {c.soHetHang > c.hetHang.length ? '…' : ''}
          </Typography.Text>
        </div>
        {dh ? (
          <div>
            <Flex justify="space-between">
              <Typography.Text strong>Đơn đặt đang giữ hàng</Typography.Text>
              <Link to="/giao-dich/dat-hang?trangThai=DA_XAC_NHAN">
                {dh.dangGiu.toLocaleString('vi-VN')} đơn
              </Link>
            </Flex>
            <Typography.Text type={dh.quaHen ? 'danger' : 'secondary'} style={{ fontSize: 13 }}>
              Đến hẹn hôm nay {dh.denHanHomNay} · quá hẹn {dh.quaHen}
              {dh.quaHen ? ' — gọi khách hoặc hủy đơn để trả hàng về bán' : ''}
            </Typography.Text>
          </div>
        ) : null}
        <div>
          <Flex justify="space-between">
            <Typography.Text strong>Khách hỏi mà hết hàng hôm nay</Typography.Text>
            <Link to="/bao-cao/khach-hoi-het-hang">
              {data.khachHoiHetHang.homNay.toLocaleString('vi-VN')} lần
            </Link>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {data.khachHoiHetHang.top.length
              ? data.khachHoiHetHang.top.map((h, i) => (
                  <span key={h.maSKU ?? `mo-ta-${h.ten}`}>
                    {i ? ', ' : ''}
                    {h.maSKU ? <Link to={`/hang-hoa/${h.maSKU}`}>{h.ten}</Link> : `${h.ten} (chưa bán)`}
                    {h.soLan > 1 ? ` ×${h.soLan}` : ''}
                  </span>
                ))
              : 'Chưa có — thu ngân bấm F7 trên màn bán hàng khi khách hỏi mà không có hàng.'}
          </Typography.Text>
        </div>
        <div>
          <Flex justify="space-between">
            <Typography.Text strong>Lô sắp hết hạn</Typography.Text>
            <Link to="/bao-cao/hang-hoa?tab=han-su-dung">{c.soLoSapHetHan.toLocaleString('vi-VN')} lô</Link>
          </Flex>
          {c.sapHetHan.length ? (
            <Table
              size="small"
              pagination={false}
              rowKey="maLoHang"
              dataSource={c.sapHetHan}
              columns={[
                {
                  title: 'Hàng',
                  dataIndex: 'tenSanPham',
                  render: (t: string, r) => <Link to={`/hang-hoa/${r.maSKU}`}>{t}</Link>,
                },
                {
                  title: 'HSD',
                  dataIndex: 'hanSuDung',
                  width: 96,
                  render: (d: string) => <DateText date={d} />,
                },
                {
                  title: 'Tồn',
                  dataIndex: 'soLuongTon',
                  width: 64,
                  align: 'right',
                  render: (q: string) => <QtyText value={q} />,
                },
              ]}
            />
          ) : (
            <Typography.Text type="secondary">Không có lô nào sắp hết hạn.</Typography.Text>
          )}
        </div>
        {c.soLoHetHanChoHuy ? (
          <Alert
            type="error"
            showIcon
            title={
              <span>
                {c.soLoHetHanChoHuy.toLocaleString('vi-VN')} lô đã hết hạn còn tồn — chờ{' '}
                <Link to="/hang-hoa/xuat-huy">xuất hủy</Link>
              </span>
            }
          />
        ) : null}
      </Flex>
    </Card>
  )
}

function AiCard({ data }: { data: TongQuan }) {
  const ai = data.ai
  if (!ai) return null
  const meta = ai.modules.find((m) => m.meta)?.meta
  const items = [
    { to: '/ai/de-xuat-nhap-hang', label: 'Đề xuất nhập hàng chờ duyệt', n: ai.choDuyet.nhapHang },
    { to: '/ai/de-xuat-giam-gia', label: 'Đề xuất giảm giá chờ duyệt', n: ai.choDuyet.giamGia },
    {
      to: '/ai/canh-bao-ton-kho',
      label: 'Cảnh báo tồn kho ưu tiên (hết hàng / sắp hết)',
      n: ai.canhBaoUuTien,
    },
  ]
  return (
    <Card
      size="small"
      title={
        <span>
          <RobotOutlined style={{ color: BRAND.green }} /> Việc AI cần bạn duyệt
        </span>
      }
      style={{ height: '100%' }}
    >
      <Flex vertical gap={8}>
        <SyntheticBadge meta={meta} />
        {items.map((i) => (
          <Flex key={i.to} justify="space-between" align="center">
            <Link to={i.to}>{i.label}</Link>
            <BrandTag tone={i.n ? 'orange' : 'neutral'}>{i.n.toLocaleString('vi-VN')}</BrandTag>
          </Flex>
        ))}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          AI chỉ đề xuất. Duyệt nhập hàng tạo đơn đặt hàng nháp; duyệt giảm giá tạo khuyến mại nháp — chưa có
          gì thay đổi cho tới khi bạn gửi đơn / kích hoạt.
        </Typography.Text>
      </Flex>
    </Card>
  )
}

export function TongQuanPage() {
  const q = useTongQuan()
  const { can } = usePermissions()
  const data = q.data
  return (
    <PageContainer
      title="Tổng quan"
      description={
        data ? `Hôm nay ${formatLocalDate(data.homNay.ngay)} · số liệu từ hóa đơn thật` : undefined
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!data && q.isPending ? <Skeleton active paragraph={{ rows: 8 }} /> : null}
      {data ? (
        <>
          <KpiTiles homNay={data.homNay} homQua={data.homQua} />
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={16}>
              <RevenueCard data={data} />
            </Col>
            <Col xs={24} xl={8}>
              {data.ai ? <AiCard data={data} /> : <AlertsCard data={data} />}
            </Col>
          </Row>
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={data.ai ? 16 : 24}>
              <Card
                size="small"
                title="Top 10 hàng bán chạy 7 ngày qua"
                extra={
                  data.top7NgayCoMoPhong ? <BrandTag tone="orange">Gồm số liệu mô phỏng</BrandTag> : null
                }
              >
                {data.top7Ngay.length ? (
                  <Table
                    size="small"
                    pagination={false}
                    rowKey="maSKU"
                    dataSource={data.top7Ngay}
                    columns={[
                      { title: '#', width: 40, render: (_v, _r, i) => i + 1 },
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
                        width: 140,
                        render: (v: number) => <MoneyText value={v} />,
                      },
                    ]}
                  />
                ) : (
                  <EmptyState title="Chưa có hàng bán trong 7 ngày qua" />
                )}
              </Card>
            </Col>
            {data.ai ? (
              <Col xs={24} xl={8}>
                <AlertsCard data={data} />
              </Col>
            ) : null}
          </Row>
          {can('BAO_CAO_XEM') ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Số liệu hôm nay trùng với <Link to="/bao-cao/cuoi-ngay">Báo cáo cuối ngày</Link>.
            </Typography.Text>
          ) : null}
        </>
      ) : null}
    </PageContainer>
  )
}
