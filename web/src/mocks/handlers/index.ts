import { banHangHandlers } from './banHang.ts'
import { danhMucHandlers } from './danhMuc.ts'
import { doiTacHandlers } from './doiTac.ts'
import { heThongHandlers } from './heThong.ts'
import { khoHandlers } from './kho.ts'
import { khuyenMaiHandlers } from './khuyenMai.ts'
import { muaHangHandlers } from './muaHang.ts'
import { sanPhamHandlers } from './sanPham.ts'
import { sanPhamWriteHandlers } from './sanPhamWrite.ts'
import { soQuyHandlers } from './soQuy.ts'
import { taiKhoanHandlers } from './taiKhoan.ts'

export const handlers = [
  ...taiKhoanHandlers,
  ...heThongHandlers,
  ...danhMucHandlers,
  ...sanPhamHandlers,
  ...sanPhamWriteHandlers,
  ...khoHandlers,
  ...banHangHandlers,
  ...doiTacHandlers,
  ...muaHangHandlers,
  ...khuyenMaiHandlers,
  ...soQuyHandlers,
]
