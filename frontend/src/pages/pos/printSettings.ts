import { useCauHinh } from '../../api/hooks.ts'
import type { MauIn } from '../../api/types.ts'

export type { MauIn }

/**
 * Mẫu in hóa đơn dùng chung cả cửa hàng — lưu ở Cau_hinh.mauIn (DMC-18, chủ dự án duyệt 15/11/2026; trước đó lưu
 * theo từng máy). Giá trị mặc định = seed (database/scripts/build_seed.py), dùng khi cấu hình chưa tải xong.
 */
export const MAU_IN_MAC_DINH: MauIn = {
  khoGiay: '80',
  hienDiaChi: true,
  hienSoDienThoai: true,
  hienMaSoThue: false,
  loiCamOn: 'Cảm ơn quý khách — hẹn gặp lại!',
  ghiChuCuoi: 'Giá đã gồm thuế. Hàng đã mua đổi/trả kèm hóa đơn.',
}

export function useMauIn(): MauIn {
  return useCauHinh().data?.mauIn ?? MAU_IN_MAC_DINH
}
