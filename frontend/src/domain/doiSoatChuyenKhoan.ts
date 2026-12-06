/**
 * Ghép dòng tiền vào trên sao kê với phiếu thu chuyển khoản (DMC-28) — hàm thuần, dùng chung cho xem trước và ghi:
 *   1. Dòng đã đối soát trước đó (cùng khóa, hoặc mã RSM + số tiền của phiếu đã đối soát — VD SePay đã tự khớp) →
 *      DA_DOI_SOAT (bỏ qua — tải lại cùng sao kê / sao kê sau SePay không ghi trùng).
 *   2. Nội dung có mã "RSM xxxxxxxx" của phiếu chưa khớp: đúng số tiền → KHOP; lệch → LECH_SO_TIEN (người dùng xử lý).
 *   3. Không có mã: đúng MỘT phiếu chưa khớp cùng số tiền, lệch ≤ 1 ngày → GOI_Y (người dùng xác nhận) — POC heuristic.
 *   4. Còn lại → KHONG_RO (tiền vào không thuộc chứng từ nào / cần ghép tay).
 * Mỗi phiếu chỉ khớp một dòng; dòng xét theo thứ tự thời gian.
 */
import { type LocalDate, diffDays } from './date.ts'
import { type DongSaoKe, khoaDongSaoKe, maRsmTrongNoiDung } from './saoKe.ts'

export const LECH_NGAY_GOI_Y = 1

export interface PhieuChuyenKhoan {
  maPhieu: string
  soTien: number
  ngay: LocalDate
  maChungTu: string | null
  /** Mã đối chiếu RSM (8 ký tự in hoa) của hóa đơn; null với phiếu không có (cọc, thu nợ…). */
  maRsm: string[]
  daDoiSoat: boolean
}

export type KetQuaGhep = 'KHOP' | 'LECH_SO_TIEN' | 'GOI_Y' | 'KHONG_RO' | 'DA_DOI_SOAT'

export interface DongGhep {
  dong: DongSaoKe
  khoa: string
  ketQua: KetQuaGhep
  maRsm: string | null
  /** Phiếu được khớp / gợi ý / có mã nhưng lệch tiền. */
  maPhieu: string | null
}

export function ghepSaoKe(
  dong: readonly DongSaoKe[],
  phieu: readonly PhieuChuyenKhoan[],
  khoaDaCo: ReadonlySet<string>,
): { dong: DongGhep[]; phieuChuaKhop: PhieuChuyenKhoan[] } {
  const used = new Set(phieu.filter((p) => p.daDoiSoat).map((p) => p.maPhieu))
  const byRsm = new Map<string, PhieuChuyenKhoan>()
  for (const p of phieu) for (const m of p.maRsm) byRsm.set(m, p)
  const seenKhoa = new Set<string>()
  const sorted = [...dong].sort(
    (a, b) => (a.thoiDiem ?? a.ngay).localeCompare(b.thoiDiem ?? b.ngay) || a.hang - b.hang,
  )
  const out: DongGhep[] = []
  // Lượt 1: mã RSM (chắc chắn) trước — để gợi ý theo số tiền không "giành" mất phiếu đã có mã
  const pending: Array<{ d: DongSaoKe; khoa: string; maRsm: string | null }> = []
  for (const d of sorted) {
    const khoa = khoaDongSaoKe(d)
    if (khoaDaCo.has(khoa) || seenKhoa.has(khoa)) {
      out.push({ dong: d, khoa, ketQua: 'DA_DOI_SOAT', maRsm: null, maPhieu: null })
      continue
    }
    seenKhoa.add(khoa)
    const maRsm = maRsmTrongNoiDung(d.noiDung)
    const p = maRsm ? byRsm.get(maRsm) : undefined
    // Mã RSM của phiếu đã đối soát từ TRƯỚC (VD SePay tự khớp, sau đó tải sao kê cùng ngày) → cùng một khoản tiền
    if (p?.daDoiSoat && p.soTien === d.soTien) {
      out.push({ dong: d, khoa, ketQua: 'DA_DOI_SOAT', maRsm, maPhieu: p.maPhieu })
      continue
    }
    if (p && !used.has(p.maPhieu)) {
      if (p.soTien === d.soTien) {
        used.add(p.maPhieu)
        out.push({ dong: d, khoa, ketQua: 'KHOP', maRsm, maPhieu: p.maPhieu })
      } else out.push({ dong: d, khoa, ketQua: 'LECH_SO_TIEN', maRsm, maPhieu: p.maPhieu })
      continue
    }
    pending.push({ d, khoa, maRsm })
  }
  // Lượt 2: theo số tiền + ngày (chỉ khi đúng một ứng viên)
  for (const { d, khoa, maRsm } of pending) {
    const cands = phieu.filter(
      (p) =>
        !used.has(p.maPhieu) &&
        p.soTien === d.soTien &&
        Math.abs(diffDays(p.ngay, d.ngay)) <= LECH_NGAY_GOI_Y,
    )
    if (cands.length === 1) {
      const p = cands[0] as PhieuChuyenKhoan
      used.add(p.maPhieu)
      out.push({ dong: d, khoa, ketQua: 'GOI_Y', maRsm, maPhieu: p.maPhieu })
    } else out.push({ dong: d, khoa, ketQua: 'KHONG_RO', maRsm, maPhieu: null })
  }
  out.sort((a, b) => a.dong.hang - b.dong.hang)
  return { dong: out, phieuChuaKhop: phieu.filter((p) => !used.has(p.maPhieu)) }
}
