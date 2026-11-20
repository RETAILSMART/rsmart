/** Mô tả khuyến mại bằng tiếng Việt, sinh từ quy tắc (Khuyen_mai.moTa — "sinh từ quy tắc") — dùng chung UI & API. */
import { formatVnd } from './money.ts'
import type { KhuyenMaiQuyTac } from './promotion.ts'
import { formatQuantity } from './uom.ts'

const THU = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

export interface PromotionNames {
  danhMuc: (ma: string) => string
  sanPham: (ma: string) => string
  nhomKhach?: (ma: string) => string
}

export function describeOffer(
  km: Pick<KhuyenMaiQuyTac, 'hinhThuc' | 'uuDai' | 'dieuKien'>,
  names: PromotionNames,
): string {
  const u = km.uuDai
  const d = km.dieuKien
  const minQty = d.soLuongToiThieuMoiDong
  if (km.hinhThuc === 'MUA_HANG_TANG_HANG') {
    const gifts = (u.hangTang ?? [])
      .map((g) => `${formatQuantity(g.soLuong)} ${names.sanPham(g.maSKU)}`)
      .join(' + ')
    return `Mua ${minQty ? formatQuantity(minQty) : '?'} tặng ${gifts || '?'} (mua bội số được tặng bội số)`
  }
  const value =
    u.phanTramGiam !== null
      ? `${formatQuantity(u.phanTramGiam)}%`
      : u.soTienGiam !== null
        ? formatVnd(u.soTienGiam)
        : '?'
  if (km.hinhThuc === 'GIAM_GIA_HOA_DON') {
    const cap =
      u.phanTramGiam !== null && u.giamToiDaHoaDon !== null ? ` (tối đa ${formatVnd(u.giamToiDaHoaDon)})` : ''
    const min = d.giaTriDonToiThieu ? ` từ ${formatVnd(d.giaTriDonToiThieu)}` : ''
    return `Giảm ${value} hóa đơn${min}${cap}`
  }
  const cap =
    u.phanTramGiam !== null && u.giamToiDaMoiDong !== null
      ? ` (tối đa ${formatVnd(u.giamToiDaMoiDong)}/dòng)`
      : ''
  const qty = minQty && minQty !== '1' ? ` khi mua từ ${formatQuantity(minQty)}` : ''
  const min = d.giaTriDonToiThieu ? `, hóa đơn từ ${formatVnd(d.giaTriDonToiThieu)}` : ''
  return `Giảm ${value} mỗi dòng${qty}${cap}${min}`
}

export function describeScope(km: Pick<KhuyenMaiQuyTac, 'apDungCho'>, names: PromotionNames): string {
  const s = km.apDungCho
  let base: string
  if (s.loai === 'TAT_CA') base = 'Mọi hàng hóa'
  else if (s.loai === 'SAN_PHAM')
    base = s.maSKU.length <= 2 ? s.maSKU.map(names.sanPham).join(', ') : `${s.maSKU.length} hàng hóa`
  else
    base = `Nhóm ${s.maDanhMuc.map(names.danhMuc).join(', ')}${s.baoGomDanhMucCon ? ' (gồm nhóm con)' : ''}`
  return s.maDanhMucLoaiTru.length ? `${base}, trừ ${s.maDanhMucLoaiTru.map(names.danhMuc).join(', ')}` : base
}

export function describeSchedule(
  km: Pick<KhuyenMaiQuyTac, 'lichApDung' | 'nhomKhachHangApDung'>,
  names: PromotionNames,
): string {
  const parts: string[] = []
  const thu = km.lichApDung.thuTrongTuan
  if (thu?.length && thu.length < 7)
    parts.push(
      [...thu]
        .sort((a, b) => a - b)
        .map((t) => THU[t])
        .join(', '),
    )
  const khung = km.lichApDung.khungGio
  if (khung?.length) parts.push(khung.map((k) => `${k.tu}–${k.den}`).join(', '))
  if (km.nhomKhachHangApDung?.length)
    parts.push(`Khách: ${km.nhomKhachHangApDung.map((m) => names.nhomKhach?.(m) ?? m).join(', ')}`)
  return parts.length ? parts.join(' · ') : 'Mọi ngày, cả ngày'
}

export function describePromotion(
  km: Pick<
    KhuyenMaiQuyTac,
    'hinhThuc' | 'uuDai' | 'dieuKien' | 'apDungCho' | 'lichApDung' | 'nhomKhachHangApDung' | 'choPhepCongDon'
  >,
  names: PromotionNames,
): string {
  return `${describeOffer(km, names)} — ${describeScope(km, names)}. ${describeSchedule(km, names)}. ${
    km.choPhepCongDon ? 'Cho cộng dồn' : 'Không cộng dồn'
  }.`
}
