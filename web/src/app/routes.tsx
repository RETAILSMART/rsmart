import type { ReactNode } from 'react'
import type { RouteObject } from 'react-router'
import { AuthGate } from '../auth/AuthGate.tsx'
import { HomeRedirect, RequirePermission } from '../auth/RequirePermission.tsx'
import { ComingSoon } from '../components/ComingSoon.tsx'
import { AdminLayout } from '../layouts/AdminLayout.tsx'
import { PosLayout } from '../layouts/PosLayout.tsx'
import { HangHoaListPage } from '../pages/hang-hoa/HangHoaListPage.tsx'
import { SanPhamDetailPage } from '../pages/hang-hoa/SanPhamDetailPage.tsx'
import { ThietLapGiaPage } from '../pages/hang-hoa/ThietLapGiaPage.tsx'
import { DatHangNhapEditorPage, DatHangNhapListPage } from '../pages/giao-dich/DatHangNhapPages.tsx'
import { DatHangCreatePage, DatHangListPage } from '../pages/giao-dich/DatHangPages.tsx'
import { HoaDonListPage } from '../pages/giao-dich/HoaDonListPage.tsx'
import { NhapHangEditorPage, NhapHangListPage } from '../pages/giao-dich/NhapHangPages.tsx'
import { TraHangNhapEditorPage, TraHangNhapListPage } from '../pages/giao-dich/TraHangNhapPages.tsx'
import { KhachHangListPage } from '../pages/doi-tac/KhachHangPage.tsx'
import { NhaCungCapListPage } from '../pages/doi-tac/NhaCungCapPage.tsx'
import { KhuyenMaiEditorPage, KhuyenMaiListPage } from '../pages/khuyen-mai/KhuyenMaiPages.tsx'
import { DoiSoatChuyenKhoanPage } from '../pages/so-quy/DoiSoatChuyenKhoanPage.tsx'
import { SoQuyPage } from '../pages/so-quy/SoQuyPage.tsx'
import { TraHangEditorPage, TraHangListPage } from '../pages/giao-dich/TraHangPages.tsx'
import { KetCaPage } from '../pages/pos/KetCaPage.tsx'
import { PosPage } from '../pages/pos/PosPage.tsx'
import { KiemKhoEditorPage } from '../pages/kho/KiemKhoEditorPage.tsx'
import { KiemKhoListPage } from '../pages/kho/KiemKhoListPage.tsx'
import { XuatHuyEditorPage } from '../pages/kho/XuatHuyEditorPage.tsx'
import { XuatHuyListPage } from '../pages/kho/XuatHuyListPage.tsx'
import { NotFoundPage } from '../pages/NotFoundPage.tsx'
import { RouteErrorPage } from '../pages/RouteErrorPage.tsx'
import { GiaoDienPage } from '../pages/thiet-lap/GiaoDienPage.tsx'
import { SaoLuuPage } from '../pages/thiet-lap/SaoLuuPage.tsx'
import { MaVachGiaPage } from '../pages/hang-hoa/MaVachGiaPage.tsx'
import { TonDauKyPage } from '../pages/hang-hoa/TonDauKyPage.tsx'
import {
  CuaHangPage,
  MauInPage,
  NguoiDungPage,
  QuyTacKinhDoanhPage,
  ThuongHieuPage,
} from '../pages/thiet-lap/ThietLapPages.tsx'
import { DangNhapPage, DoiMatKhauPage } from '../pages/tai-khoan/TaiKhoanPages.tsx'
import { TongQuanPage } from '../pages/tong-quan/TongQuanPage.tsx'
import { ChayThuPage } from '../pages/bao-cao/ChayThuPage.tsx'
import {
  BanHangReportPage,
  CuoiNgayPage,
  HangHoaReportPage,
  KhachHoiReportPage,
} from '../pages/bao-cao/BaoCaoPages.tsx'
import { CanhBaoTonKhoPage, DuBaoPage, HieuQuaKhuyenMaiPage } from '../pages/ai/AiPages.tsx'
import { DeXuatGiamGiaPage } from '../pages/ai/DeXuatGiamGiaPage.tsx'
import { DeXuatNhapPage } from '../pages/ai/DeXuatNhapPage.tsx'
import { VanHanhAiPage } from '../pages/ai/VanHanhAiPage.tsx'
import { type NavLeaf, NAV_LEAVES, POS_NAV } from './navigation.ts'

/** Màn hình đã có giao diện thật. Màn hình còn lại hiển thị ComingSoon kèm phase. */
const IMPLEMENTED: Record<string, ReactNode> = {
  '/tong-quan': <TongQuanPage />,
  '/bao-cao/cuoi-ngay': <CuoiNgayPage />,
  '/bao-cao/ban-hang': <BanHangReportPage />,
  '/bao-cao/hang-hoa': <HangHoaReportPage />,
  '/bao-cao/khach-hoi-het-hang': <KhachHoiReportPage />,
  '/bao-cao/chay-thu': <ChayThuPage />,
  '/ai/du-bao': <DuBaoPage />,
  '/ai/canh-bao-ton-kho': <CanhBaoTonKhoPage />,
  '/ai/de-xuat-nhap-hang': <DeXuatNhapPage />,
  '/ai/de-xuat-giam-gia': <DeXuatGiamGiaPage />,
  '/ai/hieu-qua-khuyen-mai': <HieuQuaKhuyenMaiPage />,
  '/ai/van-hanh': <VanHanhAiPage />,
  '/thiet-lap/cua-hang': <CuaHangPage />,
  '/thiet-lap/sao-luu': <SaoLuuPage />,
  '/thiet-lap/nguoi-dung': <NguoiDungPage />,
  '/thiet-lap/quy-tac-kinh-doanh': <QuyTacKinhDoanhPage />,
  '/thiet-lap/mau-in': <MauInPage />,
  '/thiet-lap/thuong-hieu': <ThuongHieuPage />,
  '/hang-hoa': <HangHoaListPage />,
  '/hang-hoa/thiet-lap-gia': <ThietLapGiaPage />,
  '/hang-hoa/ton-dau-ky': <TonDauKyPage />,
  '/hang-hoa/ma-vach-gia': <MaVachGiaPage />,
  '/hang-hoa/kiem-kho': <KiemKhoListPage />,
  '/hang-hoa/xuat-huy': <XuatHuyListPage />,
  '/giao-dich/hoa-don': <HoaDonListPage />,
  '/giao-dich/tra-hang': <TraHangListPage />,
  '/giao-dich/dat-hang': <DatHangListPage />,
  '/giao-dich/dat-hang-nhap': <DatHangNhapListPage />,
  '/giao-dich/nhap-hang': <NhapHangListPage />,
  '/giao-dich/tra-hang-nhap': <TraHangNhapListPage />,
  '/doi-tac/khach-hang': <KhachHangListPage />,
  '/doi-tac/nha-cung-cap': <NhaCungCapListPage />,
  '/khuyen-mai': <KhuyenMaiListPage />,
  '/so-quy': <SoQuyPage />,
  '/so-quy/doi-soat-chuyen-khoan': <DoiSoatChuyenKhoanPage />,
  '/ban-hang': <PosPage />,
  '/ban-hang/ket-ca': <KetCaPage />,
  '/thiet-lap/giao-dien': <GiaoDienPage />,
}

const relative = (path: string, base: string) => path.slice(base.length).replace(/^\//, '')

/** Mỗi trang được bọc kiểm quyền (hiển thị 403 nếu vai trò không có quyền của mục menu). */
const page = (leaf: NavLeaf) => (
  <RequirePermission quyen={leaf.quyen}>
    {IMPLEMENTED[leaf.path] ?? <ComingSoon label={leaf.label} phase={leaf.phase} />}
  </RequirePermission>
)

export const appRoutes: RouteObject[] = [
  // Đăng nhập / đổi mật khẩu: ngoài khung quản trị, không qua AuthGate (chỉ có tác dụng khi chạy với backend)
  { path: '/dang-nhap', element: <DangNhapPage />, errorElement: <RouteErrorPage /> },
  { path: '/doi-mat-khau', element: <DoiMatKhauPage />, errorElement: <RouteErrorPage /> },
  {
    path: '/ban-hang',
    element: (
      <AuthGate>
        <PosLayout />
      </AuthGate>
    ),
    errorElement: <RouteErrorPage />,
    children: POS_NAV.map((leaf) =>
      leaf.path === '/ban-hang'
        ? { index: true, element: page(leaf) }
        : { path: relative(leaf.path, '/ban-hang'), element: page(leaf) },
    ),
  },
  {
    path: '/',
    element: (
      <AuthGate>
        <AdminLayout />
      </AuthGate>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <HomeRedirect /> },
      ...NAV_LEAVES.map((leaf) => ({ path: relative(leaf.path, ''), element: page(leaf) })),
      {
        path: 'hang-hoa/kiem-kho/:ma',
        element: (
          <RequirePermission quyen="KIEM_KHO">
            <KiemKhoEditorPage />
          </RequirePermission>
        ),
      },
      {
        path: 'hang-hoa/xuat-huy/:ma',
        element: (
          <RequirePermission quyen="XUAT_HUY">
            <XuatHuyEditorPage />
          </RequirePermission>
        ),
      },
      {
        path: 'giao-dich/dat-hang/tao-moi',
        element: (
          <RequirePermission quyen="BAN_HANG">
            <DatHangCreatePage />
          </RequirePermission>
        ),
      },
      {
        path: 'giao-dich/tra-hang/:ma',
        element: (
          <RequirePermission quyen="TRA_HANG">
            <TraHangEditorPage />
          </RequirePermission>
        ),
      },
      ...(
        [
          ['giao-dich/dat-hang-nhap/:ma', 'DAT_HANG_NHAP', <DatHangNhapEditorPage key="dhn" />],
          ['giao-dich/nhap-hang/:ma', 'NHAP_HANG', <NhapHangEditorPage key="pn" />],
          ['giao-dich/tra-hang-nhap/:ma', 'TRA_HANG_NHAP', <TraHangNhapEditorPage key="thn" />],
          ['khuyen-mai/:ma', 'KHUYEN_MAI_QUAN_LY', <KhuyenMaiEditorPage key="km" />],
        ] as const
      ).map(([path, quyen, element]) => ({
        path,
        element: <RequirePermission quyen={quyen}>{element}</RequirePermission>,
      })),
      {
        path: 'hang-hoa/:maSKU',
        element: (
          <RequirePermission quyen="HANG_HOA_XEM">
            <SanPhamDetailPage />
          </RequirePermission>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
