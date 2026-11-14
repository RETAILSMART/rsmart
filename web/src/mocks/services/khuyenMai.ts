/**
 * Khuyến mại (plan.md 2.16, CLAUDE.md §8.6): tạo/sửa, đổi trạng thái, xem trước phạm vi & rào chắn biên B-11.
 * - Lưu nháp được cả khi còn vi phạm sàn biên (để chỉnh tiếp); KÍCH HOẠT thì bắt buộc 0 vi phạm, kiểm lại với
 *   giá bán & giá vốn TẠI THỜI ĐIỂM kích hoạt.
 * - Sửa quy tắc chỉ khi KM chưa có lượt dùng và đang Nháp/Tạm dừng (hóa đơn cũ phải giữ đúng quy tắc đã áp).
 */
import { endOfBusinessDay, startOfBusinessDay, businessDate } from '../../domain/date.ts'
import {
  type MarginProduct,
  type MarginRow,
  type KhuyenMaiInput,
  promotionMarginRows,
  validateKhuyenMai,
} from '../../domain/promotionRules.ts'
import { describePromotion } from '../../domain/promotionText.ts'
import { type Tx, newObjectId } from '../db.ts'
import type {
  CollectionName,
  DanhMucRecord,
  DonViTinhRecord,
  KhuyenMaiRecord,
  NhomKhachHangRecord,
  SanPhamRecord,
  TonKhoRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { promotionPeriod } from '../../domain/promotion.ts'

export const KHUYEN_MAI_COLLECTIONS: readonly CollectionName[] = [
  'Khuyen_mai',
  'San_pham',
  'Ton_kho',
  'Danh_muc',
  'Don_vi_tinh',
  'Nhom_khach_hang',
  'Cau_hinh',
  'Bo_dem',
  'Audit_log',
]

export interface KhuyenMaiData {
  sanPham: readonly SanPhamRecord[]
  tonKho: readonly TonKhoRecord[]
  danhMuc: readonly DanhMucRecord[]
  donVi: readonly DonViTinhRecord[]
  nhomKhach: readonly NhomKhachHangRecord[]
  bienToiThieuPhanTram: number
  tranGiamToiDaPhanTram: number
}

export function dataFromTx(tx: Tx, ctx: ServiceContext): KhuyenMaiData {
  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cfg) throw new Error('Thiếu Cau_hinh')
  return {
    sanPham: tx.all('San_pham'),
    tonKho: tx.all('Ton_kho').filter((t) => t.maCuaHang === ctx.maCuaHang),
    danhMuc: tx.all('Danh_muc'),
    donVi: tx.all('Don_vi_tinh'),
    nhomKhach: tx.all('Nhom_khach_hang'),
    bienToiThieuPhanTram: cfg.quyTacGiamGia.bienLaiGopToiThieuPhanTram,
    tranGiamToiDaPhanTram: cfg.quyTacGiamGia.tranGiamToiDaPhanTram,
  }
}

export function names(data: KhuyenMaiData) {
  const dm = new Map(data.danhMuc.map((d) => [d.maDanhMuc, d.tenDanhMuc]))
  const sp = new Map(data.sanPham.map((s) => [s.maSKU, s.tenSanPham]))
  const nk = new Map(data.nhomKhach.map((n) => [n.maNhom, n.tenNhom]))
  return {
    danhMuc: (m: string) => dm.get(m) ?? m,
    sanPham: (m: string) => sp.get(m) ?? m,
    nhomKhach: (m: string) => nk.get(m) ?? m,
  }
}

export const danhMucChaOf = (danhMuc: readonly DanhMucRecord[]) => {
  const parent = new Map(danhMuc.map((d) => [d.maDanhMuc, d.maDanhMucCha]))
  return (m: string) => parent.get(m) ?? null
}

/** Giá vốn dùng kiểm sàn = max(giá vốn tham khảo, giá vốn BQ) — giống khi đặt giá bán. */
function marginInputs(data: KhuyenMaiData) {
  const ton = new Map(data.tonKho.map((t) => [t.maSKU, t]))
  const unitName = new Map(data.donVi.map((d) => [d.maDonVi, d.tenDonVi]))
  const products: MarginProduct[] = data.sanPham.map((s) => ({
    maSKU: s.maSKU,
    tenSanPham: s.tenSanPham,
    maDanhMuc: s.maDanhMuc,
    dangKinhDoanh: s.dangKinhDoanh,
    giaVon: Math.max(s.giaVonThamKhao, ton.get(s.maSKU)?.giaVonBinhQuan ?? 0),
    donVi: [
      {
        maDonVi: s.maDonVi,
        tenDonVi: unitName.get(s.maDonVi) ?? s.maDonVi,
        heSoQuyDoi: '1',
        giaBan: s.giaBan,
      },
      ...s.donViQuyDoi.map((d) => ({
        maDonVi: d.maDonVi,
        tenDonVi: unitName.get(d.maDonVi) ?? d.maDonVi,
        heSoQuyDoi: d.heSoQuyDoi,
        giaBan: d.giaBan,
      })),
    ],
  }))
  const cost = new Map(products.map((p) => [p.maSKU, ton.get(p.maSKU)?.giaVonBinhQuan ?? p.giaVon]))
  return { products, giaVonHangTang: (m: string) => cost.get(m) }
}

export interface PreviewResult {
  soSKU: number
  soDongDonVi: number
  soViPham: number
  /** Nhóm hàng có SKU vi phạm (để loại trừ nhanh). */
  nhomViPham: Array<{ maDanhMuc: string; tenDanhMuc: string; maDanhMucCha: string | null; soSKU: number }>
  /** Tối đa 50 dòng xấu nhất. */
  mau: MarginRow[]
}

export function previewKhuyenMai(data: KhuyenMaiData, input: KhuyenMaiInput): PreviewResult {
  const { products, giaVonHangTang } = marginInputs(data)
  const rows = promotionMarginRows(input, products, {
    bienToiThieuPhanTram: data.bienToiThieuPhanTram,
    danhMucCha: danhMucChaOf(data.danhMuc),
    giaVonHangTang,
  })
  const bad = rows.filter((r) => !r.datSan)
  const byCat = new Map<string, Set<string>>()
  for (const r of bad) byCat.set(r.maDanhMuc, (byCat.get(r.maDanhMuc) ?? new Set()).add(r.maSKU))
  const dm = new Map(data.danhMuc.map((d) => [d.maDanhMuc, d]))
  return {
    soSKU: new Set(rows.map((r) => r.maSKU)).size,
    soDongDonVi: rows.length,
    soViPham: new Set(bad.map((r) => r.maSKU)).size,
    nhomViPham: [...byCat]
      .map(([ma, skus]) => ({
        maDanhMuc: ma,
        tenDanhMuc: dm.get(ma)?.tenDanhMuc ?? ma,
        maDanhMucCha: dm.get(ma)?.maDanhMucCha ?? null,
        soSKU: skus.size,
      }))
      .sort((a, b) => b.soSKU - a.soSKU || a.maDanhMuc.localeCompare(b.maDanhMuc)),
    mau: rows.slice(0, 50),
  }
}

function ruleContext(data: KhuyenMaiData, ctx: ServiceContext, denNgayCu: string | null) {
  const units = new Map(data.donVi.map((d) => [d.maDonVi, d]))
  return {
    today: ctx.today,
    tranGiamToiDaPhanTram: data.tranGiamToiDaPhanTram,
    danhMuc: new Set(data.danhMuc.map((d) => d.maDanhMuc)),
    sanPham: new Map(
      data.sanPham.map((s) => [
        s.maSKU,
        {
          dangKinhDoanh: s.dangKinhDoanh,
          choPhepSoLe: units.get(s.maDonVi)?.choPhepSoLe ?? false,
          soChuSoThapPhan: units.get(s.maDonVi)?.soChuSoThapPhan ?? 0,
        },
      ]),
    ),
    nhomKhachHang: new Set(data.nhomKhach.map((n) => n.maNhom)),
    denNgayCu,
  }
}

/** Bỏ field không thuộc hình thức/phạm vi (giữ document gọn & đúng schema). */
export function normalizeInput(input: KhuyenMaiInput): KhuyenMaiInput {
  const s = input.apDungCho
  const u = input.uuDai
  const gift = input.hinhThuc === 'MUA_HANG_TANG_HANG'
  const hd = input.hinhThuc === 'GIAM_GIA_HOA_DON'
  return {
    ...input,
    tenKhuyenMai: input.tenKhuyenMai.trim().replace(/\s+/g, ' '),
    moTa: input.moTa?.trim() || null,
    apDungCho: {
      loai: s.loai,
      maDanhMuc: s.loai === 'DANH_MUC' ? [...new Set(s.maDanhMuc)] : [],
      baoGomDanhMucCon: s.loai === 'DANH_MUC' ? s.baoGomDanhMucCon : false,
      maDanhMucLoaiTru: [...new Set(s.maDanhMucLoaiTru)],
      maSKU: s.loai === 'SAN_PHAM' ? [...new Set(s.maSKU)] : [],
    },
    uuDai: {
      phanTramGiam: gift ? null : u.phanTramGiam,
      soTienGiam: gift ? null : u.soTienGiam,
      giamToiDaMoiDong: !gift && !hd && u.phanTramGiam !== null ? u.giamToiDaMoiDong : null,
      giamToiDaHoaDon: hd && u.phanTramGiam !== null ? u.giamToiDaHoaDon : null,
      hangTang: gift ? u.hangTang : null,
    },
    dieuKien: {
      soLuongToiThieuMoiDong: hd ? null : input.dieuKien.soLuongToiThieuMoiDong,
      giaTriDonToiThieu: input.dieuKien.giaTriDonToiThieu || null,
    },
  }
}

function assertMargin(data: KhuyenMaiData, input: KhuyenMaiInput): void {
  const p = previewKhuyenMai(data, input)
  if (!p.soSKU)
    throw invalid('Phạm vi không có hàng hóa nào đang kinh doanh', {
      truongLoi: { apDungCho: 'Phạm vi trống' },
    })
  if (p.soViPham) {
    throw new BusinessError(
      400,
      'VI_PHAM_SAN_BIEN',
      `${p.soViPham} hàng hóa sẽ có biên lãi gộp dưới ${data.bienToiThieuPhanTram}% — giảm mức ưu đãi hoặc loại trừ các nhóm: ${p.nhomViPham
        .slice(0, 5)
        .map((n) => n.tenDanhMuc)
        .join(', ')}`,
      { soViPham: p.soViPham, nhomViPham: p.nhomViPham, mau: p.mau.filter((r) => !r.datSan).slice(0, 20) },
    )
  }
}

export interface KhuyenMaiSaveInput extends KhuyenMaiInput {
  /** true = lưu & kích hoạt (kiểm sàn biên); false = lưu nháp. */
  kichHoat: boolean
}

export function saveKhuyenMai(
  tx: Tx,
  ctx: ServiceContext,
  ma: string | null,
  raw: KhuyenMaiSaveInput,
): KhuyenMaiRecord {
  const data = dataFromTx(tx, ctx)
  const cur = ma ? tx.all('Khuyen_mai').find((k) => k.maKhuyenMai === ma) : undefined
  if (ma && !cur) throw new BusinessError(404, 'KHONG_TIM_THAY_KM', `Không tìm thấy khuyến mại ${ma}`)
  if (cur && (!['NHAP', 'TAM_DUNG'].includes(cur.trangThai) || cur.soLuotDaDung > 0)) {
    throw new BusinessError(
      409,
      'KM_KHONG_SUA_DUOC',
      cur.soLuotDaDung > 0
        ? `${cur.maKhuyenMai} đã áp dụng cho ${cur.soLuotDaDung} hóa đơn — không sửa quy tắc (kết thúc và tạo KM mới)`
        : `${cur.maKhuyenMai} đang ${cur.trangThai === 'KICH_HOAT' ? 'chạy — tạm dừng trước khi sửa' : 'đã kết thúc'}`,
    )
  }
  const input = normalizeInput(raw)
  const errors = validateKhuyenMai(input, ruleContext(data, ctx, cur ? businessDate(cur.hieuLucDen) : null))
  if (Object.keys(errors).length) throw invalid('Khuyến mại chưa hợp lệ', { truongLoi: errors })
  if (raw.kichHoat) assertMargin(data, input)
  const code =
    cur?.maKhuyenMai ??
    nextCounter(tx, `KM_${ctx.maCuaHang}`).ma.replace(`KM_${ctx.maCuaHang}`, `KM_${ctx.maCuaHang}_`)
  const rule = {
    hinhThuc: input.hinhThuc,
    apDungCho: input.apDungCho,
    dieuKien: input.dieuKien,
    uuDai: input.uuDai,
    lichApDung: input.lichApDung,
    nhomKhachHangApDung: input.nhomKhachHangApDung,
    choPhepCongDon: input.choPhepCongDon,
  }
  const doc: KhuyenMaiRecord = {
    _id: cur?._id ?? newObjectId(new Date(ctx.now)),
    maKhuyenMai: code,
    tenKhuyenMai: input.tenKhuyenMai,
    moTa: input.moTa ?? describePromotion(rule, names(data)),
    ...rule,
    uuDai: { ...input.uuDai, giaTheoSoLuong: null, soDiemTang: null },
    hieuLucTu: startOfBusinessDay(input.tuNgay),
    hieuLucDen: endOfBusinessDay(input.denNgay),
    uuTien: input.uuTien,
    gioiHanLuotMoiKhach: input.gioiHanLuotMoiKhach,
    tongLuotToiDa: input.tongLuotToiDa,
    soLuotDaDung: cur?.soLuotDaDung ?? 0,
    maLoHangApDung: cur?.maLoHangApDung ?? [],
    nguonDeXuat: cur?.nguonDeXuat ?? 'THU_CONG',
    maDeXuatAI: cur?.maDeXuatAI ?? null,
    trangThai: raw.kichHoat ? 'KICH_HOAT' : (cur?.trangThai ?? 'NHAP'),
    loaiDuLieu: cur?.loaiDuLieu ?? 'THAT',
    nguoiTao: cur?.nguoiTao ?? ctx.maNguoiDung,
    ngayTao: cur?.ngayTao ?? ctx.now,
    ngayCapNhat: ctx.now,
  }
  tx.put('Khuyen_mai', doc)
  audit(tx, ctx, {
    hanhDong: cur ? 'SUA_KHUYEN_MAI' : 'TAO_KHUYEN_MAI',
    collection: 'Khuyen_mai',
    ma: code,
    truoc: cur ? { trangThai: cur.trangThai } : null,
    sau: { trangThai: doc.trangThai, hinhThuc: doc.hinhThuc, moTa: doc.moTa },
  })
  return doc
}

/** Đổi trạng thái: Nháp/Tạm dừng → Kích hoạt (kiểm lại sàn biên) · Kích hoạt → Tạm dừng · → Kết thúc. */
export function changeKhuyenMaiStatus(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  hanhDong: 'KICH_HOAT' | 'TAM_DUNG' | 'KET_THUC',
): KhuyenMaiRecord {
  const cur = tx.all('Khuyen_mai').find((k) => k.maKhuyenMai === ma)
  if (!cur) throw new BusinessError(404, 'KHONG_TIM_THAY_KM', `Không tìm thấy khuyến mại ${ma}`)
  const allowed: Record<typeof hanhDong, readonly string[]> = {
    KICH_HOAT: ['NHAP', 'TAM_DUNG'],
    TAM_DUNG: ['KICH_HOAT'],
    KET_THUC: ['NHAP', 'KICH_HOAT', 'TAM_DUNG'],
  }
  if (!allowed[hanhDong].includes(cur.trangThai))
    throw new BusinessError(
      409,
      'SAI_TRANG_THAI',
      `Không thể chuyển ${cur.maKhuyenMai} từ ${cur.trangThai} sang ${hanhDong}`,
    )
  if (hanhDong === 'KICH_HOAT') {
    if (promotionPeriod(cur, ctx.now) === 'DA_HET_HAN')
      throw new BusinessError(
        409,
        'KM_HET_HAN',
        `${cur.maKhuyenMai} đã quá ngày kết thúc — sửa ngày hoặc tạo KM mới`,
      )
    if (cur.maLoHangApDung.length)
      throw new BusinessError(
        409,
        'KM_THEO_LO_CHUA_HO_TRO',
        'Khuyến mại theo lô (AI-03) kích hoạt ở Sprint UI-4',
      )
    const data = dataFromTx(tx, ctx)
    assertMargin(data, {
      ...cur,
      tuNgay: businessDate(cur.hieuLucTu),
      denNgay: businessDate(cur.hieuLucDen),
    })
  }
  const doc: KhuyenMaiRecord = { ...cur, trangThai: hanhDong, ngayCapNhat: ctx.now }
  tx.put('Khuyen_mai', doc)
  audit(tx, ctx, {
    hanhDong: `KM_${hanhDong}`,
    collection: 'Khuyen_mai',
    ma,
    truoc: { trangThai: cur.trangThai },
    sau: { trangThai: hanhDong },
  })
  return doc
}
