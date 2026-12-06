/** Kiểu dữ liệu chung của Trợ lý RSMart: câu trả lời (dạng khối để hiển thị + kiểm thử), ngữ cảnh, ý định. */
import type { Quyen } from '../api/types.ts'
import type { LocalDate } from '../domain/date.ts'
import type { TroLyApi } from './api.ts'
import type { KhaiNiem } from './nlu/lexicon.ts'
import type { PhanTich } from './nlu/matcher.ts'

export type Tone = 'tot' | 'canh-bao' | 'loi' | 'trung-tinh'

/** Một khối trong câu trả lời. Văn bản hỗ trợ **in đậm**. */
export type Khoi =
  | { loai: 'van-ban'; noiDung: string }
  | { loai: 'buoc'; buoc: string[] }
  | { loai: 'bang'; cot: Array<{ ten: string; phai?: boolean }>; dong: string[][]; ghiChu?: string }
  | { loai: 'thong-so'; muc: Array<{ nhan: string; giaTri: string; tone?: Tone }> }
  | { loai: 'lien-ket'; muc: Array<{ nhan: string; duongDan: string }> }
  | { loai: 'nhan'; noiDung: string; tone: Tone }
  | { loai: 'luu-y'; noiDung: string; tone?: Tone }

export interface SanPhamNho {
  maSKU: string
  tenSanPham: string
}

export interface TraLoi {
  khoi: Khoi[]
  /** Câu hỏi tiếp theo gợi ý (bấm là hỏi). */
  goiY?: string[]
  /** Ý định đã trả lời (để hỏi tiếp "còn … thì sao?"). */
  yDinh?: string
  /** Mặt hàng vừa nói tới (để hỏi tiếp "nó", "món đó", "còn hạn không"). */
  sanPham?: SanPhamNho
  /** Tên hàng người dùng vừa gõ (khi tìm ra nhiều hàng). */
  tenHangHoi?: string
}

export interface TaiKhoanNho {
  hoTen: string
  tenVaiTro: string
  maVaiTro: string
}

/** Trí nhớ ngắn của cuộc trò chuyện. */
export interface TriNho {
  yDinhTruoc?: string
  sanPhamTruoc?: SanPhamNho
  tenHangTruoc?: string
}

export interface NguCanh {
  cauHoi: string
  pt: PhanTich
  /** Tên hàng trong câu hỏi (đã bỏ từ đệm và khái niệm), rỗng nếu không có. */
  tenHang: string
  /** Câu có đại từ chỉ mặt hàng vừa nói ("nó", "món này"). */
  daiTu: boolean
  triNho: TriNho
  can: (q: Quyen) => boolean
  taiKhoan: TaiKhoanNho
  api: TroLyApi
  homNay: LocalDate
  duongDan: string
}

export type NhomYDinh = 'huong-dan' | 'hang-hoa' | 'so-lieu' | 'ai' | 'tro-chuyen'

export interface YDinh {
  id: string
  nhom: NhomYDinh
  /** Câu hỏi chuẩn (hiện ở "Ý bạn là…?" và câu gợi ý). */
  tieuDe: string
  cauMau: readonly string[]
  khaiNiemChinh?: readonly KhaiNiem[]
  /** Cần đủ các quyền này (thiếu → từ chối, không gọi API). */
  quyen?: readonly Quyen[]
  /** Câu hỏi về một mặt hàng cụ thể ("giá coca", "tồn sữa tươi"). */
  coTenHang?: boolean
  traLoi: (ctx: NguCanh) => Promise<TraLoi> | TraLoi
}
