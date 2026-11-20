/**
 * Sơ đồ màn hình (plan.md Phụ lục B) — NGUỒN DUY NHẤT cho menu & route.
 * `phase` ghi rõ màn hình được xây ở phase nào; `done` = đã có giao diện thật.
 * `quyen` quyết định ai thấy menu/mở được trang — chỉ để HIỂN THỊ; API vẫn tự kiểm quyền (CLAUDE.md §9).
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
import type { Quyen } from '../api/types.ts'

export interface NavLeaf {
  path: string
  label: string
  phase: string
  done?: boolean
  /** Quyền cần để thấy mục menu & mở trang (Vai_tro.quyen). Không đặt = mọi vai trò. */
  quyen?: Quyen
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
  {
    path: '/tong-quan',
    label: 'Tổng quan',
    phase: UI4,
    quyen: 'BAO_CAO_XEM',
    done: true,
    icon: DashboardOutlined,
  },
  {
    key: 'hang-hoa',
    label: 'Hàng hóa',
    icon: AppstoreOutlined,
    children: [
      {
        path: '/hang-hoa',
        label: 'Danh sách hàng hóa',
        phase: 'Phase 1 (xem) + Phase 2 · Sprint UI-1 (thêm/sửa)',
        done: true,
        quyen: 'HANG_HOA_XEM',
      },
      {
        path: '/hang-hoa/thiet-lap-gia',
        label: 'Thiết lập giá',
        phase: UI1,
        quyen: 'GIA_BAN_SUA',
        done: true,
      },
      { path: '/hang-hoa/kiem-kho', label: 'Kiểm kho', phase: UI1, quyen: 'KIEM_KHO', done: true },
      { path: '/hang-hoa/ton-dau-ky', label: 'Tồn đầu kỳ', phase: UI1, quyen: 'NHAP_HANG', done: true },
      {
        path: '/hang-hoa/ma-vach-gia',
        label: 'Mã vạch & giá từ file',
        phase: UI1,
        quyen: 'HANG_HOA_SUA',
        done: true,
      },
      { path: '/hang-hoa/xuat-huy', label: 'Xuất hủy', phase: UI1, quyen: 'XUAT_HUY', done: true },
    ],
  },
  {
    key: 'giao-dich',
    label: 'Giao dịch',
    icon: SwapOutlined,
    children: [
      { path: '/giao-dich/hoa-don', label: 'Hóa đơn', phase: UI2, quyen: 'BAN_HANG', done: true },
      { path: '/giao-dich/tra-hang', label: 'Trả hàng', phase: UI2, quyen: 'TRA_HANG', done: true },
      { path: '/giao-dich/dat-hang', label: 'Đặt hàng (khách)', phase: UI2, quyen: 'BAN_HANG', done: true },
      {
        path: '/giao-dich/dat-hang-nhap',
        label: 'Đặt hàng nhập',
        phase: UI3,
        quyen: 'DAT_HANG_NHAP',
        done: true,
      },
      { path: '/giao-dich/nhap-hang', label: 'Nhập hàng', phase: UI3, quyen: 'NHAP_HANG', done: true },
      {
        path: '/giao-dich/tra-hang-nhap',
        label: 'Trả hàng nhập',
        phase: UI3,
        quyen: 'TRA_HANG_NHAP',
        done: true,
      },
    ],
  },
  {
    key: 'doi-tac',
    label: 'Đối tác',
    icon: TeamOutlined,
    children: [
      {
        path: '/doi-tac/khach-hang',
        label: 'Khách hàng',
        phase: UI3,
        quyen: 'KHACH_HANG_QUAN_LY',
        done: true,
      },
      {
        path: '/doi-tac/nha-cung-cap',
        label: 'Nhà cung cấp',
        phase: UI3,
        quyen: 'NHA_CUNG_CAP_QUAN_LY',
        done: true,
      },
    ],
  },
  {
    path: '/khuyen-mai',
    label: 'Khuyến mại',
    phase: UI3,
    quyen: 'KHUYEN_MAI_QUAN_LY',
    done: true,
    icon: GiftOutlined,
  },
  {
    key: 'so-quy',
    label: 'Sổ quỹ',
    icon: WalletOutlined,
    children: [
      { path: '/so-quy', label: 'Sổ quỹ (thu / chi)', phase: UI3, quyen: 'SO_QUY_XEM', done: true },
      {
        path: '/so-quy/doi-soat-chuyen-khoan',
        label: 'Đối soát chuyển khoản',
        phase: UI3,
        quyen: 'SO_QUY_XEM',
        done: true,
      },
    ],
  },
  {
    key: 'bao-cao',
    label: 'Báo cáo',
    icon: BarChartOutlined,
    children: [
      { path: '/bao-cao/cuoi-ngay', label: 'Cuối ngày', phase: UI4, quyen: 'BAO_CAO_XEM', done: true },
      { path: '/bao-cao/ban-hang', label: 'Bán hàng', phase: UI4, quyen: 'BAO_CAO_XEM', done: true },
      { path: '/bao-cao/hang-hoa', label: 'Hàng hóa', phase: UI4, quyen: 'BAO_CAO_XEM', done: true },
      {
        path: '/bao-cao/khach-hoi-het-hang',
        label: 'Khách hỏi hết hàng',
        phase: UI4,
        quyen: 'BAO_CAO_XEM',
        done: true,
      },
      { path: '/bao-cao/chay-thu', label: 'Theo dõi chạy thử', phase: UI4, quyen: 'BAO_CAO_XEM', done: true },
    ],
  },
  {
    key: 'ai',
    label: 'AI',
    icon: RobotOutlined,
    children: [
      { path: '/ai/du-bao', label: 'Dự báo nhu cầu', phase: UI4, quyen: 'AI_XEM', done: true },
      { path: '/ai/canh-bao-ton-kho', label: 'Cảnh báo tồn kho', phase: UI4, quyen: 'AI_XEM', done: true },
      { path: '/ai/de-xuat-nhap-hang', label: 'Đề xuất nhập hàng', phase: UI4, quyen: 'AI_XEM', done: true },
      { path: '/ai/de-xuat-giam-gia', label: 'Đề xuất giảm giá', phase: UI4, quyen: 'AI_XEM', done: true },
      {
        path: '/ai/hieu-qua-khuyen-mai',
        label: 'Hiệu quả khuyến mại',
        phase: UI4,
        quyen: 'AI_XEM',
        done: true,
      },
      { path: '/ai/lich-mua-vu', label: 'Lịch mùa vụ', phase: UI4, quyen: 'AI_XEM', done: true },
      { path: '/ai/van-hanh', label: 'Vận hành AI', phase: UI4, quyen: 'AI_XEM', done: true },
    ],
  },
  {
    key: 'thiet-lap',
    label: 'Thiết lập',
    icon: SettingOutlined,
    children: [
      { path: '/thiet-lap/cua-hang', label: 'Cửa hàng', phase: UI4, quyen: 'CAU_HINH_SUA', done: true },
      {
        path: '/thiet-lap/nguoi-dung',
        label: 'Người dùng & phân quyền',
        phase: UI4,
        quyen: 'NGUOI_DUNG_QUAN_LY',
        done: true,
      },
      {
        path: '/thiet-lap/quy-tac-kinh-doanh',
        label: 'Quy tắc kinh doanh',
        phase: UI4,
        quyen: 'CAU_HINH_SUA',
        done: true,
      },
      { path: '/thiet-lap/mau-in', label: 'Mẫu in', phase: UI4, quyen: 'CAU_HINH_SUA', done: true },
      { path: '/thiet-lap/sao-luu', label: 'Sao lưu dữ liệu', phase: UI4, quyen: 'CAU_HINH_SUA', done: true },
      { path: '/thiet-lap/thuong-hieu', label: 'Thương hiệu', phase: UI4, quyen: 'HANG_HOA_SUA', done: true },
    ],
  },
]

export const POS_NAV: NavLeaf[] = [
  { path: '/ban-hang', label: 'Bán hàng (POS)', phase: UI2, quyen: 'BAN_HANG', done: true },
  { path: '/ban-hang/ket-ca', label: 'Kết ca', phase: UI2, quyen: 'KET_CA', done: true },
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

type Can = (quyen: NonNullable<NavLeaf['quyen']>) => boolean

export const canOpen = (leaf: NavLeaf, can: Can) => !leaf.quyen || can(leaf.quyen)

/** Menu theo quyền: bỏ mục không có quyền, bỏ nhóm không còn mục con nào. */
export function visibleNav(can: Can): NavItem[] {
  return NAV.flatMap((item): NavItem[] => {
    if (!isGroup(item)) return canOpen(item, can) ? [item] : []
    const children = item.children.filter((c) => canOpen(c, can))
    return children.length ? [{ ...item, children }] : []
  })
}

/** Trang đầu tiên người dùng được mở (đích của "/"). */
export function firstAllowedPath(can: Can): string | undefined {
  return NAV_LEAVES.find((l) => canOpen(l, can))?.path
}
