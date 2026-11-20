/**
 * npm run screens — chép ảnh chụp mới nhất của Playwright (frontend/screenshots, chạy `npm run e2e` trước) sang docs/screens
 * và sinh mục lục docs/screens/README.md theo sơ đồ màn hình (plan.md Phụ lục B). Bộ ảnh này là bộ "đã duyệt" của
 * UI freeze (Phase 3 · 3.4), chủ dự án ký duyệt 15/11/2026.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const webDir = path.resolve(import.meta.dirname, '..')
const SRC = path.join(webDir, 'screenshots')
const OUT = path.resolve(webDir, '../docs/screens')

/** Màn hình → ảnh (theo thứ tự menu). */
const SCREENS: Array<{ menu: string; route: string; files: string[] }> = [
  {
    menu: 'Tổng quan',
    route: '/tong-quan',
    files: ['33-tong-quan-1366.png', 'demo-01-tong-quan-dau-ngay.png', 'demo-10a-tong-quan-cuoi-ngay.png'],
  },
  {
    menu: 'Hàng hóa → Danh sách',
    route: '/hang-hoa',
    files: ['07-hang-hoa-1366.png', '08-loc-bia-1366.png', '11-thu-ngan-hang-hoa-1366.png'],
  },
  {
    menu: 'Hàng hóa → Chi tiết',
    route: '/hang-hoa/:maSKU',
    files: ['09-chi-tiet-ton-kho-1366.png', '12-chi-tiet-bia-1366.png'],
  },
  { menu: 'Hàng hóa → Thêm / sửa', route: '/hang-hoa (ngăn kéo)', files: ['14-them-hang-hoa-1366.png'] },
  {
    menu: 'Hàng hóa → Thiết lập giá',
    route: '/hang-hoa/thiet-lap-gia',
    files: ['15-thiet-lap-gia-loi-1366.png'],
  },
  {
    menu: 'Hàng hóa → Kiểm kho',
    route: '/hang-hoa/kiem-kho/:ma',
    files: [
      '16-kiem-kho-1366.png',
      'demo-08-kiem-kho-do-uong.png',
      '47-kiem-ke-thua-1366.png',
      '48-kiem-ke-thua-da-can-bang-1366.png',
    ],
  },
  { menu: 'Hàng hóa → Xuất hủy', route: '/hang-hoa/xuat-huy/:ma', files: ['17-xuat-huy-1366.png'] },
  {
    menu: 'Giao dịch → Trả hàng',
    route: '/giao-dich/tra-hang/:ma',
    files: ['21-tra-hang-1366.png', 'demo-06-tra-hang-gia-da-giam.png'],
  },
  {
    menu: 'Giao dịch → Đặt hàng nhập',
    route: '/giao-dich/dat-hang-nhap/:ma',
    files: ['31-dat-hang-nhap-1366.png', '36-dat-hang-nhap-tu-ai-1366.png'],
  },
  {
    menu: 'Giao dịch → Nhập hàng',
    route: '/giao-dich/nhap-hang/:ma',
    files: ['24-nhap-hang-1366.png', '25-phieu-nhap-hoan-thanh-1366.png', 'demo-03-nhap-hang-tu-don.png'],
  },
  { menu: 'Đối tác → Nhà cung cấp', route: '/doi-tac/nha-cung-cap', files: ['29-nha-cung-cap-1366.png'] },
  { menu: 'Đối tác → Khách hàng', route: '/doi-tac/khach-hang', files: ['30-khach-hang-1366.png'] },
  { menu: 'Khuyến mại', route: '/khuyen-mai/:ma', files: ['26-khuyen-mai-tao-1366.png'] },
  { menu: 'Sổ quỹ', route: '/so-quy', files: ['32-so-quy-1366.png', 'demo-10c-so-quy.png'] },
  {
    menu: 'Báo cáo → Cuối ngày',
    route: '/bao-cao/cuoi-ngay',
    files: ['34-bao-cao-cuoi-ngay-1366.png', 'demo-10b-bao-cao-cuoi-ngay.png'],
  },
  { menu: 'Báo cáo → Bán hàng', route: '/bao-cao/ban-hang', files: ['40-bao-cao-ban-hang-1366.png'] },
  {
    menu: 'Báo cáo → Hàng hóa',
    route: '/bao-cao/hang-hoa',
    files: ['39-xuat-nhap-ton-1366.png', 'demo-10d-xuat-nhap-ton.png', 'demo-04-bao-cao-hsd-sau-huy.png'],
  },
  { menu: 'AI → Dự báo nhu cầu', route: '/ai/du-bao', files: ['41-ai-du-bao-1366.png'] },
  {
    menu: 'AI → Cảnh báo tồn kho',
    route: '/ai/canh-bao-ton-kho',
    files: ['42-ai-canh-bao-ton-kho-1366.png'],
  },
  {
    menu: 'AI → Đề xuất nhập hàng',
    route: '/ai/de-xuat-nhap-hang',
    files: ['35-de-xuat-nhap-hang-1366.png', 'demo-02-ai-de-xuat-nhap-ncc-sua.png'],
  },
  {
    menu: 'AI → Đề xuất giảm giá',
    route: '/ai/de-xuat-giam-gia',
    files: ['37-de-xuat-giam-gia-1366.png', 'demo-07-ai-giam-gia-20.png'],
  },
  {
    menu: 'AI → Hiệu quả khuyến mại',
    route: '/ai/hieu-qua-khuyen-mai',
    files: ['43-ai-hieu-qua-km-1366.png', 'demo-11-ai-hieu-qua-km.png'],
  },
  {
    menu: 'Thiết lập → Quy tắc kinh doanh',
    route: '/thiet-lap/quy-tac-kinh-doanh',
    files: ['44-quy-tac-kinh-doanh-1366.png'],
  },
  {
    menu: 'Thiết lập → Người dùng & phân quyền',
    route: '/thiet-lap/nguoi-dung',
    files: ['45-ma-tran-quyen-1366.png'],
  },
  { menu: 'Thiết lập → Mẫu in', route: '/thiet-lap/mau-in', files: ['46-mau-in-1366.png'] },
  {
    menu: 'Thiết lập → Giao diện & màu sắc',
    route: '/thiet-lap/giao-dien',
    files: ['03-giao-dien-1366.png', '05-giao-dien-1920.png'],
  },
  {
    menu: 'Bán hàng (POS)',
    route: '/ban-hang',
    files: [
      '06-pos-1366.png',
      '18-pos-gio-hang-1366.png',
      '19-pos-thanh-toan-1366.png',
      '20-pos-hoa-don-in-1366.png',
      '23-pos-xac-nhan-tuoi-1366.png',
      '27-pos-khuyen-mai-khach-1366.png',
      '28-hoa-don-in-khuyen-mai-1366.png',
      '38-pos-km-theo-lo-1366.png',
      'demo-05-pos-km-banh-keo.png',
    ],
  },
  { menu: 'Kết ca', route: '/ban-hang/ket-ca', files: ['22-ket-ca-1366.png', 'demo-09-ket-ca.png'] },
  {
    menu: 'Khung ứng dụng',
    route: 'header, menu, vai trò, lỗi',
    files: [
      '01-tong-quan-1366.png',
      '02-menu-giao-dich-1366.png',
      '04-tim-bia-1366.png',
      '10-menu-vai-tro-1366.png',
      '13-gia-lap-loi-1366.png',
    ],
  },
]

const available = new Set(existsSync(SRC) ? readdirSync(SRC).filter((f) => f.endsWith('.png')) : [])
const wanted = SCREENS.flatMap((s) => s.files)
const missing = wanted.filter((f) => !available.has(f))
if (missing.length) {
  console.error(`Thiếu ảnh (chạy "npm run e2e" trước): ${missing.join(', ')}`)
  process.exit(1)
}
const unmapped = [...available].filter((f) => !wanted.includes(f))
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
for (const f of wanted) copyFileSync(path.join(SRC, f), path.join(OUT, f))
const lines = [
  '# Bộ ảnh màn hình (Phase 3 · UI freeze)',
  '',
  '> Sinh bằng `cd frontend && npm run e2e && npm run screens` — ảnh chụp trên Chromium thật, 1366 × 768 (trừ ảnh ghi 1920), dữ liệu demo (mô phỏng). Các ảnh `demo-…` là từng bước của kịch bản "Một ngày ở cửa hàng" (plan.md Phụ lục C, `frontend/e2e/demo-mot-ngay.spec.ts`). Màn hình AI dùng bộ đầu ra AI cố định 12/11 (`frontend/scripts/ai-frozen/`) để thấy luồng duyệt đề xuất; đầu ra AI hiện hành theo luật nghiêm F-04 chưa có đề xuất khi chưa có hóa đơn thật.',
  '>',
  '> **Trạng thái: chủ dự án đã duyệt 15/11/2026** (Gate Phase 3). Từ đó mọi thay đổi giao diện lớn phải có dòng trong [ui-feedback.md](../ui-feedback.md); bộ ảnh sinh lại sau mỗi lượt `npm run e2e`.',
  '',
  `${SCREENS.length} màn hình · ${wanted.length} ảnh.`,
  '',
  '| Menu | Route | Ảnh |',
  '|---|---|---|',
  ...SCREENS.map(
    (s) =>
      `| ${s.menu} | \`${s.route}\` | ${s.files.map((f) => `[${f.replace(/\.png$/, '')}](${f})`).join('<br>')} |`,
  ),
  '',
]
writeFileSync(path.join(OUT, 'README.md'), lines.join('\n'))
console.log(
  `screens: ${wanted.length} ảnh → ${path.relative(process.cwd(), OUT)}${unmapped.length ? ` (bỏ qua ${unmapped.length} ảnh chưa gán màn hình: ${unmapped.join(', ')})` : ''}`,
)
