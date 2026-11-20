/**
 * Khách hỏi mà hết hàng (lost sales — CLAUDE.md §6.1, chủ dự án chốt 18/11/2026): thu ngân ghi 3 trường hợp —
 * mặt hàng có bán nhưng đã hết, còn nhưng không đủ số khách cần, hoặc hàng cửa hàng chưa kinh doanh (mô tả ngắn).
 * Dữ liệu cho AI (ngày có khách hỏi mà hết → ngày bán bị thiếu hàng) và báo cáo "Khách hỏi mà hết hàng".
 */
import type { BaoCaoKhachHoi, KhachHoiMatHang, NhuCauBiMat, TongQuan } from '../../api/types.ts'
import {
  type DecimalString,
  addDecimal,
  compareDecimal,
  fractionDigits,
  isDecimalString,
  normalizeDecimal,
} from '../../domain/decimal.ts'
import { type LocalDate, addDays } from '../../domain/date.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type TxCollections, type Tx, newObjectId } from '../db.ts'
import type { NguoiDungRecord, NhuCauBiMatRecord, SanPhamRecord } from '../records.ts'
import { type ServiceContext, invalid } from './core.ts'

/** Bấm lặp: cùng người, cùng mặt hàng / mô tả trong khoảng này → trả lại lần ghi trước (POC, chưa kiểm chứng). */
export const KHOANG_CHONG_TRUNG_GIAY = 60
export const MO_TA_TOI_THIEU = 2
export const MO_TA_TOI_DA = 120
export const SO_LUONG_TOI_DA = '100000'

export interface NhuCauBiMatInput {
  maSKU: string | null
  moTaHangHoa: string | null
  soLuongUocTinh: DecimalString | null
}

const chuanMoTa = (s: string) => s.trim().replace(/\s+/g, ' ')
const khoaMoTa = (s: string) => chuanMoTa(s).toLocaleLowerCase('vi')

/** Phạm vi giao dịch: mặt hàng được hỏi, ca đang mở, các lần ghi hôm nay + hôm qua (chống bấm lặp qua nửa đêm). */
export const phamViNhuCauBiMat = (
  input: Pick<NhuCauBiMatInput, 'maSKU'>,
  today: LocalDate,
): TxCollections => [
  'Don_vi_tinh',
  'Nguoi_dung',
  { name: 'San_pham', where: input.maSKU ? { maSKU: input.maSKU } : [] },
  { name: 'Ca_lam_viec', where: { trangThai: 'DANG_MO' } },
  { name: 'Nhu_cau_bi_mat', where: { ngayNghiepVu: { gte: addDays(today, -1), lte: today } } },
]

export function toNhuCauBiMat(
  r: NhuCauBiMatRecord,
  lookup: {
    sanPham: (ma: string) => Pick<SanPhamRecord, 'tenSanPham' | 'maDonVi'> | undefined
    tenDonVi: (ma: string) => string | undefined
    nguoiDung: (ma: string) => Pick<NguoiDungRecord, 'hoTen'> | undefined
  },
  trung = false,
): NhuCauBiMat {
  const sp = r.maSKU ? lookup.sanPham(r.maSKU) : undefined
  return {
    id: r._id,
    maSKU: r.maSKU,
    tenSanPham: sp?.tenSanPham ?? null,
    tenDonVi: sp ? (lookup.tenDonVi(sp.maDonVi) ?? sp.maDonVi) : null,
    moTaHangHoa: r.moTaHangHoa,
    soLuongUocTinh: r.soLuongUocTinh,
    thoiDiem: r.thoiDiem,
    ngayNghiepVu: r.ngayNghiepVu,
    maNguoiDung: r.maNguoiDung,
    tenNguoiDung: lookup.nguoiDung(r.maNguoiDung)?.hoTen ?? r.maNguoiDung,
    maCa: r.maCa,
    trung,
  }
}

export function ghiNhuCauBiMat(tx: Tx, ctx: ServiceContext, input: NhuCauBiMatInput): NhuCauBiMat {
  const moTa = input.moTaHangHoa === null ? null : chuanMoTa(input.moTaHangHoa)
  if ((input.maSKU === null) === (moTa === null || moTa === ''))
    throw invalid('Chọn mặt hàng khách hỏi, hoặc gõ mô tả nếu cửa hàng chưa bán mặt hàng đó', {
      truongLoi: { maSKU: 'Chọn mặt hàng hoặc gõ mô tả' },
    })
  if (moTa !== null && input.maSKU === null && (moTa.length < MO_TA_TOI_THIEU || moTa.length > MO_TA_TOI_DA))
    throw invalid(`Mô tả hàng hóa từ ${MO_TA_TOI_THIEU} đến ${MO_TA_TOI_DA} ký tự`, {
      truongLoi: { moTaHangHoa: `Từ ${MO_TA_TOI_THIEU} đến ${MO_TA_TOI_DA} ký tự` },
    })
  const sp = input.maSKU ? tx.all('San_pham').find((s) => s.maSKU === input.maSKU) : undefined
  if (input.maSKU && !sp)
    throw invalid(`Không có mặt hàng ${input.maSKU}`, { truongLoi: { maSKU: 'Không có mặt hàng này' } })

  let soLuong: DecimalString | null = null
  if (input.soLuongUocTinh !== null) {
    const raw = input.soLuongUocTinh.trim()
    const sai = (msg: string) => invalid(msg, { truongLoi: { soLuongUocTinh: msg } })
    if (!isDecimalString(raw) || compareDecimal(raw, '0') <= 0) throw sai('Số lượng phải lớn hơn 0')
    if (compareDecimal(raw, SO_LUONG_TOI_DA) > 0) throw sai('Số lượng quá lớn')
    const unit = sp ? tx.all('Don_vi_tinh').find((d) => d.maDonVi === sp.maDonVi) : undefined
    if (unit ? !isQuantityValidForUnit(raw, unit) : fractionDigits(raw) > 3)
      throw sai(
        unit && !unit.choPhepSoLe ? `${unit.tenDonVi} chỉ nhập số nguyên` : 'Tối đa 3 chữ số thập phân',
      )
    soLuong = normalizeDecimal(raw)
  }

  const users = tx.all('Nguoi_dung')
  const donVi = tx.all('Don_vi_tinh')
  const lookup = {
    sanPham: (ma: string) => (sp && sp.maSKU === ma ? sp : undefined),
    tenDonVi: (ma: string) => donVi.find((d) => d.maDonVi === ma)?.tenDonVi,
    nguoiDung: (ma: string) => users.find((u) => u.maNguoiDung === ma),
  }

  // Bấm lặp (Enter hai lần, máy quét đọc hai lần): trả lại lần ghi trước, không đếm hai lần
  const nowMs = Date.parse(ctx.now)
  const lap = tx
    .all('Nhu_cau_bi_mat')
    .filter(
      (r) =>
        r.maNguoiDung === ctx.maNguoiDung &&
        (input.maSKU
          ? r.maSKU === input.maSKU
          : r.maSKU === null && khoaMoTa(r.moTaHangHoa ?? '') === khoaMoTa(moTa ?? '')) &&
        nowMs - Date.parse(r.thoiDiem) < KHOANG_CHONG_TRUNG_GIAY * 1000 &&
        nowMs >= Date.parse(r.thoiDiem),
    )
    .sort((a, b) => b.thoiDiem.localeCompare(a.thoiDiem))[0]
  if (lap) return toNhuCauBiMat(lap, lookup, true)

  const ca = tx.all('Ca_lam_viec').find((c) => c.maNguoiDung === ctx.maNguoiDung && c.trangThai === 'DANG_MO')
  const doc: NhuCauBiMatRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maCuaHang: ctx.maCuaHang,
    maSKU: input.maSKU,
    moTaHangHoa: input.maSKU ? null : moTa,
    soLuongUocTinh: soLuong,
    thoiDiem: ctx.now,
    ngayNghiepVu: ctx.today,
    maNguoiDung: ctx.maNguoiDung,
    maCa: ca?.maCa ?? null,
  }
  tx.put('Nhu_cau_bi_mat', doc)
  return toNhuCauBiMat(doc, lookup)
}

export interface KhachHoiNguon {
  records: readonly NhuCauBiMatRecord[]
  sanPham: ReadonlyMap<string, Pick<SanPhamRecord, 'tenSanPham' | 'maDonVi'>>
  tenDonVi: (ma: string) => string | undefined
  nguoiDung: ReadonlyMap<string, Pick<NguoiDungRecord, 'hoTen'>>
  soLuongCoTheBan: (maSKU: string) => DecimalString
}

export const SO_LAN_GHI_GAN_DAY = 200

export function baoCaoKhachHoi(src: KhachHoiNguon, tuNgay: LocalDate, denNgay: LocalDate): BaoCaoKhachHoi {
  const lookup = {
    sanPham: (ma: string) => src.sanPham.get(ma),
    tenDonVi: src.tenDonVi,
    nguoiDung: (ma: string) => src.nguoiDung.get(ma),
  }
  const bySku = new Map<
    string,
    { soLan: number; ngay: Set<string>; soLuong: DecimalString; lanCuoi: string }
  >()
  const byMoTa = new Map<string, { moTa: string; soLan: number; lanCuoi: string }>()
  for (const r of src.records) {
    if (r.maSKU) {
      const a = bySku.get(r.maSKU) ?? { soLan: 0, ngay: new Set<string>(), soLuong: '0', lanCuoi: r.thoiDiem }
      a.soLan += 1
      a.ngay.add(r.ngayNghiepVu)
      if (r.soLuongUocTinh) a.soLuong = addDecimal(a.soLuong, r.soLuongUocTinh)
      if (r.thoiDiem > a.lanCuoi) a.lanCuoi = r.thoiDiem
      bySku.set(r.maSKU, a)
    } else if (r.moTaHangHoa) {
      const k = khoaMoTa(r.moTaHangHoa)
      const a = byMoTa.get(k) ?? { moTa: chuanMoTa(r.moTaHangHoa), soLan: 0, lanCuoi: r.thoiDiem }
      a.soLan += 1
      if (r.thoiDiem >= a.lanCuoi) {
        a.lanCuoi = r.thoiDiem
        a.moTa = chuanMoTa(r.moTaHangHoa) // hiện cách viết gần nhất
      }
      byMoTa.set(k, a)
    }
  }
  const theoMatHang: KhachHoiMatHang[] = [...bySku].map(([maSKU, a]) => {
    const sp = src.sanPham.get(maSKU)
    return {
      maSKU,
      tenSanPham: sp?.tenSanPham ?? maSKU,
      tenDonVi: sp ? (src.tenDonVi(sp.maDonVi) ?? sp.maDonVi) : '',
      soLan: a.soLan,
      soNgay: a.ngay.size,
      soLuongUocTinh: normalizeDecimal(a.soLuong),
      lanCuoi: a.lanCuoi,
      soLuongCoTheBan: src.soLuongCoTheBan(maSKU),
    }
  })
  theoMatHang.sort(
    (a, b) => b.soLan - a.soLan || b.lanCuoi.localeCompare(a.lanCuoi) || a.maSKU.localeCompare(b.maSKU),
  )
  const hangChuaKinhDoanh = [...byMoTa.values()].sort(
    (a, b) => b.soLan - a.soLan || b.lanCuoi.localeCompare(a.lanCuoi) || a.moTa.localeCompare(b.moTa),
  )
  const ganDay = [...src.records]
    .sort((a, b) => b.thoiDiem.localeCompare(a.thoiDiem) || b._id.localeCompare(a._id))
    .slice(0, SO_LAN_GHI_GAN_DAY)
    .map((r) => toNhuCauBiMat(r, lookup))
  return { tuNgay, denNgay, tongLan: src.records.length, theoMatHang, hangChuaKinhDoanh, ganDay }
}

/** Ô "Khách hỏi mà hết hàng hôm nay" của Tổng quan: số lần + 5 mặt hàng / mô tả bị hỏi nhiều nhất. */
export function khachHoiTongQuan(
  records: readonly NhuCauBiMatRecord[],
  sanPham: ReadonlyMap<string, Pick<SanPhamRecord, 'tenSanPham'>>,
): TongQuan['khachHoiHetHang'] {
  const count = new Map<string, { maSKU: string | null; ten: string; soLan: number; lanCuoi: string }>()
  for (const r of records) {
    const key = r.maSKU ?? `#${khoaMoTa(r.moTaHangHoa ?? '')}`
    const ten = r.maSKU ? (sanPham.get(r.maSKU)?.tenSanPham ?? r.maSKU) : chuanMoTa(r.moTaHangHoa ?? '')
    const a = count.get(key) ?? { maSKU: r.maSKU, ten, soLan: 0, lanCuoi: r.thoiDiem }
    a.soLan += 1
    if (r.thoiDiem >= a.lanCuoi) {
      a.lanCuoi = r.thoiDiem
      a.ten = ten // cách viết gần nhất (như báo cáo)
    }
    count.set(key, a)
  }
  const top = [...count.values()]
    .sort((a, b) => b.soLan - a.soLan || b.lanCuoi.localeCompare(a.lanCuoi) || a.ten.localeCompare(b.ten))
    .slice(0, 5)
    .map(({ maSKU, ten, soLan }) => ({ maSKU, ten, soLan }))
  return { homNay: records.length, top }
}
