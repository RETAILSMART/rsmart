/**
 * Trợ lý RSMart · C3 — làm sạch dữ liệu trước khi gửi ra dịch vụ ngoài (Claude API).
 * - Bỏ mọi trường có thể là thông tin cá nhân của khách / nhân viên (tên khách, số điện thoại, email, địa chỉ, CCCD…) —
 *   Nghị định 13/2023/NĐ-CP, CLAUDE.md §17: không đưa PII vào prompt LLM.
 * - Che số điện thoại lọt trong chữ tự do (ghi chú, câu hỏi).
 * - Rút gọn: danh sách dài chỉ giữ phần đầu, chuỗi dài bị cắt — đủ để trả lời, không đẩy cả bảng ra ngoài.
 */

/** Tên trường bị bỏ (so khớp không phân biệt hoa thường, bỏ dấu gạch dưới). */
const KHOA_BO =
  /khach|dienthoai|sodienthoai|sdt|email|diachi|cccd|cmnd|matkhau|token|nguoinop|nguoinhan|hoten|tendangnhap|nguoitao|nguoiduyet|nguoiban|thungan|nhanvien|ghichu/i

/** Số điện thoại Việt Nam (0… hoặc +84…, 9–11 chữ số, có thể cách bằng dấu cách / chấm / gạch). */
const SO_DIEN_THOAI = /(?<![\dA-Za-z])(?:\+?84|0)(?:[\s.-]?\d){8,10}(?!\d)/g

export const TOI_DA_MUC = 15
export const TOI_DA_CHUOI = 300

export const cheSoDienThoai = (s: string): string => s.replace(SO_DIEN_THOAI, '[số điện thoại]')

export const laTruongCaNhan = (khoa: string): boolean => KHOA_BO.test(khoa.replace(/_/g, ''))

/** Bản sạch, rút gọn của một giá trị JSON (không sửa giá trị gốc). */
export function lamSach(v: unknown, toiDaMuc = TOI_DA_MUC, sau = 0): unknown {
  if (sau > 8) return '…'
  if (typeof v === 'string') {
    const s = cheSoDienThoai(v)
    return s.length > TOI_DA_CHUOI ? `${s.slice(0, TOI_DA_CHUOI)}…` : s
  }
  if (Array.isArray(v)) {
    const giu = v.slice(0, toiDaMuc).map((x) => lamSach(x, toiDaMuc, sau + 1))
    return v.length > toiDaMuc ? [...giu, `… còn ${v.length - toiDaMuc} mục nữa (không gửi)`] : giu
  }
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) {
      if (laTruongCaNhan(k)) continue
      out[k] = lamSach(x, toiDaMuc, sau + 1)
    }
    return out
  }
  return v
}
