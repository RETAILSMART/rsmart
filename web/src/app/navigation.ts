/**
 * Sơ đồ màn hình (plan.md Phụ lục B) — NGUỒN DUY NHẤT cho menu & route.
 * `phase` ghi rõ màn hình được xây ở phase nào; `done` = đã có giao diện thật.
 */
import {
  AppstoreOutlined,
  BarChartOutlined,
  DashboardOutlined,
  GiftOutlined,
  RobotOutlined,
  SettingOutlined,
  SwapOutlined,
  TeamOutlined,
  WalletOutlined,
} from '@ant-design/icons'
import type { ComponentType } from 'react'

export interface NavLeaf {
  path: string
  label: string
  phase: string
  done?: boolean
}
export interface NavGroup {
  key: string
  label: string
  icon: ComponentType
  children: NavLeaf[]
}
export interface NavSingle extends NavLeaf {
  icon: ComponentType
}
export type NavItem = NavGroup | NavSingle

const UI1 = 'Phase 2 · Sprint UI-1 (Hàng hóa & kho)'
const UI2 = 'Phase 2 · Sprint UI-2 (Bán hàng & hóa đơn)'
const UI3 = 'Phase 2 · Sprint UI-3 (Mua hàng, đối tác, khuyến mại, sổ quỹ)'
const UI4 = 'Phase 2 · Sprint UI-4 (Tổng quan, báo cáo, AI, thiết lập)'

export const NAV: NavItem[] = [
  { path: '/tong-quan', label: 'Tổng quan', phase: UI4, icon: DashboardOutlined },
  {
    key: 'hang-hoa',
    label: 'Hàng hóa',
    icon: AppstoreOutlined,
    children: [
      {
        path: '/hang-hoa',
        label: 'Danh sách hàng hóa',
        phase: 'Phase 1 (khung danh sách) → hoàn thiện ở Sprint UI-1',
      },
      { path: '/hang-hoa/thiet-lap-gia', label: 'Thiết lập giá', phase: UI1 },
      { path: '/hang-hoa/kiem-kho', label: 'Kiểm kho', phase: UI1 },
      { path: '/hang-hoa/xuat-huy', label: 'Xuất hủy', phase: UI1 },
    ],
  },
  {
    key: 'giao-dich',
    label: 'Giao dịch',
    icon: SwapOutlined,
    children: [
      { path: '/giao-dich/hoa-don', label: 'Hóa đơn', phase: UI2 },
      { path: '/giao-dich/tra-hang', label: 'Trả hàng', phase: UI2 },
      { path: '/giao-dich/dat-hang-nhap', label: 'Đặt hàng nhập', phase: UI3 },
      { path: '/giao-dich/nhap-hang', label: 'Nhập hàng', phase: UI3 },
      { path: '/giao-dich/tra-hang-nhap', label: 'Trả hàng nhập', phase: UI3 },
    ],
  },
  {
    key: 'doi-tac',
    label: 'Đối tác',
    icon: TeamOutlined,
    children: [
      { path: '/doi-tac/khach-hang', label: 'Khách hàng', phase: UI3 },
      { path: '/doi-tac/nha-cung-cap', label: 'Nhà cung cấp', phase: UI3 },
    ],
  },
  { path: '/khuyen-mai', label: 'Khuyến mại', phase: UI3, icon: GiftOutlined },
  { path: '/so-quy', label: 'Sổ quỹ', phase: UI3, icon: WalletOutlined },
  {
    key: 'bao-cao',
    label: 'Báo cáo',
    icon: BarChartOutlined,
    children: [
      { path: '/bao-cao/cuoi-ngay', label: 'Cuối ngày', phase: UI4 },
      { path: '/bao-cao/ban-hang', label: 'Bán hàng', phase: UI4 },
      { path: '/bao-cao/hang-hoa', label: 'Hàng hóa', phase: UI4 },
    ],
  },
  {
    key: 'ai',
    label: 'AI',
    icon: RobotOutlined,
    children: [
      { path: '/ai/du-bao', label: 'Dự báo nhu cầu', phase: UI4 },
      { path: '/ai/canh-bao-ton-kho', label: 'Cảnh báo tồn kho', phase: UI4 },
      { path: '/ai/de-xuat-nhap-hang', label: 'Đề xuất nhập hàng', phase: UI4 },
      { path: '/ai/de-xuat-giam-gia', label: 'Đề xuất giảm giá', phase: UI4 },
      { path: '/ai/hieu-qua-khuyen-mai', label: 'Hiệu quả khuyến mại', phase: UI4 },
    ],
  },
  {
    key: 'thiet-lap',
    label: 'Thiết lập',
    icon: SettingOutlined,
    children: [
      { path: '/thiet-lap/cua-hang', label: 'Cửa hàng', phase: UI4 },
      { path: '/thiet-lap/nguoi-dung', label: 'Người dùng & phân quyền', phase: UI4 },
      { path: '/thiet-lap/quy-tac-kinh-doanh', label: 'Quy tắc kinh doanh', phase: UI4 },
      { path: '/thiet-lap/mau-in', label: 'Mẫu in', phase: UI4 },
      { path: '/thiet-lap/giao-dien', label: 'Giao diện & màu sắc', phase: 'Phase 0', done: true },
    ],
  },
]

export const POS_NAV: NavLeaf[] = [
  { path: '/ban-hang', label: 'Bán hàng (POS)', phase: UI2 },
  { path: '/ban-hang/ket-ca', label: 'Kết ca', phase: UI2 },
]

export function isGroup(item: NavItem): item is NavGroup {
  return 'children' in item
}

export const NAV_LEAVES: NavLeaf[] = NAV.flatMap((item) => (isGroup(item) ? item.children : [item]))

/** Mục menu tương ứng một đường dẫn (khớp chính xác hoặc là trang con, ví dụ /hang-hoa/SP000001). */
export function findNavLeaf(pathname: string): NavLeaf | undefined {
  const exact = NAV_LEAVES.find((l) => l.path === pathname)
  if (exact) return exact
  return [...NAV_LEAVES]
    .sort((a, b) => b.path.length - a.path.length)
    .find((l) => pathname.startsWith(`${l.path}/`))
}
