import { CheckCircleOutlined, CloseCircleOutlined, EditOutlined, RobotOutlined } from '@ant-design/icons'
import { Alert, Collapse, Flex, Tooltip, Typography } from 'antd'
import { Link } from 'react-router'
import type { AiCheDoModule, AiEnvelopeMeta, AiPhanHoi } from '../../api/types.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { formatInstant, formatLocalDate } from '../../domain/date.ts'

/**
 * Nhãn nguồn gốc cho MỌI màn hình AI (CLAUDE.md §10, INV-02, INV-11): huy hiệu "Dữ liệu mô phỏng", thời điểm sinh,
 * dữ liệu tới ngày, model, cảnh báo dữ liệu cũ (> Cau_hinh.ai.soGioCanhBaoDuLieuCu giờ, cờ do máy chủ tính) và
 * cảnh báo của chính module AI. AI chỉ đề xuất — mọi hành động do người có quyền duyệt.
 */
export function AiEnvelopeBanner({ meta }: { meta: AiEnvelopeMeta }) {
  const facts = (
    <Flex gap="2px 16px" wrap style={{ fontSize: 13 }}>
      <span>
        Sinh lúc <b className="rs-num">{formatInstant(meta.generatedAt)}</b>
      </span>
      <span>
        Dữ liệu tới <b className="rs-num">{meta.dataAsOf ? formatLocalDate(meta.dataAsOf) : '—'}</b>
      </span>
      <span>
        Ngày đánh giá <b className="rs-num">{formatLocalDate(meta.evaluationDate)}</b>
      </span>
      <span>
        Model <span className="rs-mono">{meta.modelVersion}</span>
      </span>
      <span>Chỉ đề xuất — cần người có quyền duyệt</span>
    </Flex>
  )
  return (
    <Flex vertical gap={8}>
      {meta.isSynthetic ? (
        <Alert
          type="warning"
          showIcon
          role="note"
          title="Dữ liệu mô phỏng — AI được huấn luyện trên dữ liệu giả lập, chưa phải số liệu thật của cửa hàng"
          description={facts}
        />
      ) : (
        <Alert type="info" showIcon role="note" title="Đề xuất của AI" description={facts} />
      )}
      {meta.stale ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          title={`Kết quả AI cũ hơn ${meta.soGioCanhBao} giờ (AI_OUTPUT_STALE)`}
          description={`Sinh lúc ${formatInstant(meta.generatedAt)}. Số liệu có thể không còn đúng — kiểm tra lịch chạy AI 02:00 hằng ngày.`}
        />
      ) : null}
      {meta.warnings.length ? (
        <Collapse
          size="small"
          items={[
            {
              key: 'w',
              label: `Cảnh báo của module ${meta.moduleId} (${meta.warnings.length})`,
              children: (
                <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                  {meta.warnings.map((w) => (
                    <li key={w}>
                      <Typography.Text type="secondary">{w}</Typography.Text>
                    </li>
                  ))}
                </ul>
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
          Dữ liệu mô phỏng
        </BrandTag>
      ) : null}
      {meta.stale ? <BrandTag tone="red">Cũ hơn {meta.soGioCanhBao} giờ</BrandTag> : null}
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
