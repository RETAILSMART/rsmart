import { aiHandlers } from './ai.ts'
import { banHangHandlers } from './banHang.ts'
import { baoCaoHandlers } from './baoCao.ts'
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
import { thietLapHandlers } from './thietLap.ts'
import { tonDauKyHandlers } from './tonDauKy.ts'

export const handlers = [
  ...taiKhoanHandlers,
  ...heThongHandlers,
  ...danhMucHandlers,
  ...sanPhamHandlers,
  ...sanPhamWriteHandlers,
  ...khoHandlers,
  ...banHangHandlers,
  ...doiTacHandlers,
  ...tonDauKyHandlers,
  ...muaHangHandlers,
  ...khuyenMaiHandlers,
  ...soQuyHandlers,
  ...aiHandlers,
  ...baoCaoHandlers,
  ...thietLapHandlers,
]
