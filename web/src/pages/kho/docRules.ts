/** Hằng số & quy tắc dùng chung cho chứng từ kho (kiểm kho, xuất hủy). */
import type { LyDoXuatHuy } from '../../api/types.ts'
import { compareDecimal, isDecimalString } from '../../domain/decimal.ts'
import { type UnitRule, isQuantityValidForUnit } from '../../domain/uom.ts'

export const TRANG_THAI_PHIEU: Record<string, { label: string; tone: 'orange' | 'green' | 'neutral' }> = {
  PHIEU_TAM: { label: 'Phiếu tạm', tone: 'orange' },
  DA_CAN_BANG: { label: 'Đã cân bằng kho', tone: 'green' },
  HOAN_THANH: { label: 'Hoàn thành', tone: 'green' },
  DA_HUY: { label: 'Đã hủy', tone: 'neutral' },
  NHAP: { label: 'Nháp', tone: 'neutral' },
  DA_GUI: { label: 'Đã gửi NCC', tone: 'orange' },
  NHAN_MOT_PHAN: { label: 'Nhận một phần', tone: 'orange' },
}

export const LY_DO_LABEL: Record<LyDoXuatHuy, string> = {
  HET_HAN: 'Hết hạn',
  HONG: 'Hỏng',
  MAT: 'Mất',
  KHAC: 'Khác',
}

/** Lỗi của một số lượng nhập trên dòng chứng từ (null = hợp lệ). */
export function qtyError(
  value: string | undefined | null,
  unit: UnitRule & { tenDonVi: string },
  opts: { allowZero: boolean; max?: string; maxLabel?: string },
): string | null {
  if (value === undefined || value === null || value === '') return 'Chưa nhập'
  if (!isDecimalString(value)) return 'Không phải số'
  const sign = compareDecimal(value, '0')
  if (sign < 0 || (!opts.allowZero && sign === 0)) return opts.allowZero ? 'Phải ≥ 0' : 'Phải > 0'
  if (!isQuantityValidForUnit(value, unit)) {
    return unit.choPhepSoLe
      ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
      : `${unit.tenDonVi} không cho số lẻ`
  }
  if (opts.max !== undefined && compareDecimal(value, opts.max) > 0)
    return `${opts.maxLabel ?? 'Vượt'} (${opts.max})`
  return null
}
