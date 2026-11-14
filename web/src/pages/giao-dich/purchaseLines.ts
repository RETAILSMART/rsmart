/** Dùng chung cho chứng từ mua hàng (đặt hàng nhập, nhập hàng). */
import type { DonViHienThi, SanPhamListItem } from '../../api/types.ts'
import { lineAmount } from '../../domain/money.ts'

export interface UnitOption {
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: string
}

export function unitOptions(sp: Pick<SanPhamListItem, 'maDonVi' | 'donVi' | 'donViQuyDoi'>): UnitOption[] {
  return [
    { maDonVi: sp.maDonVi, tenDonVi: sp.donVi.tenDonVi, heSoQuyDoi: '1' },
    ...sp.donViQuyDoi.map((d) => ({ maDonVi: d.maDonVi, tenDonVi: d.tenDonVi, heSoQuyDoi: d.heSoQuyDoi })),
  ]
}

/** Quy tắc số lượng theo đơn vị giao dịch: đơn vị quy đổi (thùng, lốc…) luôn là số nguyên. */
export function unitRule(base: DonViHienThi, units: UnitOption[], maDonVi: string): DonViHienThi {
  const u = units.find((x) => x.maDonVi === maDonVi)
  return maDonVi === base.maDonVi
    ? base
    : { maDonVi, tenDonVi: u?.tenDonVi ?? maDonVi, choPhepSoLe: false, soChuSoThapPhan: 0 }
}

export const heSoOf = (units: UnitOption[], maDonVi: string) =>
  units.find((u) => u.maDonVi === maDonVi)?.heSoQuyDoi ?? '1'

/** Giá nhập gợi ý / đơn vị giao dịch = giá / đơn vị cơ bản × hệ số (làm tròn 0,5 lên về VND). */
export function suggestedPrice(giaDonViCoBan: number | null | undefined, heSo: string): number | undefined {
  if (giaDonViCoBan == null) return undefined
  return lineAmount(heSo, giaDonViCoBan)
}

/** Gắn lỗi máy chủ dạng "chiTiet.3.hanSuDung" vào khóa dòng tương ứng. */
export function lineErrorsFromServer(
  fieldErrors: Record<string, string>,
  keys: readonly string[],
): { byLine: Record<string, Record<string, string>>; other: Record<string, string> } {
  const byLine: Record<string, Record<string, string>> = {}
  const other: Record<string, string> = {}
  for (const [path, msg] of Object.entries(fieldErrors)) {
    const m = /^chiTiet\.(\d+)\.?(.*)$/.exec(path)
    const key = m ? keys[Number(m[1])] : undefined
    if (key) (byLine[key] ??= {})[m?.[2] || '_'] = msg
    else other[path] = msg
  }
  return { byLine, other }
}
