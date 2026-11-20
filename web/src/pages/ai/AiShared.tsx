import { CheckCircleOutlined, CloseCircleOutlined, EditOutlined, RobotOutlined } from '@ant-design/icons'
import { Alert, Collapse, Flex, Tooltip, Typography } from 'antd'
import { Link } from 'react-router'
import type { AiCheDoModule, AiEnvelopeMeta, AiPhanHoi } from '../../api/types.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { formatInstant, formatLocalDate } from '../../domain/date.ts'
import { thongDiepAi } from './aiThongDiep.ts'

/**
 * Khung thông tin đầu MỌI màn hình AI (CLAUDE.md §10, INV-02, INV-11) — viết cho chủ cửa hàng / nhân viên (20/11/2026):
 * số liệu ước tính hay thật, cập nhật lúc nào, dựa trên số bán tới ngày nào; kết quả cũ thì nói cách xử lý; "Điều cần
 * biết" diễn giải cảnh báo của AI thành câu dễ hiểu + việc nên làm. Thông tin kỹ thuật (mô hình, nguồn, cảnh báo gốc)
 * gấp trong "Chi tiết kỹ thuật". AI chỉ đề xuất — mọi hành động do người có quyền duyệt.
 */
export function AiEnvelopeBanner({ meta }: { meta: AiEnvelopeMeta }) {
  const thongDiep = thongDiepAi(meta)
  const facts = (
    <Flex gap="2px 16px" wrap style={{ fontSize: 13 }}>
      <span>
        Cập nhật lúc <b className="rs-num">{formatInstant(meta.generatedAt)}</b>
      </span>
      {meta.dataAsOf ? (
        <span>
          Theo số bán tới ngày <b className="rs-num">{formatLocalDate(meta.dataAsOf)}</b>
        </span>
      ) : null}
      <span>AI chỉ gợi ý — người có quyền xem và duyệt mới thực hiện</span>
    </Flex>
  )
  return (
    <Flex vertical gap={8}>
      {meta.isSynthetic ? (
        <Alert
          type="warning"
          showIcon
          role="note"
          title="Số liệu AI đang là ước tính — xem như gợi ý tham khảo"
          description={
            <Flex vertical gap={4}>
              <span>
                Cửa hàng chưa có đủ số bán thật, nên AI dựa trên số bán ước tính và kinh nghiệm bán lẻ chung.
                Hãy kiểm tra lại trước khi duyệt; AI sẽ chính xác dần khi cửa hàng bán thật.
              </span>
              {facts}
            </Flex>
          }
        />
      ) : (
        <Alert type="info" showIcon role="note" title="Gợi ý của AI" description={facts} />
      )}
      {meta.stale ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          title="Kết quả AI đã cũ — số liệu có thể không còn đúng"
          description={
            <span>
              Lần cập nhật cuối: {formatInstant(meta.generatedAt)} (quá {meta.soGioCanhBao} giờ). AI tự chạy
              lúc 2 giờ sáng mỗi ngày — máy chủ cần bật lúc đó. Muốn cập nhật ngay:{' '}
              <Link to="/ai/van-hanh">AI › Vận hành AI</Link> → "Chạy AI ngay".
            </span>
          }
        />
      ) : null}
      {thongDiep.length ? (
        <Alert
          type={thongDiep.some((t) => t.loai === 'warning') ? 'warning' : 'info'}
          showIcon
          role="note"
          title="Điều cần biết"
          description={
            <ul style={{ margin: 0, paddingInlineStart: 18 }}>
              {thongDiep.map((t) => (
                <li key={t.noiDung}>
                  {t.noiDung}
                  {t.viec ? (
                    <>
                      {' '}
                      <Link to={t.viec.den}>{t.viec.nhan} →</Link>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      {meta.warnings.length ? (
        <Collapse
          size="small"
          ghost
          items={[
            {
              key: 'w',
              label: (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Chi tiết kỹ thuật (cho người quản trị hệ thống)
                </Typography.Text>
              ),
              children: (
                <Flex vertical gap={4} style={{ fontSize: 12 }}>
                  <Typography.Text type="secondary">
                    {meta.moduleId} · mô hình <span className="rs-mono">{meta.modelVersion}</span> · nguồn{' '}
                    <span className="rs-mono">{meta.provenance}</span>
                  </Typography.Text>
                  <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                    {meta.warnings.map((w) => (
                      <li key={w}>
                        <Typography.Text type="secondary">{w}</Typography.Text>
                      </li>
                    ))}
                  </ul>
                </Flex>
              ),
            },
          ]}
        />
      ) : null}
    </Flex>
  )
}

/** Huy hiệu ngắn cho thẻ/khối dùng dữ liệu AI. */
export function SyntheticBadge({ meta }: { meta: AiEnvelopeMeta | null | undefined }) {
  if (!meta) return null
  return (
    <Flex gap={6} wrap>
      {meta.isSynthetic ? (
        <BrandTag tone="orange" icon={<RobotOutlined />}>
          Số liệu ước tính
        </BrandTag>
      ) : null}
      {meta.stale ? <BrandTag tone="red">Kết quả AI đã cũ</BrandTag> : null}
    </Flex>
  )
}

/** Đường dẫn chứng từ do việc duyệt tạo ra. */
export function ChungTuTaoLink({ ma }: { ma: string }) {
  const to = ma.startsWith('DHN')
    ? `/giao-dich/dat-hang-nhap/${ma}`
    : ma.startsWith('KM')
      ? `/khuyen-mai/${ma}`
      : null
  return to ? (
    <Link to={to} className="rs-mono">
      {ma}
    </Link>
  ) : (
    <span className="rs-mono">{ma}</span>
  )
}

/** Trạng thái xử lý của một đề xuất (AI_phan_hoi mới nhất). */
export function PhanHoiTag({ phanHoi }: { phanHoi: AiPhanHoi | null }) {
  if (!phanHoi) return <BrandTag tone="neutral">Chờ duyệt</BrandTag>
  const who = `${phanHoi.tenNguoiDung} · ${formatInstant(phanHoi.thoiDiem)}`
  const tag =
    phanHoi.hanhDong === 'TU_CHOI' ? (
      <BrandTag tone="red" icon={<CloseCircleOutlined />}>
        Đã từ chối
      </BrandTag>
    ) : phanHoi.hanhDong === 'SUA' ? (
      <BrandTag tone="green" icon={<EditOutlined />}>
        Đã duyệt (sửa)
      </BrandTag>
    ) : (
      <BrandTag tone="green" icon={<CheckCircleOutlined />}>
        Đã duyệt
      </BrandTag>
    )
  return (
    <Flex vertical gap={2} align="flex-start">
      <Tooltip title={phanHoi.lyDo ? `${who} — ${phanHoi.lyDo}` : who}>{tag}</Tooltip>
      {phanHoi.maChungTuTao ? <ChungTuTaoLink ma={phanHoi.maChungTuTao} /> : null}
    </Flex>
  )
}

/** S6: module đang chạy ngầm — chỉ người duyệt AI thấy để so với thực tế; duyệt / từ chối bị khóa. */
export function CheDoNgamBanner({ cheDo }: { cheDo?: AiCheDoModule }) {
  if (!cheDo || cheDo.cheDo !== 'NGAM') return null
  return (
    <Alert
      type="warning"
      showIcon
      title="Đang chạy ngầm — đề xuất chưa hiện cho nhân viên"
      description={
        <span>
          AI vẫn tính mỗi đêm để so với thực tế{cheDo.macDinh ? ' (mặc định khi đã bán thật)' : ''}; chưa
          duyệt / từ chối được. Bật "Hiện" ở <Link to="/ai/van-hanh">Vận hành AI</Link> khi số so sánh đủ tốt.
        </span>
      }
    />
  )
}
