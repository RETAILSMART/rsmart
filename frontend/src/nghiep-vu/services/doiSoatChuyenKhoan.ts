/**
 * Đối soát chuyển khoản từ file sao kê (DMC-28, chủ dự án chốt 19/11/2026 — phương án A, không dịch vụ trung gian):
 * trình duyệt đọc file → gửi các dòng tiền vào → máy chủ ghép với phiếu thu chuyển khoản (domain/doiSoatChuyenKhoan.ts)
 * → người dùng xác nhận gợi ý / ghép tay / đánh dấu "không thuộc chứng từ" → ghi Doi_soat_chuyen_khoan (So_quy không đổi).
 * Phạm vi đọc: phiếu thu chuyển khoản + hóa đơn trong khoảng ngày của sao kê ± vài ngày (collection lớn dần — Phase 5 · B4).
 */
import type {
  DoiSoatDongKetQua,
  DoiSoatGhiBody,
  DoiSoatGhiKetQua,
  DoiSoatKiemTra,
  DoiSoatNhacViec,
  DoiSoatTinhTrang,
  DongSaoKeBody,
  PhieuChuyenKhoanView,
} from '../../api/types.ts'
import { type LocalDate, addDays, isValidLocalDate } from '../../domain/date.ts'
import { type PhieuChuyenKhoan, ghepSaoKe } from '../../domain/doiSoatChuyenKhoan.ts'
import { isVnd } from '../../domain/money.ts'
import { maRsmTrongNoiDung } from '../../domain/saoKe.ts'
import { type Tx, type TxCollections, newObjectId } from '../db.ts'
import type { DoiSoatChuyenKhoanRecord, HoaDonRecord, SoQuyRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nguoiThucHien } from './core.ts'

export const MAX_DONG_SAO_KE = 2000
/** Đọc phiếu / hóa đơn rộng hơn khoảng ngày sao kê vài ngày (chuyển khoản cuối ngày, ngân hàng ghi ngày hôm sau). */
export const BIEN_NGAY = 3
/** Nhắc phiếu chuyển khoản chưa đối soát trong 30 ngày qua (trước hôm nay). */
export const NGAY_NHAC = 30

export interface DuLieuDoiSoat {
  soQuy: readonly SoQuyRecord[]
  hoaDon: readonly HoaDonRecord[]
  doiSoat: readonly DoiSoatChuyenKhoanRecord[]
}

/** Khoảng ngày của các dòng sao kê (đã nới BIEN_NGAY) — dùng để nạp dữ liệu. */
export function khoangNgay(dong: readonly Pick<DongSaoKeBody, 'ngay'>[]): { tu: LocalDate; den: LocalDate } {
  const ds = dong.map((d) => d.ngay).sort()
  return {
    tu: addDays(ds[0] as LocalDate, -BIEN_NGAY),
    den: addDays(ds[ds.length - 1] as LocalDate, BIEN_NGAY),
  }
}

export const phamViDoiSoat = (tu: LocalDate, den: LocalDate, khoa: readonly string[]): TxCollections => [
  {
    name: 'So_quy',
    where: { ngayNghiepVu: { gte: tu, lte: den }, phuongThuc: 'CHUYEN_KHOAN', loaiPhieu: 'THU' },
  },
  { name: 'Hoa_don', where: { ngayNghiepVu: { gte: tu, lte: den } } },
  {
    name: 'Doi_soat_chuyen_khoan',
    where: [
      { ngayGiaoDich: { gte: addDays(tu, -7), lte: addDays(den, 7) } },
      ...(khoa.length ? [{ khoaGiaoDich: [...khoa] }] : []),
    ],
  },
  'Nguoi_dung',
  'Vai_tro',
  'Audit_log',
]

const laPhieuCK = (p: SoQuyRecord) =>
  p.loaiPhieu === 'THU' && p.phuongThuc === 'CHUYEN_KHOAN' && p.trangThai === 'HOAN_THANH'

/** Phiếu thu chuyển khoản + mã RSM của hóa đơn (nội dung VietQR "RSM xxxxxxxx" hoặc 8 ký tự đầu khóa hóa đơn). */
export function phieuChuyenKhoan(d: DuLieuDoiSoat): PhieuChuyenKhoan[] {
  const hd = new Map(d.hoaDon.map((h) => [h.maHoaDon, h]))
  const daKhop = new Set(d.doiSoat.filter((x) => x.maPhieu).map((x) => x.maPhieu as string))
  return d.soQuy.filter(laPhieuCK).map((p) => {
    const h = p.maChungTuLienQuan ? hd.get(p.maChungTuLienQuan) : undefined
    const ma = new Set<string>()
    if (h && p.nhomThuChi === 'BAN_HANG') {
      for (const t of h.thanhToan)
        if (t.phuongThuc === 'CHUYEN_KHOAN' && t.maGiaoDich) {
          const m = maRsmTrongNoiDung(t.maGiaoDich)
          if (m) ma.add(m)
        }
      const k = h.idempotencyKey.slice(0, 8).toUpperCase()
      if (/^[0-9A-F]{8}$/.test(k)) ma.add(k)
    }
    return {
      maPhieu: p.maPhieu,
      soTien: p.soTien,
      ngay: p.ngayNghiepVu,
      maChungTu: p.maChungTuLienQuan,
      maRsm: [...ma],
      daDoiSoat: daKhop.has(p.maPhieu),
    }
  })
}

const view = (p: SoQuyRecord): PhieuChuyenKhoanView => ({
  maPhieu: p.maPhieu,
  soTien: p.soTien,
  ngay: p.ngayNghiepVu,
  thoiDiem: p.thoiDiem,
  maChungTu: p.maChungTuLienQuan,
  nhomThuChi: p.nhomThuChi,
  tenDoiTac: p.doiTac?.ten ?? null,
})

function kiemDong(dong: readonly DongSaoKeBody[]): void {
  if (!dong.length) throw invalid('File không có dòng tiền vào nào')
  if (dong.length > MAX_DONG_SAO_KE)
    throw invalid(`Tối đa ${MAX_DONG_SAO_KE} dòng mỗi lần — tách sao kê theo ngày`)
  for (const d of dong) {
    if (!isValidLocalDate(d.ngay)) throw invalid(`Hàng ${d.hang}: ngày không hợp lệ`)
    if (!isVnd(d.soTien) || d.soTien < 1) throw invalid(`Hàng ${d.hang}: số tiền phải là số nguyên > 0`)
  }
}

export function kiemTraSaoKe(d: DuLieuDoiSoat, dong: readonly DongSaoKeBody[]): DoiSoatKiemTra {
  kiemDong(dong)
  const { tu, den } = khoangNgay(dong)
  const phieu = phieuChuyenKhoan(d)
  const byMa = new Map(d.soQuy.map((p) => [p.maPhieu, p]))
  const r = ghepSaoKe(dong, phieu, new Set(d.doiSoat.map((x) => x.khoaGiaoDich)))
  const tuSaoKe = addDays(tu, BIEN_NGAY)
  const denSaoKe = addDays(den, -BIEN_NGAY)
  return {
    tuNgay: tuSaoKe,
    denNgay: denSaoKe,
    dong: r.dong.map((g): DoiSoatDongKetQua => ({
      ...g.dong,
      khoa: g.khoa,
      ketQua: g.ketQua,
      maRsm: g.maRsm,
      phieu: g.maPhieu && byMa.get(g.maPhieu) ? view(byMa.get(g.maPhieu) as SoQuyRecord) : null,
    })),
    phieuChuaKhop: r.phieuChuaKhop
      .filter((p) => p.ngay >= tuSaoKe && p.ngay <= denSaoKe)
      .map((p) => view(byMa.get(p.maPhieu) as SoQuyRecord)),
  }
}

export function ghiDoiSoat(tx: Tx, ctx: ServiceContext, body: DoiSoatGhiBody): DoiSoatGhiKetQua {
  kiemDong(body.dong)
  const data: DuLieuDoiSoat = {
    soQuy: tx.all('So_quy'),
    hoaDon: tx.all('Hoa_don'),
    doiSoat: tx.all('Doi_soat_chuyen_khoan'),
  }
  const preview = kiemTraSaoKe(data, body.dong)
  const byHang = new Map(preview.dong.map((x) => [x.hang, x]))
  const phieu = new Map(data.soQuy.filter(laPhieuCK).map((p) => [p.maPhieu, p]))
  const daKhop = new Set(data.doiSoat.filter((x) => x.maPhieu).map((x) => x.maPhieu as string))
  const dungTrongLan = new Set<string>()
  const kq: DoiSoatGhiKetQua = { soKhop: 0, soKhopTay: 0, soKhongKhop: 0, soBoQua: 0 }
  const loi: Record<string, string> = {}
  const ghi: DoiSoatChuyenKhoanRecord[] = []
  for (const [i, d] of body.dong.entries()) {
    const g = byHang.get(d.hang)
    if (!g || g.ketQua === 'DA_DOI_SOAT' || d.quyetDinh === 'BO_QUA') {
      kq.soBoQua++
      continue
    }
    const path = `dong.${i}`
    let maPhieu: string | null = null
    let ketQua: DoiSoatChuyenKhoanRecord['ketQua']
    if (d.quyetDinh === 'KHOP') {
      if (g.ketQua !== 'KHOP' || !g.phieu) {
        loi[path] = `Hàng ${d.hang}: chưa khớp tự động — chọn phiếu để ghép tay`
        continue
      }
      maPhieu = g.phieu.maPhieu
      ketQua = 'KHOP'
    } else if (d.quyetDinh === 'KHOP_TAY') {
      const p = d.maPhieu ? phieu.get(d.maPhieu) : undefined
      if (!p) {
        loi[path] = `Hàng ${d.hang}: chọn phiếu thu chuyển khoản để ghép`
        continue
      }
      if (p.soTien !== d.soTien) {
        loi[path] =
          `Hàng ${d.hang}: số tiền ${d.soTien} ≠ phiếu ${p.maPhieu} (${p.soTien}) — ghi "không thuộc chứng từ" kèm ghi chú`
        continue
      }
      maPhieu = p.maPhieu
      ketQua = 'KHOP_TAY'
    } else {
      if ((d.ghiChu ?? '').trim().length < 2) {
        loi[path] = `Hàng ${d.hang}: ghi chú lý do (VD khách trả nợ, chuyển nhầm)`
        continue
      }
      ketQua = 'KHONG_KHOP'
    }
    if (maPhieu && (daKhop.has(maPhieu) || dungTrongLan.has(maPhieu))) {
      loi[path] = `Hàng ${d.hang}: phiếu ${maPhieu} đã được đối soát`
      continue
    }
    if (maPhieu) dungTrongLan.add(maPhieu)
    ghi.push({
      _id: newObjectId(new Date(ctx.now)),
      maCuaHang: ctx.maCuaHang,
      khoaGiaoDich: g.khoa,
      ngayGiaoDich: d.ngay,
      thoiDiemGiaoDich: d.thoiDiem,
      soTien: d.soTien,
      noiDung: d.noiDung.slice(0, 500),
      maThamChieuNganHang: d.maThamChieu?.slice(0, 100) || null,
      ketQua,
      maPhieu,
      maChungTu: maPhieu ? (phieu.get(maPhieu)?.maChungTuLienQuan ?? null) : null,
      tenFile: body.tenFile?.slice(0, 200) || null,
      nguon: body.nguon ?? 'SAO_KE',
      ghiChu: d.ghiChu?.trim() || null,
      nguoiTao: nguoiThucHien(ctx),
      thoiDiemTao: ctx.now,
    })
    if (ketQua === 'KHOP') kq.soKhop++
    else if (ketQua === 'KHOP_TAY') kq.soKhopTay++
    else kq.soKhongKhop++
  }
  if (Object.keys(loi).length)
    throw invalid(`${Object.keys(loi).length} dòng chưa ghi được — sửa rồi ghi lại (chưa ghi dòng nào)`, {
      truongLoi: loi,
    })
  if (!ghi.length)
    throw new BusinessError(
      409,
      'KHONG_CO_DONG_MOI',
      'Không có dòng mới để ghi (đã đối soát hoặc bỏ qua hết)',
    )
  for (const r of ghi) tx.put('Doi_soat_chuyen_khoan', r)
  audit(tx, ctx, {
    hanhDong: 'DOI_SOAT_CHUYEN_KHOAN',
    collection: 'Doi_soat_chuyen_khoan',
    ma: null,
    sau: { ...kq, tenFile: body.tenFile, nguon: body.nguon ?? 'SAO_KE' },
  })
  return kq
}

/**
 * Đối soát TỰ ĐỘNG (SePay — DMC-30): chỉ ghi các dòng KHỚP CHẮC CHẮN (mã RSM + đúng số tiền, phiếu chưa đối soát);
 * dòng gợi ý / lệch tiền / không rõ để người dùng xử lý ở màn Đối soát (nút "Lấy từ SePay"). Không có dòng khớp → 0, không lỗi.
 */
export function doiSoatTuDong(
  tx: Tx,
  ctx: ServiceContext,
  dong: readonly DongSaoKeBody[],
  nguon: 'SAO_KE' | 'SEPAY' = 'SEPAY',
): { soKhop: number; khoaXong: string[] } {
  if (!dong.length) return { soKhop: 0, khoaXong: [] }
  const data: DuLieuDoiSoat = {
    soQuy: tx.all('So_quy'),
    hoaDon: tx.all('Hoa_don'),
    doiSoat: tx.all('Doi_soat_chuyen_khoan'),
  }
  const kq = kiemTraSaoKe(data, dong).dong
  const khop = kq.filter((d) => d.ketQua === 'KHOP' && d.phieu)
  // Dòng đã xong (khớp lần này / đã đối soát trước) — bên gọi không cần thử lại
  const khoaXong = kq.filter((d) => d.ketQua === 'KHOP' || d.ketQua === 'DA_DOI_SOAT').map((d) => d.khoa)
  if (!khop.length) return { soKhop: 0, khoaXong }
  const r = ghiDoiSoat(tx, ctx, {
    tenFile: nguon === 'SEPAY' ? 'SePay (tự động)' : null,
    nguon,
    dong: khop.map((d) => ({
      hang: d.hang,
      ngay: d.ngay,
      thoiDiem: d.thoiDiem,
      soTien: d.soTien,
      noiDung: d.noiDung,
      maThamChieu: d.maThamChieu,
      quyetDinh: 'KHOP' as const,
      maPhieu: d.phieu?.maPhieu ?? null,
      ghiChu: null,
    })),
  })
  return { soKhop: r.soKhop, khoaXong }
}

export function tinhTrangDoiSoat(d: DuLieuDoiSoat, tu: LocalDate, den: LocalDate): DoiSoatTinhTrang {
  const byPhieu = new Map(d.doiSoat.filter((x) => x.maPhieu).map((x) => [x.maPhieu as string, x]))
  const phieu = d.soQuy
    .filter((p) => laPhieuCK(p) && p.ngayNghiepVu >= tu && p.ngayNghiepVu <= den)
    .sort((a, b) => a.thoiDiem.localeCompare(b.thoiDiem))
    .map((p) => {
      const x = byPhieu.get(p.maPhieu)
      return {
        ...view(p),
        ketQua: x && x.ketQua !== 'KHONG_KHOP' ? x.ketQua : null,
        ngayGiaoDichNganHang: x?.ngayGiaoDich ?? null,
        maThamChieuNganHang: x?.maThamChieuNganHang ?? null,
        nguonDoiSoat: x && x.ketQua !== 'KHONG_KHOP' ? (x.nguon ?? 'SAO_KE') : null,
      }
    })
  const chua = phieu.filter((p) => !p.ketQua)
  return {
    tuNgay: tu,
    denNgay: den,
    phieu,
    dongKhongKhop: d.doiSoat
      .filter((x) => x.ketQua === 'KHONG_KHOP' && x.ngayGiaoDich >= tu && x.ngayGiaoDich <= den)
      .map((x) => ({
        ngayGiaoDich: x.ngayGiaoDich,
        soTien: x.soTien,
        noiDung: x.noiDung,
        maThamChieuNganHang: x.maThamChieuNganHang,
        ghiChu: x.ghiChu,
      })),
    tongHop: {
      soPhieu: phieu.length,
      daKhop: phieu.length - chua.length,
      chuaKhop: chua.length,
      tienChuaKhop: chua.reduce((s, p) => s + p.soTien, 0),
    },
  }
}

export function nhacViecDoiSoat(d: DuLieuDoiSoat, today: LocalDate): DoiSoatNhacViec {
  const t = tinhTrangDoiSoat(d, addDays(today, -NGAY_NHAC), addDays(today, -1))
  return { chuaKhop: t.tongHop.chuaKhop, tienChuaKhop: t.tongHop.tienChuaKhop }
}
