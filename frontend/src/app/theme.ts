import type { ThemeConfig } from 'antd'
import { BRAND } from './brand.ts'

export const FONT_FAMILY =
  "'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

/** Theme Ant Design của RSMart — mọi màu lấy từ BRAND. Mật độ "small" cho màn hình nhiều bảng. */
export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.green,
    colorSuccess: BRAND.green,
    colorWarning: BRAND.orange,
    colorError: BRAND.red,
    colorInfo: BRAND.info,
    colorLink: BRAND.green,
    colorLinkHover: BRAND.greenHover,
    colorLinkActive: BRAND.greenActive,
    colorText: BRAND.text,
    colorTextSecondary: BRAND.textSecondary,
    // Mặc định Ant Design dùng đen 45%/25% (≈ #8C8C8C / #BFBFBF) cho mô tả & gợi ý → không đạt 4.5:1. Ghi đè:
    colorTextTertiary: BRAND.textSecondary,
    colorTextDescription: BRAND.textSecondary,
    colorTextPlaceholder: BRAND.textSecondary,
    colorBorder: BRAND.border,
    colorBorderSecondary: BRAND.borderSecondary,
    colorBgLayout: BRAND.bgLayout,
    colorBgContainer: BRAND.surface,
    fontFamily: FONT_FAMILY,
    fontSize: 14,
    borderRadius: 6,
  },
  components: {
    Layout: { headerBg: BRAND.surface, bodyBg: BRAND.bgLayout, headerHeight: 48, headerPadding: '0 16px' },
    Menu: {
      horizontalItemSelectedColor: BRAND.green,
      itemSelectedColor: BRAND.green,
      itemSelectedBg: BRAND.greenBg,
      itemHoverBg: BRAND.neutralBg,
      itemActiveBg: BRAND.greenBgStrong,
      horizontalLineHeight: '44px',
    },
    Table: {
      headerBg: BRAND.tableHeaderBg,
      rowSelectedBg: BRAND.greenBg,
      // Dòng đang chọn + rê chuột: mặc định antd tô xanh đậm làm chữ/link khó đọc (FB-13)
      rowSelectedHoverBg: BRAND.greenBgStrong,
      rowHoverBg: BRAND.tableHeaderBg,
    },
    Button: { primaryShadow: 'none' },
    Tree: {
      nodeSelectedBg: BRAND.greenBgStrong,
      nodeSelectedColor: BRAND.text,
      nodeHoverBg: BRAND.neutralBg,
    },
  },
}

/** Theme lồng cho nút cam "Bán hàng" (CTA). */
export const ctaTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.orange,
    colorPrimaryHover: BRAND.orangeHover,
    colorPrimaryActive: BRAND.orangeActive,
  },
}
