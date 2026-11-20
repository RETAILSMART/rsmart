import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, ItemResponse, TaiKhoanHienTai, VaiTro } from '../../api/types.ts'
import { collection } from '../db.ts'
import type { VaiTroRecord } from '../records.ts'
import { apiPath, authorize, simulateLatency } from './http.ts'

const toVaiTro = ({ _id, ...v }: VaiTroRecord): VaiTro => {
  void _id
  return v
}

/**
 * Hai API này KHÔNG bị ảnh hưởng bởi công tắc giả lập lỗi — để giao diện vẫn hiện menu tài khoản và tắt được công tắc.
 */
export const taiKhoanHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<TaiKhoanHienTai> | ApiErrorBody>(
    apiPath('/tai-khoan/hien-tai'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { boQuaGiaLapLoi: true, choPhepKhiCanDoiMatKhau: true })
      if (session instanceof Response) return session
      const { maNguoiDung, hoTen, tenDangNhap } = session.nguoiDung
      return HttpResponse.json<ItemResponse<TaiKhoanHienTai>>({
        data: {
          nguoiDung: { maNguoiDung, hoTen, tenDangNhap },
          vaiTro: toVaiTro(session.vaiTro),
          batBuocDoiMatKhau: session.canDoiMatKhau,
        },
      })
    },
  ),

  /**
   * Danh sách vai trò. Bản giả lập chỉ yêu cầu đã đăng nhập (dùng cho bộ chuyển vai trò demo);
   * backend thật sẽ yêu cầu NGUOI_DUNG_QUAN_LY khi xây màn hình phân quyền (Phase 2 · Sprint UI-4).
   */
  http.get<PathParams, DefaultBodyType, ItemResponse<VaiTro[]> | ApiErrorBody>(
    apiPath('/vai-tro'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { boQuaGiaLapLoi: true })
      if (session instanceof Response) return session
      const data = (await collection('Vai_tro')).map(toVaiTro)
      return HttpResponse.json<ItemResponse<VaiTro[]>>({ data })
    },
  ),
]
