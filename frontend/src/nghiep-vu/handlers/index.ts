import { aiHandlers } from './ai.ts'
import { banHangHandlers } from './banHang.ts'
import { baoCaoHandlers } from './baoCao.ts'
import { chayThuHandlers } from './chayThu.ts'
import { danhMucHandlers } from './danhMuc.ts'
import { datHangHandlers } from './datHang.ts'
import { doiSoatChuyenKhoanHandlers } from './doiSoatChuyenKhoan.ts'
import { doiTacHandlers } from './doiTac.ts'
import { heThongHandlers } from './heThong.ts'
import { khoHandlers } from './kho.ts'
import { khuyenMaiHandlers } from './khuyenMai.ts'
import { maVachGiaHandlers } from './maVachGia.ts'
import { muaHangHandlers } from './muaHang.ts'
import { nhuCauBiMatHandlers } from './nhuCauBiMat.ts'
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
  ...maVachGiaHandlers,
  ...sanPhamHandlers,
  ...sanPhamWriteHandlers,
  ...khoHandlers,
  ...banHangHandlers,
  ...nhuCauBiMatHandlers,
  ...datHangHandlers,
  ...doiTacHandlers,
  ...tonDauKyHandlers,
  ...muaHangHandlers,
  ...khuyenMaiHandlers,
  ...soQuyHandlers,
  ...doiSoatChuyenKhoanHandlers,
  ...aiHandlers,
  ...baoCaoHandlers,
  ...chayThuHandlers,
  ...thietLapHandlers,
]
