import { danhMucHandlers } from './danhMuc.ts'
import { heThongHandlers } from './heThong.ts'
import { sanPhamHandlers } from './sanPham.ts'
import { taiKhoanHandlers } from './taiKhoan.ts'

export const handlers = [...taiKhoanHandlers, ...heThongHandlers, ...danhMucHandlers, ...sanPhamHandlers]
