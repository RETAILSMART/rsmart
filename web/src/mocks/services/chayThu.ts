/**
 * Theo dõi chạy thử tại cửa hàng (Phase 7, DMC-25) — chủ dự án chốt 18/11/2026: đo thời gian bán từ món đầu tiên tới thanh
 * toán xong (POS ghi `Hoa_don.thoiGianBanGiay`), mục tiêu theo plan.md (bán 5 món ≤ 30 giây, lệch tồn ≤ 2%, ≥ 70% mặt hàng
 * có giao dịch, ≥ 14 ngày bán thật) và quản lý sửa được (`Cau_hinh.chayThu`). Hủy hàng, khách hỏi mà hết hàng, phản hồi đề
 * xuất AI: chỉ theo dõi (chưa có mốc so).
 */
import {
  type BaoCaoChayThu,
  type CauHinh,
  type ChiTieuChayThu,
  type ChuanBiMoBan,
  MUC_TIEU_CHAY_THU_MAC_DINH,
  type MucTieuChayThu,
  type TuanChayThu,
} from '../../api/types.ts'
import {
  type LocalDate,
  addDays,
  businessDate,
  diffDays,
  startOfBusinessDay,
  vnWeekday,
} from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { type Tx, type TxCollections, chiGhi } from '../db.ts'
import type {
  AiPhanHoiRecord,
  CauHinhRecord,
  DanhMucRecord,
  HoaDonRecord,
  NhuCauBiMatRecord,
  PhieuKiemKhoRecord,
  PhieuXuatHuyRecord,
  SanPhamRecord,
  TonKhoRecord,
} from '../records.ts'
import { type ServiceContext, audit, invalid } from './core.ts'

/** Hóa đơn đo lâu hơn 30 phút = để treo giỏ trên POS (không phải thời gian bán) → không tính. */
export const GIAY_DO_TOI_DA = 30 * 60
/** Đọc tối đa 120 ngày gần nhất (chạy thử 2–4 tuần; tránh đọc cả collection hóa đơn lớn dần). */
export const SO_NGAY_DOC_TOI_DA = 120
const SO_TUAN = 8

export function mucTieuChayThu(cauHinh: Pick<CauHinh, 'chayThu'> | undefined): MucTieuChayThu {
  return { ...MUC_TIEU_CHAY_THU_MAC_DINH, ...(cauHinh?.chayThu ?? {}) }
}

/** Ngày đầu khoảng đọc: từ ngày khởi tạo (chế độ bán thật), không quá 120 ngày. */
export function tuNgayChayThu(cauHinh: Pick<CauHinh, 'ngayKhoiTao'>, today: LocalDate): LocalDate {
  const minTu = addDays(today, -(SO_NGAY_DOC_TOI_DA - 1))
  return cauHinh.ngayKhoiTao > minTu ? cauHinh.ngayKhoiTao : minTu
}

export interface DuLieuChayThu {
  hoaDon: HoaDonRecord[]
  kiemKho: PhieuKiemKhoRecord[]
  xuatHuy: PhieuXuatHuyRecord[]
  khachHoi: NhuCauBiMatRecord[]
  phanHoiAi: AiPhanHoiRecord[]
  sanPham: SanPhamRecord[]
  /** Cho tiến độ chuẩn bị (thiếu = coi như chưa có tồn / chưa biết nhóm). */
  tonKho?: TonKhoRecord[]
  danhMuc?: DanhMucRecord[]
}

/** Tiến độ chuẩn bị mở bán trên mặt hàng đang kinh doanh có quản lý tồn. */
export function chuanBiMoBan(
  sanPham: readonly SanPhamRecord[],
  tonKho: readonly TonKhoRecord[],
  danhMuc: readonly DanhMucRecord[],
): ChuanBiMoBan {
  const dm = new Map(danhMuc.map((d) => [d.maDanhMuc, d]))
  const goc = (ma: string) => {
    let d = dm.get(ma)
    for (let i = 0; d?.maDanhMucCha && i < 5; i++) d = dm.get(d.maDanhMucCha)
    return d
  }
  const ton = new Map(tonKho.map((t) => [t.maSKU, t.soLuongTon]))
  const dangBan = sanPham.filter((s) => s.dangKinhDoanh && s.loaiHang === 'HANG_HOA')
  const rows = dangBan.map((s) => {
    const g = goc(s.maDanhMuc)
    return {
      maSKU: s.maSKU,
      tenSanPham: s.tenSanPham,
      nhomHang: g?.tenDanhMuc ?? '',
      thuTu: g?.thuTu ?? 0,
      maDonVi: s.maDonVi,
      theoDoiHanSuDung: s.theoDoiHanSuDung,
      giaBan: s.giaBan,
      thieuTon: !(Number(ton.get(s.maSKU) ?? '0') > 0),
      thieuGia: !s.giaDaXacMinh,
      thieuMaVach: !s.maVachPhu.length && !s.maPLU,
    }
  })
  return {
    soMatHangDangBan: rows.length,
    coTon: rows.filter((r) => !r.thieuTon).length,
    daXacMinhGia: rows.filter((r) => !r.thieuGia).length,
    coMaVachThat: rows.filter((r) => !r.thieuMaVach).length,
    conThieu: rows
      .filter((r) => r.thieuTon || r.thieuGia || r.thieuMaVach)
      .sort(
        (a, b) =>
          a.thuTu - b.thuTu ||
          a.nhomHang.localeCompare(b.nhomHang, 'vi') ||
          a.tenSanPham.localeCompare(b.tenSanPham, 'vi'),
      )
      .map(({ thuTu: _t, ...r }) => (void _t, r)),
  }
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2
}
const pct1 = (x: number) => `${(Math.round(x * 10) / 10).toFixed(1).replace('.', ',')}%`
const giay = (x: number) => `${Math.round(x)} giây`

/** Thứ Hai đầu tuần (giờ VN) của một ngày. */
export function dauTuan(d: LocalDate): LocalDate {
  return addDays(d, -(vnWeekday(startOfBusinessDay(d)) - 1))
}

/** Giây / món của một hóa đơn đo được (món = dòng hàng bán, không tính hàng tặng); null = không đo. */
function giayMoiMon(h: HoaDonRecord): number | null {
  const g = h.thoiGianBanGiay
  if (typeof g !== 'number' || g > GIAY_DO_TOI_DA) return null
  const mon = h.chiTiet.filter((c) => !c.laHangTang).length
  return mon ? g / mon : null
}

/** Lệch tồn theo giá trị (%): Σ|giá trị chênh lệch| / Σ giá trị tồn hệ thống của các phiếu đã cân bằng. */
function lechTon(phieu: PhieuKiemKhoRecord[]): number | null {
  let lech = 0
  let goc = 0
  for (const p of phieu)
    for (const c of p.chiTiet) {
      if (c.tonThucTe === null) continue
      lech += Math.abs(c.giaTriChenhLech ?? 0)
      goc += Number(c.tonHeThong) * c.giaVonDonVi
    }
  if (!goc) return lech ? 100 : null
  return (lech / goc) * 100
}

export function baoCaoChayThu(
  d: DuLieuChayThu,
  today: LocalDate,
  mucTieu: MucTieuChayThu,
  xemGiaVon: boolean,
): BaoCaoChayThu {
  const hoaDon = d.hoaDon.filter((h) => h.trangThai === 'HOAN_THANH' && h.ngayNghiepVu <= today)
  const kiemKho = d.kiemKho.filter((p) => p.trangThai === 'DA_CAN_BANG')
  const xuatHuy = d.xuatHuy.filter((p) => p.trangThai === 'HOAN_THANH')
  const phanHoi = d.phanHoiAi.map((p) => ({ ...p, ngay: businessDate(p.thoiDiem) }))
  const batDau = hoaDon.reduce<LocalDate | null>(
    (m, h) => (m === null || h.ngayNghiepVu < m ? h.ngayNghiepVu : m),
    null,
  )
  const soNgayBanThat = batDau ? diffDays(today, batDau) + 1 : 0
  const soNgayCoBan = new Set(hoaDon.map((h) => h.ngayNghiepVu)).size

  // ---- chỉ tiêu toàn kỳ
  const giayMon = hoaDon.map(giayMoiMon).filter((x): x is number => x !== null)
  const giayMonTv = median(giayMon)
  const g5 = giayMonTv === null ? null : giayMonTv * 5
  const lech = lechTon(kiemKho)
  const dangBan = d.sanPham.filter((s) => s.dangKinhDoanh && s.loaiHang === 'HANG_HOA')
  const daBan = new Set(hoaDon.flatMap((h) => h.chiTiet.filter((c) => !c.laHangTang).map((c) => c.maSKU)))
  const coGiaoDich = dangBan.filter((s) => daBan.has(s.maSKU)).length
  const tyLeGd = dangBan.length ? (coGiaoDich / dangBan.length) * 100 : null
  const giaTriHuy = xuatHuy.reduce((s, p) => s + p.tongGiaTri, 0)
  const dem = (h: AiPhanHoiRecord['hanhDong']) => phanHoi.filter((p) => p.hanhDong === h).length
  const [duyet, sua, tuChoi] = [dem('DUYET'), dem('SUA'), dem('TU_CHOI')]

  const chiTieu: ChiTieuChayThu[] = [
    {
      ma: 'THOI_GIAN_BAN',
      ten: 'Thời gian bán 5 món',
      giaTri: g5 === null ? null : giay(g5),
      mucTieu: `≤ ${mucTieu.giayBan5Mon} giây`,
      ketQua: g5 === null ? 'CHUA_CO_DU_LIEU' : g5 <= mucTieu.giayBan5Mon ? 'DAT' : 'CHUA_DAT',
      ghiChu: giayMon.length
        ? `Ước tính = trung vị giây/món × 5, từ ${giayMon.length} hóa đơn đo được (từ món đầu tiên tới thanh toán xong; bỏ hóa đơn treo > 30 phút).`
        : 'Chưa có hóa đơn đo được — POS đo tự động từ món đầu tiên tới lúc thanh toán.',
    },
    {
      ma: 'LECH_TON',
      ten: 'Lệch tồn khi kiểm kê',
      giaTri: lech === null ? null : pct1(lech),
      mucTieu: `≤ ${mucTieu.lechTonToiDaPhanTram}%`,
      ketQua: lech === null ? 'CHUA_CO_DU_LIEU' : lech <= mucTieu.lechTonToiDaPhanTram ? 'DAT' : 'CHUA_DAT',
      ghiChu: kiemKho.length
        ? `Theo giá trị: tổng |chênh lệch| / giá trị tồn trên hệ thống của ${kiemKho.length} phiếu kiểm kho đã cân bằng.`
        : 'Chưa có phiếu kiểm kho đã cân bằng — kiểm kê định kỳ ở Hàng hóa › Kiểm kho.',
    },
    {
      ma: 'MAT_HANG_CO_GIAO_DICH',
      ten: 'Mặt hàng đang bán có giao dịch',
      giaTri: tyLeGd === null || !hoaDon.length ? null : `${pct1(tyLeGd)} (${coGiaoDich}/${dangBan.length})`,
      mucTieu: `≥ ${mucTieu.tyLeMatHangCoGiaoDichPhanTram}%`,
      ketQua:
        tyLeGd === null || !hoaDon.length
          ? 'CHUA_CO_DU_LIEU'
          : tyLeGd >= mucTieu.tyLeMatHangCoGiaoDichPhanTram
            ? 'DAT'
            : 'CHUA_DAT',
      ghiChu:
        'Mặt hàng đang kinh doanh có ít nhất một lần bán từ ngày bán đầu tiên (điều kiện dữ liệu cho AI, CLAUDE.md §16.3).',
    },
    {
      ma: 'SO_NGAY_BAN_THAT',
      ten: 'Số ngày bán thật',
      giaTri: batDau ? `${soNgayBanThat} ngày` : null,
      mucTieu: `≥ ${mucTieu.soNgayBanThatToiThieu} ngày`,
      ketQua: !batDau
        ? 'CHUA_CO_DU_LIEU'
        : soNgayBanThat >= mucTieu.soNgayBanThatToiThieu
          ? 'DAT'
          : 'CHUA_DAT',
      ghiChu: batDau
        ? `Từ ngày bán đầu tiên; ${soNgayCoBan} ngày có hóa đơn. AI cần ≥ 28 ngày / mặt hàng để dự báo, ≥ 90 ngày để huấn luyện lại.`
        : 'Chưa có hóa đơn bán thật.',
    },
    {
      ma: 'HANG_HUY',
      ten: 'Hủy hàng',
      giaTri: xuatHuy.length
        ? `${xuatHuy.length} phiếu${xemGiaVon ? ` · ${formatVnd(giaTriHuy)}` : ''}`
        : batDau
          ? '0 phiếu'
          : null,
      mucTieu: null,
      ketQua: batDau || xuatHuy.length ? 'THEO_DOI' : 'CHUA_CO_DU_LIEU',
      ghiChu:
        'Phiếu xuất hủy hoàn thành (hết hạn, hỏng, mất…) — chỉ số để đánh giá đề xuất nhập hàng / giảm giá của AI.',
    },
    {
      ma: 'KHACH_HOI_HET_HANG',
      ten: 'Khách hỏi mà hết hàng',
      giaTri: batDau || d.khachHoi.length ? `${d.khachHoi.length} lần` : null,
      mucTieu: null,
      ketQua: batDau || d.khachHoi.length ? 'THEO_DOI' : 'CHUA_CO_DU_LIEU',
      ghiChu: 'Thu ngân ghi bằng F7 trên POS.',
    },
    {
      ma: 'DUYET_DE_XUAT_AI',
      ten: 'Phản hồi đề xuất AI',
      giaTri: phanHoi.length
        ? `${duyet} duyệt · ${sua} sửa · ${tuChoi} từ chối (chấp nhận ${pct1(((duyet + sua) / phanHoi.length) * 100)})`
        : null,
      mucTieu: null,
      ketQua: phanHoi.length ? 'THEO_DOI' : 'CHUA_CO_DU_LIEU',
      ghiChu:
        'Đề xuất AI chạy ngầm tới khi quản lý bật "hiện" ở AI › Vận hành AI; lý do sửa / từ chối xem ở từng đề xuất.',
    },
  ]

  // ---- theo tuần (thứ Hai → Chủ nhật, giờ VN), tối đa 8 tuần gần nhất, mới nhất trước
  const theoTuan: TuanChayThu[] = []
  if (batDau) {
    const dau = dauTuan(batDau)
    for (let tu = dauTuan(today); tu >= dau && theoTuan.length < SO_TUAN; tu = addDays(tu, -7)) {
      const den = addDays(tu, 6)
      const trong = (n: LocalDate) => n >= tu && n <= den
      const hd = hoaDon.filter((h) => trong(h.ngayNghiepVu))
      const coDo = hd.filter(
        (h) => typeof h.thoiGianBanGiay === 'number' && h.thoiGianBanGiay <= GIAY_DO_TOI_DA,
      )
      const mon = hd.map(giayMoiMon).filter((x): x is number => x !== null)
      const kk = kiemKho.filter((p) => trong(p.ngayNghiepVu))
      const xh = xuatHuy.filter((p) => trong(p.ngayNghiepVu))
      const ph = phanHoi.filter((p) => trong(p.ngay))
      const lechTuan = lechTon(kk)
      const tv = median(coDo.map((h) => h.thoiGianBanGiay as number))
      const tvMon = median(mon)
      theoTuan.push({
        tu,
        den,
        soHoaDon: hd.length,
        soHoaDonCoDo: coDo.length,
        giayMoiHoaDonTrungVi: tv === null ? null : Math.round(tv),
        giay5MonUocTinh: tvMon === null ? null : Math.round(tvMon * 5),
        soPhieuKiemKho: kk.length,
        lechTonPhanTram: lechTuan === null ? null : Math.round(lechTuan * 10) / 10,
        soPhieuHuy: xh.length,
        ...(xemGiaVon ? { giaTriHuy: xh.reduce((s, p) => s + p.tongGiaTri, 0) } : {}),
        khachHoiHetHang: d.khachHoi.filter((k) => trong(k.ngayNghiepVu)).length,
        deXuatDuyet: ph.filter((p) => p.hanhDong === 'DUYET').length,
        deXuatSua: ph.filter((p) => p.hanhDong === 'SUA').length,
        deXuatTuChoi: ph.filter((p) => p.hanhDong === 'TU_CHOI').length,
      })
    }
  }

  // Lý do sửa / từ chối đề xuất AI (gộp theo nội dung đã chuẩn hóa khoảng trắng), nhiều nhất trước, tối đa 10
  const lyDo = new Map<string, number>()
  for (const p of phanHoi) {
    if (p.hanhDong === 'DUYET' || !p.lyDo?.trim()) continue
    const k = p.lyDo.trim().replace(/\s+/g, ' ')
    lyDo.set(k, (lyDo.get(k) ?? 0) + 1)
  }
  const lyDoTuChoiAi = [...lyDo]
    .map(([l, soLan]) => ({ lyDo: l, soLan }))
    .sort((a, b) => b.soLan - a.soLan || a.lyDo.localeCompare(b.lyDo, 'vi'))
    .slice(0, 10)

  return {
    batDau,
    homNay: today,
    soNgayBanThat,
    soNgayCoBan,
    mucTieu,
    chiTieu,
    theoTuan,
    lyDoTuChoiAi,
    chuanBi: chuanBiMoBan(d.sanPham, d.tonKho ?? [], d.danhMuc ?? []),
    // Đếm theo ngày có hóa đơn (ngày đóng cửa không phải dữ liệu bán)
    ngayToiHuanLuyenAi: Math.max(0, 90 - soNgayCoBan),
  }
}

const GIOI_HAN: Record<keyof MucTieuChayThu, [number, number, string]> = {
  giayBan5Mon: [5, 600, 'Thời gian bán 5 món'],
  lechTonToiDaPhanTram: [0, 100, 'Lệch tồn tối đa'],
  tyLeMatHangCoGiaoDichPhanTram: [0, 100, 'Tỷ lệ mặt hàng có giao dịch'],
  soNgayBanThatToiThieu: [1, 365, 'Số ngày bán thật'],
}

/** Phạm vi giao dịch sửa mục tiêu: chỉ cấu hình + ghi nhật ký (không đọc cả Audit_log). */
export const PHAM_VI_MUC_TIEU_CHAY_THU: TxCollections = ['Cau_hinh', chiGhi('Audit_log')]

/** Sửa mục tiêu chạy thử (quyền CAU_HINH_SUA, nhật ký DOI_MUC_TIEU_CHAY_THU). */
export function doiMucTieuChayThu(tx: Tx, ctx: ServiceContext, muc: MucTieuChayThu): CauHinhRecord {
  for (const [k, [min, max, ten]] of Object.entries(GIOI_HAN) as Array<
    [keyof MucTieuChayThu, [number, number, string]]
  >) {
    const v = muc[k]
    if (!Number.isInteger(v) || v < min || v > max)
      throw invalid(`${ten} phải là số nguyên từ ${min} đến ${max}`)
  }
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  const sau: MucTieuChayThu = {
    giayBan5Mon: muc.giayBan5Mon,
    lechTonToiDaPhanTram: muc.lechTonToiDaPhanTram,
    tyLeMatHangCoGiaoDichPhanTram: muc.tyLeMatHangCoGiaoDichPhanTram,
    soNgayBanThatToiThieu: muc.soNgayBanThatToiThieu,
  }
  const doc: CauHinhRecord = { ...cur, chayThu: sau, ngayCapNhat: ctx.now }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'DOI_MUC_TIEU_CHAY_THU',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { ...mucTieuChayThu(cur) },
    sau: { ...sau },
  })
  return doc
}
