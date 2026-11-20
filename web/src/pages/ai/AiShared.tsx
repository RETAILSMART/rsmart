import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  RobotOutlined,
} from '@ant-design/icons'
import { Button, Flex, Popover, Tooltip, Typography } from 'antd'
import { Link } from 'react-router'
import type { AiCheDoModule, AiEnvelopeMeta, AiPhanHoi } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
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
  const canChuY = meta.isSynthetic || thongDiep.some((t) => t.loai === 'warning')
  const luuY = (
    <Flex vertical gap={6} style={{ maxWidth: 440, fontSize: 13 }}>
      {meta.isSynthetic ? (
        <span>
          <b>Số liệu AI đang là ước tính.</b> Cửa hàng chưa có đủ số bán thật nên AI dựa trên số bán ước tính
          và kinh nghiệm bán lẻ chung — kiểm tra lại trước khi duyệt; AI chính xác dần khi cửa hàng bán thật.
        </span>
      ) : null}
      <span>AI chỉ gợi ý — người có quyền xem và duyệt mới thực hiện.</span>
      {thongDiep.length ? (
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
      ) : null}
    </Flex>
  )
  const kyThuat = (
    <Flex vertical gap={4} style={{ maxWidth: 560, maxHeight: 360, overflowY: 'auto', fontSize: 12 }}>
      <Typography.Text type="secondary">
        {meta.moduleId} · mô hình <span className="rs-mono">{meta.modelVersion}</span> · ngày đánh giá{' '}
        {formatLocalDate(meta.evaluationDate)}
      </Typography.Text>
      <Typography.Text type="secondary">
        Nguồn <span className="rs-mono">{meta.provenance}</span>
      </Typography.Text>
      {meta.warnings.length ? (
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {meta.warnings.map((w) => (
            <li key={w}>
              <Typography.Text type="secondary">{w}</Typography.Text>
            </li>
          ))}
        </ul>
      ) : null}
    </Flex>
  )
  return (
    <Flex
      gap="4px 12px"
      wrap
      align="center"
      role="note"
      aria-label="Thông tin kết quả AI"
      style={{ fontSize: 13 }}
    >
      <Popover content={luuY} title="Lưu ý về kết quả AI" trigger="click" placement="bottomLeft">
        <Button
          size="small"
          icon={<ExclamationCircleOutlined />}
          style={
            canChuY
              ? { color: BRAND.orange, borderColor: BRAND.orangeBorder, background: BRAND.orangeBg }
              : undefined
          }
        >
          Lưu ý{meta.isSynthetic ? ': số liệu ước tính' : ''}
          {thongDiep.length ? ` (${thongDiep.length})` : ''}
        </Button>
      </Popover>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Cập nhật <span className="rs-num">{formatInstant(meta.generatedAt)}</span>
        {meta.dataAsOf ? (
          <>
            {' '}
            · theo số bán tới <span className="rs-num">{formatLocalDate(meta.dataAsOf)}</span>
          </>
        ) : null}
      </Typography.Text>
      {meta.stale ? (
        <Popover
          trigger="click"
          title="Kết quả AI đã cũ"
          content={
            <span style={{ display: 'block', maxWidth: 380 }}>
              Lần cập nhật cuối quá {meta.soGioCanhBao} giờ — số liệu có thể không còn đúng. AI tự chạy lúc 2
              giờ sáng mỗi ngày (máy chủ cần bật). Cập nhật ngay:{' '}
              <Link to="/ai/van-hanh">AI › Vận hành AI</Link> → "Chạy AI ngay".
            </span>
          }
        >
          <Button size="small" danger icon={<ExclamationCircleOutlined />}>
            Kết quả AI đã cũ
          </Button>
        </Popover>
      ) : null}
      <Popover content={kyThuat} title="Chi tiết kỹ thuật (cho người quản trị hệ thống)" trigger="click">
        <Button size="small" type="text" style={{ fontSize: 12, color: BRAND.textSecondary }}>
          Chi tiết kỹ thuật
        </Button>
      </Popover>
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
    <Flex gap={8} align="center" wrap style={{ fontSize: 13 }}>
      <BrandTag tone="orange">Đang chạy ngầm — đề xuất chưa hiện cho nhân viên</BrandTag>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        AI vẫn tính mỗi đêm để so với thực tế; chưa duyệt / từ chối được.{' '}
        <Link to="/ai/van-hanh">Bật "Hiện" ở Vận hành AI</Link>
      </Typography.Text>
    </Flex>
  )
}
