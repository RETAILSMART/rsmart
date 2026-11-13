import { banHangHandlers } from './banHang.ts'
import { danhMucHandlers } from './danhMuc.ts'
import { heThongHandlers } from './heThong.ts'
import { khoHandlers } from './kho.ts'
import { sanPhamHandlers } from './sanPham.ts'
import { sanPhamWriteHandlers } from './sanPhamWrite.ts'
import { taiKhoanHandlers } from './taiKhoan.ts'

export const handlers = [
  ...taiKhoanHandlers,
  ...heThongHandlers,
  ...danhMucHandlers,
  ...sanPhamHandlers,
  ...sanPhamWriteHandlers,
  ...khoHandlers,
  ...banHangHandlers,
]
