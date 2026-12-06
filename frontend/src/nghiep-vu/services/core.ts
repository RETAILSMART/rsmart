/**
 * Hạ tầng dùng chung của lớp dịch vụ (mô phỏng service layer của backend Phase 5):
 * lỗi nghiệp vụ, ngữ cảnh người thực hiện, bộ đếm mã chứng từ (Bo_dem), nhật ký thao tác (Audit_log).
 */
import type { Quyen } from '../../api/types.ts'
import type { IsoInstant, LocalDate } from '../../domain/date.ts'
import { type Tx, newObjectId } from '../db.ts'

/** Lỗi nghiệp vụ → HTTP status + mã lỗi + (tuỳ chọn) lỗi theo field. Ném ra trong giao dịch ⇒ không ghi gì. */
export class BusinessError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'BusinessError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const invalid = (message: string, details?: unknown) =>
  new BusinessError(400, 'DU_LIEU_KHONG_HOP_LE', message, details)

/** Người thực hiện "hệ thống" (việc nền của máy chủ — VD đối soát SePay tự động): ghi null vào nguoiTao / Audit_log. */
export const HE_THONG = 'HE_THONG'
export const nguoiThucHien = (ctx: Pick<ServiceContext, 'maNguoiDung'>): string | null =>
  ctx.maNguoiDung === HE_THONG ? null : ctx.maNguoiDung

export interface ServiceContext {
  maCuaHang: string
  /** Mã người dùng (ND…) hoặc HE_THONG. */
  maNguoiDung: string
  can: (q: Quyen) => boolean
  /** Thời điểm nghiệp vụ (ISO UTC) và ngày nghiệp vụ giờ VN tương ứng. */
  now: IsoInstant
  today: LocalDate
  /** IP của người thao tác (chỉ backend biết) → Audit_log.diaChiIP. */
  diaChiIP?: string | null
}

/** Cấp mã tiếp theo từ Bo_dem (VD 'KK' → 'KK000001'); `soThuan` = chỉ trả số (THE_KHO). */
export function nextCounter(tx: Tx, prefix: string): { ma: string; so: number } {
  const counter = tx.all('Bo_dem').find((c) => c._id === prefix)
  if (!counter) throw new Error(`Thiếu bộ đếm ${prefix} trong Bo_dem`)
  const so = counter.giaTri + 1
  tx.put('Bo_dem', { ...counter, giaTri: so })
  return { ma: prefix + String(so).padStart(counter.doDai, '0'), so }
}

/**
 * Khóa tuần tự cho hai thao tác có thể "xung đột ngầm": cùng đọc một chứng từ nhưng ghi vào các document KHÁC nhau
 * (VD hủy hóa đơn ghi Hoa_don, trả hàng ghi Tra_hang mới) — MongoDB chỉ phát hiện xung đột khi hai giao dịch ghi CÙNG
 * document, nên cả hai có thể cùng thành công. Hai thao tác cùng tăng một bộ đếm dùng chung trong Bo_dem → luôn xung
 * đột → MongoDB cho một bên chạy lại trên dữ liệu mới và kiểm lại quy tắc. Bản demo (một luồng) không bị ảnh hưởng.
 */
export function serialize(tx: Tx, khoa: string, moTa: string): void {
  if (!tx.all('Bo_dem').some((c) => c._id === khoa))
    tx.put('Bo_dem', { _id: khoa, giaTri: 0, doDai: 9, moTa })
  nextCounter(tx, khoa)
}

export function audit(
  tx: Tx,
  ctx: ServiceContext,
  entry: {
    hanhDong: string
    collection: string
    ma: string | null
    truoc?: Record<string, unknown> | null
    sau?: Record<string, unknown> | null
    ghiChu?: string | null
  },
): void {
  tx.put('Audit_log', {
    _id: newObjectId(new Date(ctx.now)),
    thoiDiem: ctx.now,
    maNguoiDung: nguoiThucHien(ctx),
    hanhDong: entry.hanhDong,
    doiTuong: { collection: entry.collection, ma: entry.ma },
    truoc: entry.truoc ?? null,
    sau: entry.sau ?? null,
    diaChiIP: ctx.diaChiIP ?? null,
    ghiChu: entry.ghiChu ?? null,
  })
}

/** Bản sao sâu để sửa — KHÔNG BAO GIỜ sửa trực tiếp document đọc từ tx.all(). */
export const edit = <T>(doc: T): T => structuredClone(doc)
