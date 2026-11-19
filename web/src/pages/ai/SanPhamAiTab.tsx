import { Card, Col, Descriptions, Flex, Row, Skeleton, Typography } from 'antd'
import { Link } from 'react-router'
import { useAiSanPham } from '../../api/hooks.ts'
import { BRAND } from '../../app/brand.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DailyChart } from '../../components/charts/DailyChart.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { formatInstant, formatLocalDate } from '../../domain/date.ts'
import { PhanHoiTag, SyntheticBadge } from './AiShared.tsx'
import {
  GIAI_THICH_BASELINE,
  LEAD_TIME_STATUS,
  MUC_CANH_BAO,
  NHAN_LICH_SU,
  UU_TIEN_NHAP,
  nhanDuBao,
} from './aiLabels.ts'

const n1 = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })

/** Tab AI trong chi tiết hàng hóa: dự báo AI-01, cảnh báo AI-02, đề xuất nhập AI-04, đề xuất giảm giá theo lô AI-03. */
export function SanPhamAiTab({ maSKU }: { maSKU: string }) {
  const q = useAiSanPham(maSKU)
  if (q.isPending) return <Skeleton active />
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const d = q.data
  const meta = d.duBaoMeta ?? d.canhBaoMeta ?? d.deXuatNhapMeta
  return (
    <Flex vertical gap={12}>
      <Flex gap={8} align="center" wrap>
        <SyntheticBadge meta={meta} />
        {meta ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            AI chạy lúc {formatInstant(meta.generatedAt)} · dữ liệu tới{' '}
            {meta.dataAsOf ? formatLocalDate(meta.dataAsOf) : '—'} · chỉ đề xuất, cần người duyệt
          </Typography.Text>
        ) : null}
      </Flex>
      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Card
            size="small"
            title="Dự báo nhu cầu 7 ngày (AI-01)"
            extra={<Link to={`/ai/du-bao?maSKU=${maSKU}`}>Mở AI-01</Link>}
          >
            {d.duBao && (d.duBao.lichSu.length || d.duBao.duBao.length) ? (
              <DailyChart
                title={`Dự báo ${d.duBao.tenSanPham}`}
                kind="line"
                valueLabel="Số lượng"
                formatValue={n1}
                groups={[
                  {
                    key: 'lichSu',
                    label: NHAN_LICH_SU[d.duBaoNguonLichSu ?? 'MO_PHONG'],
                    color: BRAND.green,
                  },
                  { key: 'duBao', label: nhanDuBao(d.duBaoPhuongPhap), color: BRAND.chartAlt },
                ]}
                points={[
                  ...d.duBao.lichSu.map((p) => ({ ngay: p.ngay, value: p.soLuong, group: 'lichSu' })),
                  ...d.duBao.duBao.map((p) => ({ ngay: p.ngay, value: p.expectedUnits, group: 'duBao' })),
                ]}
              />
            ) : (
              <EmptyState title="AI-01 chưa có dự báo cho mặt hàng này" />
            )}
            {d.duBaoPhuongPhap === 'BASELINE_MA14' ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {GIAI_THICH_BASELINE}
              </Typography.Text>
            ) : null}
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Flex vertical gap={12}>
            <Card size="small" title="Cảnh báo tồn kho (AI-02)">
              {d.canhBao ? (
                <Flex vertical gap={4}>
                  <span>
                    <BrandTag tone={MUC_CANH_BAO[d.canhBao.alertLevel]?.tone ?? 'neutral'}>
                      {MUC_CANH_BAO[d.canhBao.alertLevel]?.label ?? d.canhBao.alertLevel}
                    </BrandTag>{' '}
                    {d.canhBao.runwayDays !== null ? `đủ bán ${n1(d.canhBao.runwayDays)} ngày` : ''}
                  </span>
                  <Typography.Text>{d.canhBao.riskReason}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {d.canhBao.recommendation}
                  </Typography.Text>
                </Flex>
              ) : (
                <Typography.Text type="secondary">Không có cảnh báo.</Typography.Text>
              )}
            </Card>
            <Card
              size="small"
              title="Đề xuất nhập hàng (AI-04)"
              extra={
                d.deXuatNhap ? (
                  <Link to={`/ai/de-xuat-nhap-hang?cheDo=tat-ca&q=${maSKU}`}>Duyệt ở AI-04</Link>
                ) : null
              }
            >
              {d.deXuatNhap ? (
                <Descriptions
                  size="small"
                  column={1}
                  items={[
                    {
                      key: 'p',
                      label: 'Ưu tiên',
                      children: (
                        <BrandTag tone={UU_TIEN_NHAP[d.deXuatNhap.priority]?.tone ?? 'neutral'}>
                          {UU_TIEN_NHAP[d.deXuatNhap.priority]?.label ?? d.deXuatNhap.priority}
                        </BrandTag>
                      ),
                    },
                    {
                      key: 'q',
                      label: 'SL đề xuất',
                      children: (
                        <span className="rs-num">
                          {Number(d.deXuatNhap.recommendedOrderQty).toLocaleString('vi-VN')}{' '}
                          {d.deXuatNhap.donVi?.tenDonVi ?? ''}
                          {d.deXuatNhap.estimatedOrderCost !== undefined ? (
                            <>
                              {' '}
                              · <MoneyText value={d.deXuatNhap.estimatedOrderCost} />
                            </>
                          ) : null}
                        </span>
                      ),
                    },
                    { key: 'ncc', label: 'Nhà cung cấp', children: d.deXuatNhap.tenNhaCungCap ?? '—' },
                    {
                      key: 'lt',
                      label: 'Thời gian giao',
                      children: `${d.deXuatNhap.leadTimeDays ?? '—'} ngày (${LEAD_TIME_STATUS[d.deXuatNhap.leadTimeStatus] ?? d.deXuatNhap.leadTimeStatus})`,
                    },
                    { key: 'r', label: 'Lý do', children: d.deXuatNhap.reason },
                    {
                      key: 's',
                      label: 'Trạng thái',
                      children: <PhanHoiTag phanHoi={d.deXuatNhap.phanHoi} />,
                    },
                  ]}
                />
              ) : (
                <Typography.Text type="secondary">Không có đề xuất.</Typography.Text>
              )}
            </Card>
            {d.deXuatGiamGia.length ? (
              <Card
                size="small"
                title="Đề xuất giảm giá (AI-03)"
                extra={<Link to="/ai/de-xuat-giam-gia">Duyệt ở AI-03</Link>}
              >
                {d.deXuatGiamGia.map((r) => (
                  <Flex key={r.maBanGhi} justify="space-between" gap={8} wrap>
                    <span>
                      {r.maLoHang ? (
                        <>
                          Lô <span className="rs-mono">{r.maLoHang}</span> · HSD{' '}
                          <DateText date={r.hanSuDung} />
                          {r.khungGio ? ` · giờ vàng ${r.khungGio.tu}–${r.khungGio.den}` : ''} ·
                        </>
                      ) : (
                        'Tồn chậm, cả mặt hàng ·'
                      )}{' '}
                      giảm {r.proposedDiscountPct.replace('.', ',')}% →{' '}
                      <MoneyText value={r.discountedPrice} />
                    </span>
                    <PhanHoiTag phanHoi={r.phanHoi} />
                  </Flex>
                ))}
              </Card>
            ) : null}
          </Flex>
        </Col>
      </Row>
    </Flex>
  )
}
