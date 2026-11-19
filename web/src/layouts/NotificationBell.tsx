import { BellOutlined } from '@ant-design/icons'
import { Badge, Button, Flex, Popover, Tooltip, Typography } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAiTongQuan, useDatHangNhacViec, useDoiSoatNhacViec } from '../api/hooks.ts'
import { usePermissions } from '../auth/usePermissions.ts'
import { BrandTag } from '../components/BrandTag.tsx'
import { SyntheticBadge } from '../pages/ai/AiShared.tsx'

/**
 * Chuông thông báo: chỉ đẩy cảnh báo mức ưu tiên P1/P2 của AI-02 (hết hàng + nguy cơ hết hàng) để tránh "bội thực
 * cảnh báo" (CLAUDE.md §12 AI-02); kèm số đề xuất AI chờ duyệt. Đơn đặt quá hẹn / đến hẹn hôm nay (DMC-26) cho người bán
 * hàng. Vai trò không có AI_XEM và không bán hàng: chuông tắt.
 */
export function NotificationBell() {
  const { can } = usePermissions()
  const aiEnabled = can('AI_XEM')
  const banHang = can('BAN_HANG')
  const soQuy = can('SO_QUY_XEM')
  const enabled = aiEnabled || banHang || soQuy
  const q = useAiTongQuan(aiEnabled)
  const dh = useDatHangNhacViec(banHang).data
  // DMC-28: phiếu chuyển khoản 30 ngày qua (trước hôm nay) chưa đối soát với sao kê
  const ck = useDoiSoatNhacViec(soQuy).data
  const [open, setOpen] = useState(false)
  if (!enabled)
    return (
      <Tooltip title="Không có thông báo cho vai trò này">
        <Button type="text" icon={<BellOutlined />} aria-label="Thông báo" disabled />
      </Tooltip>
    )
  const d = q.data
  const ops = d?.canhBaoVanHanh ?? []
  // S6: cảnh báo vận hành AI (lượt chạy lỗi, đầu ra cũ, lệch dữ liệu…) — mức thông tin không cộng vào số
  const count =
    (d?.canhBaoUuTien ?? 0) +
    ops.filter((a) => a.mucDo !== 'THONG_TIN').length +
    (dh?.quaHen ?? 0) +
    (dh?.denHanHomNay ?? 0) +
    (ck?.chuaKhop ? 1 : 0)
  const meta = d?.modules.find((m) => m.moduleId === 'AI-02')?.meta
  const close = () => setOpen(false)
  const items = [
    ...(ck
      ? [{ to: '/so-quy/doi-soat-chuyen-khoan', label: 'Chuyển khoản chưa đối soát sao kê', n: ck.chuaKhop }]
      : []),
    ...(dh
      ? [
          { to: '/giao-dich/dat-hang?quaHen=1', label: 'Đơn đặt quá giờ hẹn', n: dh.quaHen },
          {
            to: '/giao-dich/dat-hang?trangThai=DA_XAC_NHAN',
            label: 'Đơn đặt đến hẹn hôm nay',
            n: dh.denHanHomNay,
          },
        ]
      : []),
    ...(d
      ? [
          { to: '/ai/canh-bao-ton-kho', label: 'Hết hàng / nguy cơ hết hàng (AI-02)', n: d.canhBaoUuTien },
          { to: '/ai/de-xuat-nhap-hang', label: 'Đề xuất nhập hàng chờ duyệt', n: d.choDuyet.nhapHang },
          { to: '/ai/de-xuat-giam-gia', label: 'Đề xuất giảm giá chờ duyệt', n: d.choDuyet.giamGia },
        ]
      : []),
  ]
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomRight"
      title={
        <Flex justify="space-between" align="center" gap={12}>
          <span>Thông báo</span>
          <SyntheticBadge meta={meta} />
        </Flex>
      }
      content={
        <Flex vertical gap={8} style={{ width: 320 }} role="list">
          {q.isError ? <Typography.Text type="danger">Không tải được thông báo</Typography.Text> : null}
          {ops.map((a) => (
            <Flex key={a.ma + a.noiDung} gap={8} align="flex-start" role="listitem">
              <BrandTag tone={a.mucDo === 'CAO' ? 'red' : a.mucDo === 'TRUNG_BINH' ? 'orange' : 'neutral'}>
                {a.mucDo === 'CAO' ? 'Cao' : a.mucDo === 'TRUNG_BINH' ? 'Vừa' : 'Tin'}
              </BrandTag>
              <Link to={a.link} onClick={close} style={{ flex: 1 }}>
                {a.noiDung}
              </Link>
            </Flex>
          ))}
          {items.map((i) => (
            <Flex key={i.to} justify="space-between" align="center" role="listitem">
              <Link to={i.to} onClick={close}>
                {i.label}
              </Link>
              <BrandTag tone={i.n ? 'orange' : 'neutral'}>{i.n.toLocaleString('vi-VN')}</BrandTag>
            </Flex>
          ))}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Chỉ cảnh báo mức ưu tiên cao được báo ở đây; xem đầy đủ trong mục AI.
          </Typography.Text>
        </Flex>
      }
    >
      <Badge count={count} overflowCount={99} size="small" offset={[-4, 4]}>
        <Button type="text" icon={<BellOutlined />} aria-label={`Thông báo: ${count} cảnh báo cần xử lý`} />
      </Badge>
    </Popover>
  )
}
