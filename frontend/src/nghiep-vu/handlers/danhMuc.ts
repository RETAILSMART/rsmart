import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, DanhMuc, DonViHienThi, ItemResponse, ThuongHieu } from '../../api/types.ts'
import { collection } from '../db.ts'
import { apiPath, authorize, simulateLatency } from './http.ts'

export const danhMucHandlers = [
  /** Danh sách phẳng nhóm hàng (sắp theo cấp rồi thứ tự), kèm số sản phẩm gồm cả nhóm con. */
  http.get<PathParams, DefaultBodyType, ItemResponse<DanhMuc[]> | ApiErrorBody>(
    apiPath('/danh-muc'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const [danhMuc, sanPham] = await Promise.all([collection('Danh_muc'), collection('San_pham')])
      const parentOf = new Map(danhMuc.map((d) => [d.maDanhMuc, d.maDanhMucCha]))
      const counts = new Map<string, number>()
      for (const sp of sanPham) {
        for (let ma: string | null | undefined = sp.maDanhMuc; ma; ma = parentOf.get(ma)) {
          counts.set(ma, (counts.get(ma) ?? 0) + 1)
        }
      }
      const data = danhMuc
        .map((d): DanhMuc => ({
          maDanhMuc: d.maDanhMuc,
          tenDanhMuc: d.tenDanhMuc,
          maDanhMucCha: d.maDanhMucCha,
          capDo: d.capDo,
          laDanhMucLa: d.laDanhMucLa,
          thuTu: d.thuTu,
          soSanPham: counts.get(d.maDanhMuc) ?? 0,
        }))
        .sort((a, b) => a.capDo - b.capDo || a.thuTu - b.thuTu || a.maDanhMuc.localeCompare(b.maDanhMuc))
      return HttpResponse.json<ItemResponse<DanhMuc[]>>({ data })
    },
  ),

  /** Thương hiệu có ít nhất 1 sản phẩm, sắp theo tên. */
  http.get<PathParams, DefaultBodyType, ItemResponse<ThuongHieu[]> | ApiErrorBody>(
    apiPath('/thuong-hieu'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const tatCa = new URL(request.url).searchParams.get('tatCa') === 'true'
      const [thuongHieu, sanPham] = await Promise.all([collection('Thuong_hieu'), collection('San_pham')])
      const counts = new Map<string, number>()
      for (const sp of sanPham) {
        if (sp.maThuongHieu) counts.set(sp.maThuongHieu, (counts.get(sp.maThuongHieu) ?? 0) + 1)
      }
      const collator = new Intl.Collator('vi', { sensitivity: 'base' })
      const data = thuongHieu
        .map((t): ThuongHieu => ({
          maThuongHieu: t.maThuongHieu,
          tenThuongHieu: t.tenThuongHieu,
          laNhanHangRieng: t.laNhanHangRieng,
          dangKinhDoanh: t.dangKinhDoanh,
          soSanPham: counts.get(t.maThuongHieu) ?? 0,
        }))
        // Mặc định chỉ thương hiệu đang có hàng (bộ lọc danh sách hàng hóa); tatCa=true cho form & màn hình quản lý
        .filter((t) => tatCa || t.soSanPham > 0)
        .sort((a, b) => collator.compare(a.tenThuongHieu, b.tenThuongHieu))
      return HttpResponse.json<ItemResponse<ThuongHieu[]>>({ data })
    },
  ),

  /** Đơn vị tính (sắp theo tên). */
  http.get<PathParams, DefaultBodyType, ItemResponse<DonViHienThi[]> | ApiErrorBody>(
    apiPath('/don-vi-tinh'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'HANG_HOA_XEM' })
      if (session instanceof Response) return session
      const collator = new Intl.Collator('vi', { sensitivity: 'base' })
      const data = (await collection('Don_vi_tinh'))
        .map(({ maDonVi, tenDonVi, choPhepSoLe, soChuSoThapPhan }) => ({
          maDonVi,
          tenDonVi,
          choPhepSoLe,
          soChuSoThapPhan,
        }))
        .sort((a, b) => collator.compare(a.tenDonVi, b.tenDonVi))
      return HttpResponse.json<ItemResponse<DonViHienThi[]>>({ data })
    },
  ),
]
