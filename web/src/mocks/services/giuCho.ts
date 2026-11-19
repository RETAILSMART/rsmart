/**
 * Giữ hàng cho đơn đặt (DMC-26, chủ dự án chốt 19/11/2026): `Ton_kho.soLuongDaGiuCho` theo MẶT HÀNG (không theo lô —
 * lúc khách lấy hàng mới chọn lô FEFO). Tồn khả dụng = Σ lô còn bán được − giữ chỗ (domain/fefo.availableQuantity).
 * Dùng chung cho đơn đặt (giữ / trả giữ chỗ), bán hàng (không bán vào phần đang giữ) và hủy hóa đơn của đơn đặt.
 */
import {
  addDecimal,
  isPositiveDecimal,
  maxDecimal,
  normalizeDecimal,
  subDecimal,
} from '../../domain/decimal.ts'
import type { DecimalString } from '../../domain/decimal.ts'
import type { Tx } from '../db.ts'
import type { DatHangRecord } from '../records.ts'
import { edit } from './core.ts'

/** Σ số lượng (đơn vị cơ bản) theo mặt hàng của các dòng đơn đặt. */
export function soLuongTheoMatHang(
  chiTiet: ReadonlyArray<Pick<DatHangRecord['chiTiet'][number], 'maSKU' | 'soLuongQuyDoi'>>,
): Map<string, DecimalString> {
  const out = new Map<string, DecimalString>()
  for (const l of chiTiet) out.set(l.maSKU, addDecimal(out.get(l.maSKU) ?? '0', l.soLuongQuyDoi))
  return out
}

/** Cộng (giữ) / trừ (trả) giữ chỗ của từng mặt hàng; trả quá phần đang giữ → về 0 (không bao giờ âm). */
export function doiGiuCho(
  tx: Tx,
  maCuaHang: string,
  theoMatHang: ReadonlyMap<string, DecimalString>,
  chieu: 1 | -1,
): void {
  for (const [maSKU, qty] of theoMatHang) {
    if (!isPositiveDecimal(qty)) continue
    const ton = tx.all('Ton_kho').find((t) => t.maCuaHang === maCuaHang && t.maSKU === maSKU)
    if (!ton) throw new Error(`Thiếu Ton_kho của ${maSKU}`)
    const row = edit(ton)
    row.soLuongDaGiuCho = normalizeDecimal(
      chieu === 1
        ? addDecimal(ton.soLuongDaGiuCho, qty)
        : maxDecimal('0', subDecimal(ton.soLuongDaGiuCho, qty)),
    )
    tx.put('Ton_kho', row)
  }
}

/** Giữ chỗ hiện tại của một mặt hàng (đơn vị cơ bản). */
export function dangGiu(tx: Tx, maCuaHang: string, maSKU: string): DecimalString {
  return tx.all('Ton_kho').find((t) => t.maCuaHang === maCuaHang && t.maSKU === maSKU)?.soLuongDaGiuCho ?? '0'
}

/** Mã các đơn đang giữ một mặt hàng (để báo thu ngân "đang giữ cho đơn DH…"). Cần Dat_hang DA_XAC_NHAN trong phạm vi. */
export function donDangGiu(tx: Tx, maSKU: string, tru?: string | null): string[] {
  return tx
    .all('Dat_hang')
    .filter(
      (d) => d.trangThai === 'DA_XAC_NHAN' && d.maDatHang !== tru && d.chiTiet.some((l) => l.maSKU === maSKU),
    )
    .map((d) => d.maDatHang)
    .sort()
}
