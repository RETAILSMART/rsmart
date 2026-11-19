/**
 * Dịch vụ bán hàng (DATA_MODEL §6, CLAUDE.md §8.1, §8.3, §8.7): ca làm việc, hóa đơn, hủy hóa đơn, trả hàng, sổ quỹ.
 * Mỗi thao tác = một giao dịch: chứng từ + sổ kho (postMovements) + sổ quỹ + ca — lỗi ở đâu cũng không ghi gì.
 */
import type { Quyen } from '../../api/types.ts'
import {
  addDecimal,
  compareDecimal,
  isDecimalString,
  isPositiveDecimal,
  maxDecimal,
  minDecimal,
  mulDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from '../../domain/decimal.ts'
import {
  allocateFefo,
  compareFefo,
  isLotExpired,
  isLotSellable,
  sellableQuantity,
} from '../../domain/fefo.ts'
import { InvoiceError, computeInvoice, discountBps, refundAmount } from '../../domain/invoice.ts'
import { isVnd, lineAmount } from '../../domain/money.ts'
import { type PromotionResult, evaluatePromotions } from '../../domain/promotion.ts'
import { parseDecimal } from '../../domain/decimal.ts'
import { businessDate } from '../../domain/date.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, type TxCollections, type TxScope, chiGhi, newObjectId } from '../db.ts'
import type {
  CaLamViecRecord,
  CollectionName,
  DongLo,
  HoaDonRecord,
  LoHangRecord,
  PhieuKiemKhoRecord,
  PhuongThucThanhToan,
  TraHangRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter, serialize } from './core.ts'
import { INVENTORY_COLLECTIONS, type StockMovement, postMovements } from './inventory.ts'
import { type DoiTacSoQuy, addCashbook } from './soQuy.ts'
import { createKiemKho } from './kiemKho.ts'
import { dangGiu, doiGiuCho, donDangGiu, soLuongTheoMatHang } from './giuCho.ts'
import { chiaTheoTyLe } from '../../domain/combo.ts'

/**
 * Collection nhỏ (theo danh mục hàng / cấu hình) — nạp đầy đủ. Hóa đơn, phiếu trả, sổ quỹ, ca, khách hàng lớn dần theo
 * thời gian → mỗi thao tác chỉ nạp document liên quan (phamVi* dưới đây; Phase 5 · B4): thời gian thanh toán không tăng
 * theo số hóa đơn đã có.
 */
const BAN_HANG_DANH_MUC: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'San_pham',
  'Don_vi_tinh',
  'Vai_tro',
  'Nguoi_dung',
  'Audit_log',
  'Khuyen_mai',
  'Danh_muc',
]

/** Ca đang mở (mọi thu ngân) — đủ cho mở ca, bán, trả, hủy hóa đơn (chỉ hủy được khi ca còn mở). */
const CA_DANG_MO: TxScope = { name: 'Ca_lam_viec', where: { trangThai: 'DANG_MO' } }
const khachScope = (maKhachHang: string | null | undefined): TxScope => ({
  name: 'Khach_hang',
  where: maKhachHang ? { maKhachHang } : [],
})

export const phamViMoCa = (): TxCollections => [...BAN_HANG_DANH_MUC, CA_DANG_MO]

export const phamViKetCa = (maCa: string): TxCollections => [
  ...BAN_HANG_DANH_MUC,
  { name: 'Ca_lam_viec', where: { maCa } },
  chiGhi('So_quy'),
]

/**
 * Bán: hóa đơn cùng idempotencyKey (gửi lại) + hóa đơn của khách (giới hạn lượt KM / khách). Hóa đơn bán offline thêm
 * lịch sử giá của các mặt hàng (kiểm giá lúc bán) và phiếu kiểm kho / phiếu nhập (tự kiểm kê khi thiếu tồn).
 */
export const phamViBan = (
  input: Pick<HoaDonInput, 'idempotencyKey' | 'maKhachHang' | 'banOffline' | 'maDatHang'> & {
    chiTiet: ReadonlyArray<{ maSKU: string }>
  },
): TxCollections => [
  ...(input.banOffline
    ? ([
        { name: 'Lich_su_gia', where: { maSKU: [...new Set(input.chiTiet.map((d) => d.maSKU))] } },
        chiGhi('Phieu_kiem_kho'),
        chiGhi('Phieu_nhap'),
      ] satisfies TxCollections)
    : []),
  ...BAN_HANG_DANH_MUC,
  {
    name: 'Hoa_don',
    where: [
      { idempotencyKey: input.idempotencyKey },
      ...(input.maKhachHang ? [{ maKhachHang: input.maKhachHang }] : []),
    ],
  },
  khachScope(input.maKhachHang),
  chiGhi('So_quy'),
  CA_DANG_MO,
  // DMC-26: đơn đặt đang giữ hàng (ít) — không bán vào hàng đang giữ; lấy hàng của đơn đặt
  {
    name: 'Dat_hang',
    where: [{ trangThai: 'DA_XAC_NHAN' }, ...(input.maDatHang ? [{ maDatHang: input.maDatHang }] : [])],
  },
]

/** Hủy hóa đơn: chính nó, phiếu trả của nó, phiếu thu của nó; `maKhachHang` đọc trước từ hóa đơn (không đổi được). */
export const phamViHuyHoaDon = (
  maHoaDon: string,
  maKhachHang: string | null,
  maDatHang: string | null = null,
): TxCollections => [
  ...BAN_HANG_DANH_MUC,
  { name: 'Hoa_don', where: { maHoaDon } },
  { name: 'Dat_hang', where: maDatHang ? { maDatHang } : [] },
  { name: 'Tra_hang', where: { maHoaDonGoc: maHoaDon } },
  { name: 'So_quy', where: { maChungTuLienQuan: maHoaDon } },
  khachScope(maKhachHang),
  CA_DANG_MO,
]

/** Trả hàng: phiếu cùng idempotencyKey + các phiếu trả trước của hóa đơn gốc; hóa đơn gốc. */
export const phamViTraHang = (
  input: Pick<TraHangInput, 'idempotencyKey' | 'maHoaDonGoc'>,
  maKhachHang: string | null,
): TxCollections => [
  ...BAN_HANG_DANH_MUC,
  { name: 'Tra_hang', where: [{ idempotencyKey: input.idempotencyKey }, { maHoaDonGoc: input.maHoaDonGoc }] },
  { name: 'Hoa_don', where: { maHoaDon: input.maHoaDonGoc } },
  khachScope(maKhachHang),
  chiGhi('So_quy'),
  CA_DANG_MO,
]

export const PHUONG_THUC: readonly PhuongThucThanhToan[] = ['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU']

/** round(số tiền / số lượng), 0,5 lên — tính bằng số nguyên. */
function unitPrice(amount: number, qty: string): number {
  const { units, scale } = parseDecimal(qty)
  const num = BigInt(amount) * 10n ** BigInt(scale)
  return Number((2n * num + units) / (2n * units))
}

// ===================================================================== Ca làm việc
export function openShiftOf(tx: Tx, ctx: ServiceContext): CaLamViecRecord | undefined {
  return tx.all('Ca_lam_viec').find((c) => c.maNguoiDung === ctx.maNguoiDung && c.trangThai === 'DANG_MO')
}

export function requireShift(tx: Tx, ctx: ServiceContext): CaLamViecRecord {
  const ca = openShiftOf(tx, ctx)
  if (!ca)
    throw new BusinessError(
      409,
      'CHUA_MO_CA',
      'Chưa mở ca — mở ca (nhập tiền đầu ca) trước khi bán hoặc hoàn tiền',
    )
  return ca
}

export function openShift(
  tx: Tx,
  ctx: ServiceContext,
  tienDauCa: number,
  ghiChu: string | null,
): CaLamViecRecord {
  if (!isVnd(tienDauCa) || tienDauCa < 0)
    throw invalid('Tiền đầu ca là số nguyên ≥ 0', { truongLoi: { tienDauCa: 'Số tiền ≥ 0' } })
  if (openShiftOf(tx, ctx)) throw new BusinessError(409, 'DA_CO_CA_DANG_MO', 'Bạn đang có một ca chưa kết')
  const { ma } = nextCounter(tx, 'CA')
  const ca: CaLamViecRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maCa: ma,
    maCuaHang: ctx.maCuaHang,
    maNguoiDung: ctx.maNguoiDung,
    thoiDiemMo: ctx.now,
    thoiDiemDong: null,
    tienDauCa,
    tienMatThuTrongCa: 0,
    tienMatChiTrongCa: 0,
    tienCuoiCaDuKien: null,
    tienCuoiCaThucTe: null,
    chenhLech: null,
    trangThai: 'DANG_MO',
    nguoiDuyet: null,
    ghiChu: ghiChu?.trim() || null,
  }
  tx.put('Ca_lam_viec', ca)
  audit(tx, ctx, { hanhDong: 'MO_CA', collection: 'Ca_lam_viec', ma, sau: { tienDauCa } })
  return ca
}

function userCan(tx: Tx, maNguoiDung: string, quyen: Quyen): boolean {
  const user = tx.all('Nguoi_dung').find((u) => u.maNguoiDung === maNguoiDung)
  const role = user && tx.all('Vai_tro').find((v) => v.maVaiTro === user.maVaiTro)
  return Boolean(role?.quyen.includes(quyen))
}

/** Kết ca: chênh lệch tiền mặt ≠ 0 cần người có quyền KET_CA_DUYET duyệt (DATA_MODEL §6). */
export function closeShift(
  tx: Tx,
  ctx: ServiceContext,
  maCa: string,
  input: {
    tienCuoiCaThucTe: number
    ghiChu: string | null
    maNguoiDuyet: string | null
    /** Người duyệt (khác người kết ca) đã nhập đúng mật khẩu tại quầy — handler kiểm trước giao dịch. */
    nguoiDuyetDaXacThuc: boolean
  },
): CaLamViecRecord {
  const ca = tx.all('Ca_lam_viec').find((c) => c.maCa === maCa)
  if (!ca) throw new BusinessError(404, 'KHONG_TIM_THAY_CA', `Không tìm thấy ca ${maCa}`)
  if (ca.trangThai !== 'DANG_MO') throw new BusinessError(409, 'CA_DA_DONG', `Ca ${maCa} đã kết`)
  if (ca.maNguoiDung !== ctx.maNguoiDung)
    throw new BusinessError(403, 'KHONG_PHAI_CA_CUA_BAN', 'Chỉ người mở ca mới kết được ca')
  if (!isVnd(input.tienCuoiCaThucTe) || input.tienCuoiCaThucTe < 0) {
    throw invalid('Tiền đếm thực tế là số nguyên ≥ 0', { truongLoi: { tienCuoiCaThucTe: 'Số tiền ≥ 0' } })
  }
  const duKien = ca.tienDauCa + ca.tienMatThuTrongCa - ca.tienMatChiTrongCa
  const chenhLech = input.tienCuoiCaThucTe - duKien
  let nguoiDuyet: string | null = null
  if (chenhLech !== 0) {
    nguoiDuyet = input.maNguoiDuyet ?? (ctx.can('KET_CA_DUYET') ? ctx.maNguoiDung : null)
    if (!nguoiDuyet) {
      throw new BusinessError(403, 'CAN_NGUOI_DUYET', 'Lệch tiền mặt — cần quản lý duyệt kết ca', {
        chenhLech,
      })
    }
    if (!userCan(tx, nguoiDuyet, 'KET_CA_DUYET')) {
      throw new BusinessError(403, 'NGUOI_DUYET_KHONG_HOP_LE', `${nguoiDuyet} không có quyền duyệt kết ca`)
    }
    if (nguoiDuyet !== ctx.maNguoiDung && !input.nguoiDuyetDaXacThuc) {
      throw new BusinessError(
        403,
        'CAN_MAT_KHAU_NGUOI_DUYET',
        'Người duyệt phải nhập mật khẩu của mình tại quầy để duyệt kết ca lệch tiền',
      )
    }
    if (!input.ghiChu?.trim())
      throw invalid('Lệch tiền mặt — ghi chú lý do', { truongLoi: { ghiChu: 'Ghi lý do chênh lệch' } })
  }
  const closed: CaLamViecRecord = {
    ...ca,
    thoiDiemDong: ctx.now,
    tienCuoiCaDuKien: duKien,
    tienCuoiCaThucTe: input.tienCuoiCaThucTe,
    chenhLech,
    trangThai: 'DA_DONG',
    nguoiDuyet,
    ghiChu: input.ghiChu?.trim() || ca.ghiChu,
  }
  tx.put('Ca_lam_viec', closed)
  if (chenhLech !== 0) {
    // Tiền thừa/thiếu khi kết ca đi vào sổ quỹ (két quầy của ca) để tồn quỹ sổ sách khớp tiền thật
    addCashbook(tx, ctx, {
      loaiPhieu: chenhLech > 0 ? 'THU' : 'CHI',
      nhomThuChi: 'CHENH_LECH_KET_CA', // DMC-12: báo cáo hao hụt tiền mặt theo thu ngân
      phuongThuc: 'TIEN_MAT',
      soTien: Math.abs(chenhLech),
      maChungTuLienQuan: maCa,
      maCa,
      doiTac: { loai: 'NHAN_VIEN', ma: ca.maNguoiDung, ten: null },
      hachToanKetQuaKinhDoanh: true,
      ghiChu: `Chênh lệch kết ca ${maCa}${input.ghiChu?.trim() ? `: ${input.ghiChu.trim()}` : ''}`,
    })
  }
  audit(tx, ctx, {
    hanhDong: 'KET_CA',
    collection: 'Ca_lam_viec',
    ma: maCa,
    sau: { duKien, thucTe: input.tienCuoiCaThucTe, chenhLech, nguoiDuyet },
  })
  return closed
}

export function adjustShiftCash(tx: Tx, maCa: string, thu: number, chi: number): void {
  const ca = tx.all('Ca_lam_viec').find((c) => c.maCa === maCa)
  if (!ca) throw new Error(`Thiếu ca ${maCa}`)
  tx.put('Ca_lam_viec', {
    ...ca,
    tienMatThuTrongCa: ca.tienMatThuTrongCa + thu,
    tienMatChiTrongCa: ca.tienMatChiTrongCa + chi,
  })
}

/** Lô đã trừ / cộng của một dòng: dòng thường theo `lo`, dòng combo theo lô của từng thành phần (DMC-27). */
export function loCuaDong(l: {
  maSKU: string
  lo: readonly DongLo[]
  thanhPhan?: ReadonlyArray<{ maSKU: string; lo: readonly DongLo[] }>
}): Array<{ maSKU: string; maLoHang: string; soLuong: string }> {
  return [
    ...l.lo.map((x) => ({ maSKU: l.maSKU, maLoHang: x.maLoHang, soLuong: x.soLuongQuyDoi })),
    ...(l.thanhPhan ?? []).flatMap((p) =>
      p.lo.map((x) => ({ maSKU: p.maSKU, maLoHang: x.maLoHang, soLuong: x.soLuongQuyDoi })),
    ),
  ]
}

/** Gộp biến động theo lô (mỗi lô đúng 1 bút toán / chứng từ). */
function mergeByLot(
  entries: Array<{ maSKU: string; maLoHang: string; soLuong: string }>,
): Array<{ maSKU: string; maLoHang: string; soLuong: string }> {
  const out = new Map<string, { maSKU: string; maLoHang: string; soLuong: string }>()
  for (const e of entries) {
    const cur = out.get(e.maLoHang)
    out.set(e.maLoHang, cur ? { ...cur, soLuong: addDecimal(cur.soLuong, e.soLuong) } : { ...e })
  }
  return [...out.values()]
}

// ===================================================================== Hóa đơn
export interface HoaDonInput {
  idempotencyKey: string
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: string
    /** Đơn giá POS đang hiển thị — khác giá hiện tại → 409 GIA_DA_THAY_DOI (không bán sai giá). */
    donGia: number
    giamGiaDong: number
    /** Chọn lô thủ công (null = FEFO tự động). */
    lo: DongLo[] | null
  }>
  giamGiaHoaDon: number
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: number; maGiaoDich: string | null }>
  tienKhachDua: number | null
  xacNhanDoTuoi: boolean
  ghiChu: string | null
  /** Khách hàng (null = khách lẻ). Chưa cho ghi nợ (chủ dự án chốt 13/11/2026). */
  maKhachHang: string | null
  /** Hóa đơn bán lúc mất mạng, gửi lên khi có mạng lại (Phase 5 · B6 — chủ dự án chốt 17/11/2026). */
  banOffline?: boolean
  /** Thời điểm bán thật trên máy POS (chỉ khi banOffline). */
  thoiDiemBan?: string | null
  /** Giây từ món đầu tiên tới thanh toán (đo chạy thử — DMC-25); null = không đo. */
  thoiGianBanGiay?: number | null
  /** Lấy hàng của đơn đặt (DMC-26): dòng đúng đơn, giá chốt lúc đặt, không KM, trừ tiền cọc. */
  maDatHang?: string | null
}

/** Số hóa đơn (hoàn thành) khách đã dùng từng KM — cho giới hạn lượt/khách. */
export function promotionUsageOf(tx: Tx, maKhachHang: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const h of tx.all('Hoa_don')) {
    if (h.maKhachHang !== maKhachHang || h.trangThai !== 'HOAN_THANH') continue
    for (const ma of promotionCodesOf(h)) out[ma] = (out[ma] ?? 0) + 1
  }
  return out
}

export function promotionCodesOf(h: HoaDonRecord): Set<string> {
  return new Set([
    ...h.chiTiet.flatMap((l) => l.khuyenMai.map((k) => k.maKhuyenMai)),
    ...h.khuyenMaiHoaDon.map((k) => k.maKhuyenMai),
  ])
}

function bumpPromotionUsage(tx: Tx, codes: Iterable<string>, delta: 1 | -1): void {
  for (const ma of codes) {
    const km = tx.all('Khuyen_mai').find((k) => k.maKhuyenMai === ma)
    if (km) tx.put('Khuyen_mai', { ...km, soLuotDaDung: Math.max(0, km.soLuotDaDung + delta) })
  }
}

function adjustCustomerSpend(tx: Tx, ctx: ServiceContext, maKhachHang: string | null, delta: number): void {
  if (!maKhachHang || !delta) return
  const kh = tx.all('Khach_hang').find((k) => k.maKhachHang === maKhachHang)
  if (!kh) return
  tx.put('Khach_hang', { ...kh, tongChiTieu: Math.max(0, kh.tongChiTieu + delta), ngayCapNhat: ctx.now })
}

// ===================================================================== Bán lúc mất mạng (Phase 5 · B6)
/** Lệch đồng hồ máy POS cho phép (phút) và tuổi tối đa của hóa đơn offline khi gửi (giờ) — phạm vi "1 máy, 1 ca". */
const LECH_DONG_HO_PHUT = 5
const TUOI_TOI_DA_GIO = 24

/** Ngữ cảnh nghiệp vụ TẠI THỜI ĐIỂM BÁN của hóa đơn offline (giá, KM, HSD, ngày nghiệp vụ theo lúc bán). */
function offlineSaleContext(
  ctx: ServiceContext,
  ca: CaLamViecRecord,
  thoiDiemBan: string | null | undefined,
) {
  const t = thoiDiemBan ? Date.parse(thoiDiemBan) : Number.NaN
  const now = Date.parse(ctx.now)
  const err = (msg: string) =>
    new BusinessError(400, 'THOI_DIEM_BAN_KHONG_HOP_LE', msg, { thoiDiemBan: thoiDiemBan ?? null })
  if (Number.isNaN(t)) throw err('Hóa đơn bán offline cần thời điểm bán (thoiDiemBan, ISO)')
  if (t > now + LECH_DONG_HO_PHUT * 60_000) throw err('Thời điểm bán ở tương lai — kiểm tra đồng hồ máy POS')
  if (now - t > TUOI_TOI_DA_GIO * 3_600_000) throw err(`Hóa đơn bán offline quá ${TUOI_TOI_DA_GIO} giờ`)
  if (t < Date.parse(ca.thoiDiemMo) - LECH_DONG_HO_PHUT * 60_000)
    throw err('Thời điểm bán trước lúc mở ca hiện tại — hóa đơn thuộc ca khác')
  const iso = new Date(t).toISOString()
  return { ...ctx, now: iso, today: businessDate(iso) }
}

/** Giá có hiệu lực lúc `at` (lịch sử giá) — vắng lịch sử thì dùng giá hiện tại. */
function priceAt(tx: Tx, maSKU: string, maDonVi: string, at: string): number | null {
  const row = tx
    .all('Lich_su_gia')
    .find(
      (r) =>
        r.maSKU === maSKU &&
        r.maDonVi === maDonVi &&
        r.hieuLucTu <= at &&
        (r.hieuLucDen === null || r.hieuLucDen > at),
    )
  return row ? row.giaBan : null
}

/**
 * Hóa đơn offline thiếu tồn khi gửi (máy khác đã bán, lô vừa hết hạn…): hàng đã ra khỏi quầy nên tồn thực tế CÓ —
 * tự lập phiếu kiểm kho cân bằng cộng phần thiếu vào lô HSD xa nhất còn dùng được (vượt số đã nhập của lô → lô mới
 * qua phiếu nhập kiểm kê thừa, DMC-02), đánh dấu cần kiểm kho thực tế (chủ dự án chốt 17/11/2026).
 */
function autoStockCount(
  tx: Tx,
  ctx: ServiceContext,
  sale: ServiceContext,
  maSKU: string,
  thieu: string,
  rules: { soNgayNgungBanTruocHSD: number },
  tenSanPham: string,
): PhieuKiemKhoRecord {
  const usable = tx
    .all('Lo_hang')
    .filter((l) => l.maSKU === maSKU && l.trangThai !== 'TAM_KHOA' && !isLotExpired(l, sale.today, rules))
    .sort(compareFefo)
  const ref = usable.at(-1)
  if (!ref) {
    throw new BusinessError(
      409,
      'TON_KHO_KHONG_DU',
      `${tenSanPham}: thiếu ${thieu} và không có lô nào còn hạn để ghi kiểm kê — quản lý nhập hàng / kiểm kho rồi gửi lại`,
      { maSKU },
    )
  }
  return createKiemKho(tx, ctx, {
    chiTiet: [{ maSKU, maLoHang: ref.maLoHang, tonThucTe: addDecimal(ref.soLuongTon, thieu) }],
    ghiChu: `Tự động khi gửi hóa đơn bán offline: thiếu ${thieu} so với sổ sách — cần kiểm kho thực tế`,
    canBang: true,
  })
}

export function createHoaDon(
  tx: Tx,
  ctx: ServiceContext,
  input: HoaDonInput,
): { doc: HoaDonRecord; trung: boolean; canhBao: string[] } {
  if (input.idempotencyKey.length < 8) throw invalid('idempotencyKey tối thiểu 8 ký tự')
  // POS gửi lại (mất mạng, bấm 2 lần) → trả hóa đơn đã ghi, KHÔNG ghi thêm (B-17)
  const existing = tx.all('Hoa_don').find((h) => h.idempotencyKey === input.idempotencyKey)
  if (existing) return { doc: existing, trung: true, canhBao: [] }
  const ca = requireShift(tx, ctx)
  const offline = input.banOffline === true
  // Mọi tính toán theo LÚC BÁN (giá, KM, HSD, ngày nghiệp vụ); ctx giữ thời điểm gửi cho nhật ký / kiểm kho tự động
  const sale = offline ? offlineSaleContext(ctx, ca, input.thoiDiemBan) : ctx
  if (!input.chiTiet.length) throw invalid('Hóa đơn chưa có hàng')
  const khach = input.maKhachHang
    ? tx.all('Khach_hang').find((k) => k.maKhachHang === input.maKhachHang)
    : null
  if (input.maKhachHang && (!khach || !khach.dangHoatDong))
    throw invalid('Khách hàng không tồn tại hoặc đã ngừng hoạt động', {
      truongLoi: { maKhachHang: 'Chọn lại khách' },
    })
  if (input.chiTiet.length > 200) throw invalid('Tối đa 200 dòng mỗi hóa đơn')

  // DMC-26: lấy hàng đơn đặt — đúng hàng, đúng giá đã chốt; trả giữ chỗ của chính đơn trước khi kiểm tồn
  const dh = input.maDatHang
    ? (tx.all('Dat_hang').find((d) => d.maDatHang === input.maDatHang) ?? null)
    : null
  if (input.maDatHang) {
    if (offline) throw invalid('Lấy hàng đơn đặt cần có mạng — không ghi được khi bán offline')
    if (!dh)
      throw new BusinessError(404, 'KHONG_TIM_THAY_DAT_HANG', `Không tìm thấy đơn đặt ${input.maDatHang}`)
    if (dh.trangThai !== 'DA_XAC_NHAN')
      throw new BusinessError(
        409,
        'DAT_HANG_KHONG_CON_GIU',
        dh.trangThai === 'HOAN_THANH'
          ? `Đơn ${dh.maDatHang} khách đã lấy hàng (hóa đơn ${dh.maHoaDon})`
          : `Đơn ${dh.maDatHang} đã hủy`,
      )
    if ((input.maKhachHang ?? null) !== dh.maKhachHang)
      throw invalid('Khách trên hóa đơn phải là khách đã đặt đơn', {
        truongLoi: { maKhachHang: 'Khách của đơn đặt' },
      })
    const dung =
      input.chiTiet.length === dh.chiTiet.length &&
      input.chiTiet.every((d, i) => {
        const o = dh.chiTiet[i]
        return (
          !!o &&
          d.maSKU === o.maSKU &&
          d.maDonVi === o.maDonVi &&
          isDecimalString(d.soLuong) &&
          compareDecimal(d.soLuong, o.soLuong) === 0 &&
          d.donGia === o.donGia &&
          d.giamGiaDong === o.giamGiaDong
        )
      })
    if (!dung)
      throw new BusinessError(
        409,
        'DAT_HANG_KHONG_KHOP',
        `Hàng trên hóa đơn phải đúng đơn đặt ${dh.maDatHang} — mua thêm thì lập hóa đơn khác`,
      )
    doiGiuCho(tx, ctx.maCuaHang, soLuongTheoMatHang(dh.chiTiet), -1)
  }

  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cfg) throw new Error('Thiếu Cau_hinh')
  const rules = { soNgayNgungBanTruocHSD: cfg.tonKho.soNgayNgungBanTruocHSD }
  // DMC-07: ngưỡng giảm tay của thu ngân — tách khỏi trần giảm của KM/AI (tranGiamToiDaPhanTram)
  const capBps = cfg.quyTacGiamGia.nguongGiamGiaThuNganPhanTram * 100
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  const stock = new Map(
    tx
      .all('Ton_kho')
      .filter((t) => t.maCuaHang === ctx.maCuaHang)
      .map((t) => [t.maSKU, t]),
  )
  // Tồn còn lại của từng lô trong hóa đơn này (nhiều dòng cùng SKU — lon & thùng — dùng chung lô)
  const remaining = new Map<string, LoHangRecord>()
  const lotsOf = (maSKU: string) =>
    tx
      .all('Lo_hang')
      .filter((l) => l.maSKU === maSKU)
      .map((l) => remaining.get(l.maLoHang) ?? l)
  const errors: Record<string, string> = {}
  const priceChanges: Array<{ dong: number; donGiaMoi: number }> = []

  const lines = input.chiTiet.map((d, i) => {
    const path = `chiTiet.${i}`
    const sp = products.get(d.maSKU)
    if (!sp) throw invalid(`Không có hàng ${d.maSKU}`)
    if (!sp.dangKinhDoanh && !dh) errors[`${path}.maSKU`] = `${sp.tenSanPham} đã ngừng kinh doanh`
    // DMC-27: combo — không chọn lô tay (lô theo thành phần, FEFO), thành phần phải còn kinh doanh
    const combo = sp.loaiHang === 'COMBO' ? (sp.thanhPhanCombo ?? []) : null
    if (combo) {
      if (d.lo?.length)
        throw invalid(`${sp.tenSanPham}: combo không chọn lô — lô theo từng thành phần (FEFO)`)
      const ngung = combo.filter((c) => !products.get(c.maSKU)?.dangKinhDoanh)
      if (ngung.length && !dh)
        errors[`${path}.maSKU`] =
          `${sp.tenSanPham}: thành phần ngừng kinh doanh (${ngung.map((c) => products.get(c.maSKU)?.tenSanPham ?? c.maSKU).join(', ')})`
    } else if (sp.loaiHang !== 'HANG_HOA') throw invalid(`${sp.tenSanPham} không bán ở quầy`)
    const conv = d.maDonVi === sp.maDonVi ? null : sp.donViQuyDoi.find((q) => q.maDonVi === d.maDonVi)
    if (d.maDonVi !== sp.maDonVi && !conv) throw invalid(`${sp.maSKU} không bán theo đơn vị ${d.maDonVi}`)
    const heSo = conv ? conv.heSoQuyDoi : '1'
    const giaHienTai = dh
      ? (dh.chiTiet[i] as (typeof dh.chiTiet)[number]).donGia // giá chốt lúc đặt (DMC-26)
      : ((offline ? priceAt(tx, sp.maSKU, d.maDonVi, sale.now) : null) ?? (conv ? conv.giaBan : sp.giaBan))
    if (d.donGia !== giaHienTai) priceChanges.push({ dong: i + 1, donGiaMoi: giaHienTai })
    const unit = units.get(d.maDonVi)
    if (!isDecimalString(d.soLuong) || !isPositiveDecimal(d.soLuong))
      errors[`${path}.soLuong`] = 'Số lượng phải > 0'
    else if (unit && !isQuantityValidForUnit(d.soLuong, unit)) {
      errors[`${path}.soLuong`] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    }
    if (!isVnd(d.giamGiaDong) || d.giamGiaDong < 0)
      errors[`${path}.giamGiaDong`] = 'Giảm giá là số nguyên ≥ 0'
    return { d, sp, heSo, giaHienTai, path, combo }
  })
  /** Số lượng cơ bản cần theo MẶT HÀNG CÓ TỒN (combo → thành phần). */
  const canTheoMatHang = (l: (typeof lines)[number]): Array<[string, string]> => {
    const q = mulDecimal(l.d.soLuong, l.heSo)
    return l.combo ? l.combo.map((c) => [c.maSKU, mulDecimal(q, c.soLuong)]) : [[l.sp.maSKU, q]]
  }
  if (priceChanges.length && offline) {
    throw new BusinessError(
      409,
      'GIA_KHONG_KHOP_LUC_BAN',
      'Giá trên hóa đơn bán offline không khớp giá có hiệu lực lúc bán — quản lý kiểm tra rồi gửi lại',
      { giaMoi: priceChanges },
    )
  }
  if (priceChanges.length) {
    throw new BusinessError(
      409,
      'GIA_DA_THAY_DOI',
      'Giá bán vừa thay đổi — POS đã cập nhật giá mới, kiểm tra lại trước khi thu tiền',
      {
        giaMoi: priceChanges,
      },
    )
  }
  if (input.chiTiet.some((d) => products.get(d.maSKU)?.hanCheDoTuoi) && !input.xacNhanDoTuoi) {
    throw new BusinessError(
      400,
      'CAN_XAC_NHAN_DO_TUOI',
      'Hóa đơn có hàng giới hạn độ tuổi (bia) — thu ngân phải xác nhận khách từ 18 tuổi',
    )
  }
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} dòng chưa hợp lệ`, { truongLoi: errors })

  // Hóa đơn offline thiếu tồn → tự kiểm kê thừa phần thiếu trước khi trừ kho (không bao giờ bán âm, INV-09)
  const canhBao: string[] = []
  if (offline) {
    const need = new Map<string, { qty: string; ten: string }>()
    for (const l of lines) {
      if (l.d.lo?.length) continue
      for (const [maSKU, qty] of canTheoMatHang(l)) {
        const cur = need.get(maSKU) ?? { qty: '0', ten: products.get(maSKU)?.tenSanPham ?? maSKU }
        need.set(maSKU, { ...cur, qty: addDecimal(cur.qty, qty) })
      }
    }
    for (const [maSKU, { qty, ten }] of need) {
      const avail = sellableQuantity(lotsOf(maSKU), sale.today, rules)
      if (compareDecimal(qty, avail) <= 0) continue
      const thieu = subDecimal(qty, avail)
      const kk = autoStockCount(tx, ctx, sale, maSKU, thieu, rules, ten)
      canhBao.push(
        `${ten}: thiếu ${thieu} khi gửi hóa đơn offline — đã tự ghi phiếu kiểm kho ${kk.maPhieuKiemKho}, cần kiểm kho thực tế`,
      )
    }
  }

  const banDuocTruoc = new Map(
    [...new Set(lines.flatMap((l) => canTheoMatHang(l).map(([m]) => m)))].map((m) => [
      m,
      sellableQuantity(lotsOf(m), sale.today, rules),
    ]),
  )
  // Lô: FEFO tự động hoặc lô thu ngân chọn — chỉ lô còn bán được, không bao giờ bán âm (INV-08, INV-09)
  const lineLots = lines.map((l, i) => {
    const soLuongQuyDoi = mulDecimal(l.d.soLuong, l.heSo)
    if (l.combo) {
      // DMC-27: combo — mỗi thành phần xuất FEFO; dòng combo không có lô riêng
      const parts = l.combo.map((c) => {
        const need = mulDecimal(soLuongQuyDoi, c.soLuong)
        const r = allocateFefo(lotsOf(c.maSKU), need, sale.today, rules)
        if (isPositiveDecimal(r.soLuongThieu)) {
          throw new BusinessError(
            409,
            'TON_KHO_KHONG_DU',
            `${l.sp.tenSanPham}: thiếu ${r.soLuongThieu} ${products.get(c.maSKU)?.tenSanPham ?? c.maSKU}`,
            { dong: i + 1, maSKU: c.maSKU },
          )
        }
        const lo = r.phanBo.map((x) => ({ maLoHang: x.maLoHang, soLuongQuyDoi: x.soLuong }))
        for (const a of lo) {
          const lot = edit(lotsOf(c.maSKU).find((x) => x.maLoHang === a.maLoHang) as LoHangRecord)
          lot.soLuongTon = subDecimal(lot.soLuongTon, a.soLuongQuyDoi)
          remaining.set(lot.maLoHang, lot)
        }
        return {
          maSKU: c.maSKU,
          soLuongQuyDoi: normalizeDecimal(need),
          dinhMuc: normalizeDecimal(c.soLuong),
          lo,
        }
      })
      return { soLuongQuyDoi, alloc: [] as DongLo[], parts }
    }
    let alloc: DongLo[]
    if (l.d.lo && l.d.lo.length) {
      const sum = sumDecimal(l.d.lo.map((x) => x.soLuongQuyDoi))
      if (compareDecimal(sum, soLuongQuyDoi) !== 0)
        throw invalid(`Dòng ${i + 1}: tổng số lượng các lô phải bằng ${soLuongQuyDoi}`)
      for (const x of l.d.lo) {
        const lot = lotsOf(l.sp.maSKU).find((lo) => lo.maLoHang === x.maLoHang)
        if (!lot || !isLotSellable(lot, sale.today, rules)) {
          throw new BusinessError(
            409,
            'LO_KHONG_BAN_DUOC',
            `Lô ${x.maLoHang} không bán được (hết hạn, tạm khóa hoặc hết hàng)`,
          )
        }
        if (!isPositiveDecimal(x.soLuongQuyDoi) || compareDecimal(x.soLuongQuyDoi, lot.soLuongTon) > 0) {
          throw new BusinessError(409, 'TON_KHO_KHONG_DU', `Lô ${x.maLoHang} chỉ còn ${lot.soLuongTon}`)
        }
      }
      alloc = l.d.lo.map((x) => ({ maLoHang: x.maLoHang, soLuongQuyDoi: normalizeDecimal(x.soLuongQuyDoi) }))
    } else {
      const r = allocateFefo(lotsOf(l.sp.maSKU), soLuongQuyDoi, sale.today, rules)
      if (isPositiveDecimal(r.soLuongThieu)) {
        throw new BusinessError(
          409,
          'TON_KHO_KHONG_DU',
          `${l.sp.tenSanPham}: thiếu ${r.soLuongThieu} (chỉ còn ${subDecimal(soLuongQuyDoi, r.soLuongThieu)} bán được)`,
          {
            dong: i + 1,
            maSKU: l.sp.maSKU,
          },
        )
      }
      alloc = r.phanBo.map((p) => ({ maLoHang: p.maLoHang, soLuongQuyDoi: p.soLuong }))
    }
    for (const a of alloc) {
      const lot = edit(lotsOf(l.sp.maSKU).find((lo) => lo.maLoHang === a.maLoHang) as LoHangRecord)
      lot.soLuongTon = subDecimal(lot.soLuongTon, a.soLuongQuyDoi)
      remaining.set(lot.maLoHang, lot)
    }
    return { soLuongQuyDoi, alloc, parts: null }
  })
  // DMC-26: không bán vào phần hàng đang giữ cho đơn đặt (khác) — offline thì chỉ cảnh báo (đã bán thật)
  const daDung = new Map<string, string>()
  for (const l of lines)
    for (const [m, q] of canTheoMatHang(l)) daDung.set(m, addDecimal(daDung.get(m) ?? '0', q))
  for (const [maSKU, used] of daDung) {
    const giu = dangGiu(tx, ctx.maCuaHang, maSKU)
    if (!isPositiveDecimal(giu)) continue
    const conBan = maxDecimal('0', subDecimal(banDuocTruoc.get(maSKU) ?? '0', giu))
    if (compareDecimal(used, conBan) <= 0) continue
    const ten = products.get(maSKU)?.tenSanPham ?? maSKU
    const don = donDangGiu(tx, maSKU, dh?.maDatHang).join(', ') || '(đơn đặt)'
    if (offline) {
      canhBao.push(`${ten}: hóa đơn offline bán vào hàng đang giữ cho đơn đặt ${don} — kiểm tra lại đơn`)
      continue
    }
    throw new BusinessError(
      409,
      'HANG_DANG_GIU_CHO',
      `${ten}: chỉ còn ${conBan} bán được — ${giu} đang giữ cho đơn đặt ${don}`,
      { maSKU, conBan, dangGiu: giu, donDat: don },
    )
  }
  // Khuyến mại tự áp dụng (CLAUDE.md §8.6) — cùng engine với POS (domain/promotion.ts); đơn đặt: giá đã chốt, không KM
  const parent = new Map(tx.all('Danh_muc').map((d) => [d.maDanhMuc, d.maDanhMucCha]))
  const promo: PromotionResult = dh
    ? { dong: lines.map(() => []), hoaDon: [], hangTang: [] }
    : evaluatePromotions(
        tx.all('Khuyen_mai'),
        lines.map((l, i) => ({
          maSKU: l.sp.maSKU,
          maDanhMuc: l.sp.maDanhMuc,
          soLuong: l.d.soLuong,
          heSoQuyDoi: l.heSo,
          donGia: l.giaHienTai,
          giamGiaDong: l.d.giamGiaDong,
          // Phân bổ lô thật của dòng → KM theo lô (AI-03) chỉ áp phần xuất từ lô đó
          lo: lineLots[i]?.alloc,
        })),
        {
          now: sale.now,
          danhMucCha: (m) => parent.get(m) ?? null,
          khachHang: khach ? { maNhom: khach.maNhom } : null,
          luotDaDungCuaKhach: khach ? promotionUsageOf(tx, khach.maKhachHang) : {},
          giaHangTang: (maSKU) => {
            const g = products.get(maSKU)
            return g && g.dangKinhDoanh && g.loaiHang === 'HANG_HOA' ? g.giaBan : undefined
          },
        },
      )
  const kmDong = (i: number) => (promo.dong[i] ?? []).reduce((s, k) => s + k.soTienGiam, 0)
  const promoInvoice = () =>
    promo.hoaDon.map((k) => ({ soTienGiam: k.soTienGiam, apDung: [...k.apDung, ...gifts.map(() => false)] }))
  // Hàng tặng: dòng riêng, đơn vị cơ bản, giá niêm yết, KM giảm 100% → thành tiền 0; xuất kho FEFO như hàng bán
  const gifts: Array<{ sp: (typeof lines)[number]['sp']; soLuong: string; maKhuyenMai: string }> = []
  const giftTaken = new Map<string, string>()
  for (const g of promo.hangTang) {
    const sp = products.get(g.maSKU)
    if (!sp) continue
    // Còn bán được sau khi đã trừ hàng mua trên hóa đơn (lô đã phân bổ ở trên) và quà đã tặng
    const left = subDecimal(
      subDecimal(sellableQuantity(lotsOf(sp.maSKU), sale.today, rules), giftTaken.get(sp.maSKU) ?? '0'),
      dangGiu(tx, ctx.maCuaHang, sp.maSKU), // không tặng phần đang giữ cho đơn đặt (DMC-26)
    )
    const available = compareDecimal(left, '0') > 0 ? left : '0'
    const unit = units.get(sp.maDonVi)
    let give = minDecimal(g.soLuong, available)
    if (unit && !unit.choPhepSoLe) give = String(Math.floor(Number(give)))
    if (compareDecimal(give, g.soLuong) < 0)
      canhBao.push(`Quà tặng ${sp.tenSanPham}: chỉ còn ${give}/${g.soLuong} — đã tặng phần còn hàng`)
    if (isPositiveDecimal(give)) {
      gifts.push({ sp, soLuong: normalizeDecimal(give), maKhuyenMai: g.maKhuyenMai })
      giftTaken.set(sp.maSKU, addDecimal(giftTaken.get(sp.maSKU) ?? '0', give))
    }
  }
  if (gifts.some((g) => g.sp.hanCheDoTuoi) && !input.xacNhanDoTuoi) {
    throw new BusinessError(
      400,
      'CAN_XAC_NHAN_DO_TUOI',
      'Quà tặng có hàng giới hạn độ tuổi — thu ngân phải xác nhận khách từ 18 tuổi',
    )
  }
  let totals
  try {
    totals = computeInvoice(
      [
        ...lines.map((l, i) => ({
          soLuong: l.d.soLuong,
          donGia: l.giaHienTai,
          giamGiaDong: l.d.giamGiaDong,
          khuyenMaiDong: kmDong(i),
        })),
        ...gifts.map((g) => ({
          soLuong: g.soLuong,
          donGia: g.sp.giaBan,
          giamGiaDong: 0,
          khuyenMaiDong: lineAmount(g.soLuong, g.sp.giaBan),
        })),
      ],
      input.giamGiaHoaDon,
      promoInvoice(),
    )
  } catch (e) {
    if (e instanceof InvoiceError) throw invalid(e.message)
    throw e
  }
  const coKhuyenMai = promo.dong.some((d) => d.length) || promo.hoaDon.length > 0 || gifts.length > 0
  // Quyền giảm giá: > 0 cần GIAM_GIA_DONG; vượt ngưỡng (Cau_hinh.nguongGiamGiaThuNganPhanTram) cần GIAM_GIA_VUOT_NGUONG
  const needs = (bps: number): Quyen | null =>
    bps === 0 ? null : bps > capBps ? 'GIAM_GIA_VUOT_NGUONG' : 'GIAM_GIA_DONG'
  const perms = [
    ...totals.dong.map((r, i) => needs(discountBps(lines[i]?.d.giamGiaDong ?? 0, r.thanhTienTruocGiam))),
    needs(discountBps(input.giamGiaHoaDon, totals.tongTienHang)),
  ]
  for (const q of perms) {
    if (q && !ctx.can(q)) {
      throw new BusinessError(
        403,
        'KHONG_CO_QUYEN',
        q === 'GIAM_GIA_VUOT_NGUONG'
          ? `Giảm quá ${cfg.quyTacGiamGia.nguongGiamGiaThuNganPhanTram}% cần quản lý (quyền GIAM_GIA_VUOT_NGUONG)`
          : 'Vai trò này không được giảm giá (GIAM_GIA_DONG)',
      )
    }
  }

  const giftLots = gifts.map((g) => {
    const r = allocateFefo(lotsOf(g.sp.maSKU), g.soLuong, sale.today, rules)
    if (isPositiveDecimal(r.soLuongThieu)) throw new Error(`Thiếu hàng tặng ${g.sp.maSKU}`)
    const alloc = r.phanBo.map((p) => ({ maLoHang: p.maLoHang, soLuongQuyDoi: p.soLuong }))
    for (const a of alloc) {
      const lot = edit(lotsOf(g.sp.maSKU).find((lo) => lo.maLoHang === a.maLoHang) as LoHangRecord)
      lot.soLuongTon = subDecimal(lot.soLuongTon, a.soLuongQuyDoi)
      remaining.set(lot.maLoHang, lot)
    }
    return alloc
  })

  // Thanh toán: Σ = tổng thanh toán (chưa có khách hàng → không ghi nợ); tiền mặt: khách đưa ≥ phần tiền mặt
  const errorsTt: Record<string, string> = {}
  input.thanhToan.forEach((t, i) => {
    if (!PHUONG_THUC.includes(t.phuongThuc))
      errorsTt[`thanhToan.${i}.phuongThuc`] = 'Phương thức không hợp lệ'
    if (!isVnd(t.soTien) || t.soTien < 1) errorsTt[`thanhToan.${i}.soTien`] = 'Số tiền ≥ 1'
  })
  if (Object.keys(errorsTt).length) throw invalid('Thanh toán chưa hợp lệ', { truongLoi: errorsTt })
  const paid = input.thanhToan.reduce((s, t) => s + t.soTien, 0)
  // DMC-26: tiền cọc đơn đặt đã thu trước (phiếu thu COC_DAT_HANG) → khách chỉ trả phần còn lại
  const tienCoc = dh?.tienCoc ?? 0
  const canThu = totals.tongThanhToan - tienCoc
  if (canThu < 0)
    throw invalid(
      `Tổng sau giảm (${totals.tongThanhToan}) nhỏ hơn tiền cọc đã thu (${tienCoc}) — bỏ bớt giảm giá`,
    )
  if (canThu === 0 && input.thanhToan.length)
    throw invalid(tienCoc ? 'Tiền cọc đã đủ — không cần thu thêm' : 'Hóa đơn 0 ₫ không cần thanh toán')
  if (paid !== canThu) {
    // Có KM: POS và máy chủ tính bằng cùng engine — lệch nghĩa là KM vừa đổi (bật/tắt, hết giờ vàng…)
    if (coKhuyenMai) {
      throw new BusinessError(
        409,
        'TONG_TIEN_DA_THAY_DOI',
        `Khuyến mại vừa thay đổi — khách cần trả ${totals.tongThanhToan}, POS đang thu ${paid}`,
        { tongThanhToan: totals.tongThanhToan },
      )
    }
    throw new BusinessError(
      400,
      'SAI_SO_TIEN_THANH_TOAN',
      tienCoc
        ? `Tổng thanh toán ${paid} ≠ khách còn phải trả ${canThu} (đã cọc ${tienCoc})`
        : `Tổng thanh toán ${paid} ≠ khách cần trả ${totals.tongThanhToan}`,
    )
  }
  const cash = input.thanhToan.filter((t) => t.phuongThuc === 'TIEN_MAT').reduce((s, t) => s + t.soTien, 0)
  if (input.thanhToan.filter((t) => t.phuongThuc === 'TIEN_MAT').length > 1)
    throw invalid('Chỉ một dòng tiền mặt mỗi hóa đơn')
  let tienKhachDua: number | null = null
  let tienThua: number | null = null
  if (cash > 0) {
    tienKhachDua = input.tienKhachDua ?? cash
    if (!isVnd(tienKhachDua) || tienKhachDua < cash)
      throw invalid(`Khách đưa ${tienKhachDua} < phần tiền mặt ${cash}`)
    tienThua = tienKhachDua - cash
  }

  const { ma } = nextCounter(tx, 'HD')
  const doc: HoaDonRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maHoaDon: ma,
    maCuaHang: ctx.maCuaHang,
    maCa: ca.maCa,
    kenhBan: dh ? 'DAT_HANG' : 'TAI_QUAY',
    maKhachHang: khach?.maKhachHang ?? null,
    maNguoiBan: ctx.maNguoiDung,
    thoiDiemBan: sale.now,
    ngayNghiepVu: sale.today,
    chiTiet: lines
      .map((l, i) => {
        const r = totals.dong[i] as (typeof totals.dong)[number]
        const ll = lineLots[i] as (typeof lineLots)[number]
        return {
          dong: i + 1,
          maSKU: l.sp.maSKU,
          maDonVi: l.d.maDonVi,
          heSoQuyDoi: normalizeDecimal(l.heSo),
          soLuong: normalizeDecimal(l.d.soLuong),
          soLuongQuyDoi: ll.soLuongQuyDoi,
          tenSanPham: l.sp.tenSanPham,
          donGia: l.giaHienTai,
          giamGiaDong: l.d.giamGiaDong,
          khuyenMai: promo.dong[i] ?? [],
          laHangTang: false,
          giamGiaHoaDonPhanBo: r.giamGiaHoaDonPhanBo,
          thanhTien: r.thanhTien,
          giaVonDonVi: ll.parts
            ? ll.parts.reduce((g, p) => g + lineAmount(p.dinhMuc, stock.get(p.maSKU)?.giaVonBinhQuan ?? 0), 0)
            : (stock.get(l.sp.maSKU)?.giaVonBinhQuan ?? 0),
          lo: ll.alloc,
          ...(ll.parts
            ? {
                thanhPhan: (() => {
                  const parts = ll.parts
                  const dt = chiaTheoTyLe(
                    r.thanhTien - r.giamGiaHoaDonPhanBo,
                    parts.map((p) => lineAmount(p.soLuongQuyDoi, products.get(p.maSKU)?.giaBan ?? 0)),
                  )
                  return parts.map((p, j) => ({
                    ...p,
                    giaVonDonVi: stock.get(p.maSKU)?.giaVonBinhQuan ?? 0,
                    doanhThuPhanBo: dt[j] ?? 0,
                  }))
                })(),
              }
            : {}),
        }
      })
      .concat(
        gifts.map((g, j) => {
          const r = totals.dong[lines.length + j] as (typeof totals.dong)[number]
          return {
            dong: lines.length + j + 1,
            maSKU: g.sp.maSKU,
            maDonVi: g.sp.maDonVi,
            heSoQuyDoi: '1',
            soLuong: g.soLuong,
            soLuongQuyDoi: g.soLuong,
            tenSanPham: g.sp.tenSanPham,
            donGia: g.sp.giaBan,
            giamGiaDong: 0,
            khuyenMai: [{ maKhuyenMai: g.maKhuyenMai, soTienGiam: r.thanhTienTruocGiam }],
            // DMC-11: dòng quà tặng ghi cờ tường minh — báo cáo & AI-05 đọc thẳng, không suy luận
            laHangTang: true,
            giamGiaHoaDonPhanBo: r.giamGiaHoaDonPhanBo,
            thanhTien: r.thanhTien,
            giaVonDonVi: stock.get(g.sp.maSKU)?.giaVonBinhQuan ?? 0,
            lo: giftLots[j] ?? [],
          }
        }),
      ),
    tongTienHang: totals.tongTienHang,
    giamGiaHoaDon: input.giamGiaHoaDon,
    khuyenMaiHoaDon: promo.hoaDon.map((k) => ({ maKhuyenMai: k.maKhuyenMai, soTienGiam: k.soTienGiam })),
    tongThanhToan: totals.tongThanhToan,
    thanhToan: input.thanhToan.map((t) => ({
      phuongThuc: t.phuongThuc,
      soTien: t.soTien,
      maGiaoDich: t.maGiaoDich?.trim() || null,
    })),
    ghiNo: 0,
    tienKhachDua,
    tienThua,
    diemCong: 0,
    trangThai: 'HOAN_THANH',
    lyDoHuy: null,
    banOffline: offline,
    thoiGianBanGiay: input.thoiGianBanGiay ?? null,
    ...(dh ? { maDatHang: dh.maDatHang, tienCocTru: tienCoc } : {}),
    idempotencyKey: input.idempotencyKey,
    ghiChu: input.ghiChu?.trim() || null,
    thoiDiemTao: ctx.now,
  }
  tx.put('Hoa_don', doc)
  if (dh) {
    tx.put('Dat_hang', { ...dh, trangThai: 'HOAN_THANH', maHoaDon: ma, thoiDiemHoanThanh: ctx.now })
    audit(tx, ctx, {
      hanhDong: 'LAY_HANG_DAT_HANG',
      collection: 'Dat_hang',
      ma: dh.maDatHang,
      truoc: { trangThai: 'DA_XAC_NHAN' },
      sau: { trangThai: 'HOAN_THANH', maHoaDon: ma, tienCocTru: tienCoc },
    })
  }
  postMovements(
    tx,
    sale,
    mergeByLot(doc.chiTiet.flatMap((l) => loCuaDong(l))).map((m): StockMovement => ({
      maSKU: m.maSKU,
      maLoHang: m.maLoHang,
      soLuongThayDoi: `-${m.soLuong}`,
      loaiGiaoDich: 'BAN_HANG',
      maChungTu: ma,
    })),
  )
  const doiTac: DoiTacSoQuy = khach
    ? { loai: 'KHACH_HANG', ma: khach.maKhachHang, ten: khach.tenKhachHang }
    : { loai: 'KHACH_HANG', ma: null, ten: 'Khách lẻ' }
  for (const t of doc.thanhToan) {
    addCashbook(tx, sale, {
      loaiPhieu: 'THU',
      nhomThuChi: 'BAN_HANG',
      phuongThuc: t.phuongThuc,
      soTien: t.soTien,
      maChungTuLienQuan: ma,
      maCa: ca.maCa,
      doiTac,
      ghiChu: null,
    })
  }
  if (cash) adjustShiftCash(tx, ca.maCa, cash, 0)
  bumpPromotionUsage(tx, promotionCodesOf(doc), 1)
  adjustCustomerSpend(tx, ctx, doc.maKhachHang, doc.tongThanhToan)
  if (offline)
    audit(tx, ctx, {
      hanhDong: 'GHI_HOA_DON_OFFLINE',
      collection: 'Hoa_don',
      ma,
      sau: { thoiDiemBan: doc.thoiDiemBan, tongThanhToan: doc.tongThanhToan, canhBao: canhBao.length },
    })
  return { doc, trung: false, canhBao }
}

/** Hủy hóa đơn: bút toán đảo HUY_HOA_DON đúng các lô đã trừ, phiếu thu → DA_HUY, trả lại tiền mặt từ ca đang mở. */
/** Hủy hóa đơn và trả hàng xếp hàng tuần tự (xem `serialize`): không thể vừa hủy vừa trả cùng một hóa đơn. */
const KHOA_DIEU_CHINH_HOA_DON = 'DC_HOA_DON'
const MO_TA_KHOA_DIEU_CHINH = 'Khóa tuần tự hủy hóa đơn / trả hàng (số lần điều chỉnh hóa đơn)'

export function cancelHoaDon(tx: Tx, ctx: ServiceContext, maHoaDon: string, lyDo: string): HoaDonRecord {
  const doc = tx.all('Hoa_don').find((h) => h.maHoaDon === maHoaDon)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_HOA_DON', `Không tìm thấy hóa đơn ${maHoaDon}`)
  serialize(tx, KHOA_DIEU_CHINH_HOA_DON, MO_TA_KHOA_DIEU_CHINH)
  if (doc.trangThai === 'DA_HUY') throw new BusinessError(409, 'HOA_DON_DA_HUY', `Hóa đơn ${maHoaDon} đã hủy`)
  if (!lyDo.trim()) throw invalid('Nhập lý do hủy', { truongLoi: { lyDo: 'Bắt buộc' } })
  if (tx.all('Tra_hang').some((t) => t.maHoaDonGoc === maHoaDon && t.trangThai === 'HOAN_THANH')) {
    throw new BusinessError(409, 'DA_CO_TRA_HANG', 'Hóa đơn đã có phiếu trả hàng — không hủy được')
  }
  const ca = doc.maCa ? tx.all('Ca_lam_viec').find((c) => c.maCa === doc.maCa) : undefined
  if (!ca || ca.trangThai !== 'DANG_MO') {
    throw new BusinessError(409, 'CA_DA_KET', 'Hóa đơn thuộc ca đã kết — dùng chức năng trả hàng thay vì hủy')
  }
  const cancelled: HoaDonRecord = { ...doc, trangThai: 'DA_HUY', lyDoHuy: lyDo.trim() }
  tx.put('Hoa_don', cancelled)
  postMovements(
    tx,
    ctx,
    mergeByLot(doc.chiTiet.flatMap((l) => loCuaDong(l))).map((m): StockMovement => ({
      maSKU: m.maSKU,
      maLoHang: m.maLoHang,
      soLuongThayDoi: m.soLuong,
      loaiGiaoDich: 'HUY_HOA_DON',
      maChungTu: maHoaDon,
    })),
  )
  for (const p of tx
    .all('So_quy')
    .filter((s) => s.maChungTuLienQuan === maHoaDon && s.trangThai === 'HOAN_THANH')) {
    tx.put('So_quy', { ...p, trangThai: 'DA_HUY' })
  }
  const cash = doc.thanhToan.filter((t) => t.phuongThuc === 'TIEN_MAT').reduce((s, t) => s + t.soTien, 0)
  if (cash) adjustShiftCash(tx, ca.maCa, -cash, 0)
  bumpPromotionUsage(tx, promotionCodesOf(doc), -1)
  adjustCustomerSpend(tx, ctx, doc.maKhachHang, -doc.tongThanhToan)
  // DMC-26: hủy hóa đơn lấy hàng đơn đặt → đơn quay về đang giữ hàng (giữ lại chỗ), tiền cọc vẫn thuộc đơn
  const dh = doc.maDatHang ? tx.all('Dat_hang').find((d) => d.maDatHang === doc.maDatHang) : undefined
  if (dh && dh.trangThai === 'HOAN_THANH' && dh.maHoaDon === maHoaDon) {
    tx.put('Dat_hang', { ...dh, trangThai: 'DA_XAC_NHAN', maHoaDon: null, thoiDiemHoanThanh: null })
    doiGiuCho(tx, ctx.maCuaHang, soLuongTheoMatHang(dh.chiTiet), 1)
  }
  audit(tx, ctx, {
    hanhDong: 'HUY_HOA_DON',
    collection: 'Hoa_don',
    ma: maHoaDon,
    truoc: { trangThai: 'HOAN_THANH' },
    sau: { trangThai: 'DA_HUY', lyDo },
  })
  return cancelled
}

// ===================================================================== Trả hàng
export interface TraHangInput {
  idempotencyKey: string
  maHoaDonGoc: string
  chiTiet: Array<{ dong: number; soLuong: string; nhapLaiKho: boolean }>
  phuongThucHoan: PhuongThucThanhToan
  ghiChu: string | null
}

/** Đã trả bao nhiêu (theo đơn vị giao dịch), đã hoàn bao nhiêu tiền, đã trả về lô nào — cho từng dòng hóa đơn gốc. */
export function returnedSoFar(tx: Tx, maHoaDon: string) {
  const out = new Map<number, { soLuong: string; daHoan: number; lo: Map<string, string> }>()
  for (const t of tx
    .all('Tra_hang')
    .filter((x) => x.maHoaDonGoc === maHoaDon && x.trangThai === 'HOAN_THANH')) {
    for (const l of t.chiTiet) {
      if (l.dongHoaDonGoc === null) continue
      const cur = out.get(l.dongHoaDonGoc) ?? { soLuong: '0', daHoan: 0, lo: new Map<string, string>() }
      cur.soLuong = addDecimal(cur.soLuong, l.soLuong)
      cur.daHoan += l.thanhTienHoan
      for (const x of loCuaDong(l))
        cur.lo.set(x.maLoHang, addDecimal(cur.lo.get(x.maLoHang) ?? '0', x.soLuong))
      out.set(l.dongHoaDonGoc, cur)
    }
  }
  return out
}

export function createTraHang(
  tx: Tx,
  ctx: ServiceContext,
  input: TraHangInput,
): { doc: TraHangRecord; trung: boolean } {
  if (input.idempotencyKey.length < 8) throw invalid('idempotencyKey tối thiểu 8 ký tự')
  const existing = tx.all('Tra_hang').find((t) => t.idempotencyKey === input.idempotencyKey)
  if (existing) return { doc: existing, trung: true }
  serialize(tx, KHOA_DIEU_CHINH_HOA_DON, MO_TA_KHOA_DIEU_CHINH)
  const ca = requireShift(tx, ctx)
  const hd = tx.all('Hoa_don').find((h) => h.maHoaDon === input.maHoaDonGoc)
  if (!hd)
    throw new BusinessError(404, 'KHONG_TIM_THAY_HOA_DON', `Không tìm thấy hóa đơn ${input.maHoaDonGoc}`)
  if (hd.trangThai !== 'HOAN_THANH')
    throw new BusinessError(409, 'HOA_DON_DA_HUY', `Hóa đơn ${hd.maHoaDon} đã hủy`)
  if (!PHUONG_THUC.includes(input.phuongThucHoan)) throw invalid('Chọn phương thức hoàn tiền')
  const lines = input.chiTiet.filter(
    (d) => d.soLuong && isDecimalString(d.soLuong) && isPositiveDecimal(d.soLuong),
  )
  if (!lines.length) throw invalid('Chọn ít nhất 1 dòng và số lượng trả')
  const done = returnedSoFar(tx, hd.maHoaDon)
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  const errors: Record<string, string> = {}
  const seen = new Set<number>()
  const built = lines.map((d, i) => {
    const goc = hd.chiTiet.find((l) => l.dong === d.dong)
    if (!goc) throw invalid(`Hóa đơn không có dòng ${d.dong}`)
    if (seen.has(d.dong)) throw invalid(`Dòng ${d.dong} bị lặp`)
    seen.add(d.dong)
    const unit = units.get(goc.maDonVi)
    if (unit && !isQuantityValidForUnit(d.soLuong, unit))
      errors[`chiTiet.${i}.soLuong`] = `${unit.tenDonVi} không cho số lẻ`
    const prev = done.get(d.dong) ?? { soLuong: '0', daHoan: 0, lo: new Map<string, string>() }
    let thanhTienHoan = 0
    try {
      thanhTienHoan = refundAmount({
        thucTra: goc.thanhTien - goc.giamGiaHoaDonPhanBo,
        soLuongMua: goc.soLuong,
        soLuongDaTra: prev.soLuong,
        daHoan: prev.daHoan,
        soLuongTra: d.soLuong,
      })
    } catch (e) {
      if (e instanceof InvoiceError) errors[`chiTiet.${i}.soLuong`] = e.message
      else throw e
    }
    // Trả về đúng các lô đã bán (lô bán sau cùng nhận lại trước), không vượt số đã bán từ lô đó
    const chonLo = (from: readonly DongLo[], qty: string): DongLo[] => {
      let need = qty
      const out: DongLo[] = []
      for (const x of [...from].reverse()) {
        if (!isPositiveDecimal(need)) break
        const room = subDecimal(x.soLuongQuyDoi, prev.lo.get(x.maLoHang) ?? '0')
        if (!isPositiveDecimal(room)) continue
        const take = minDecimal(room, need)
        out.push({ maLoHang: x.maLoHang, soLuongQuyDoi: take })
        need = subDecimal(need, take)
      }
      return out
    }
    const lo: DongLo[] = goc.thanhPhan
      ? []
      : chonLo(goc.lo, mulDecimal(normalizeDecimal(d.soLuong), goc.heSoQuyDoi))
    // DMC-27: trả combo nguyên bộ — từng thành phần trả k × định mức về đúng lô đã bán
    const thanhPhan = goc.thanhPhan?.map((tp) => {
      const qty = normalizeDecimal(mulDecimal(normalizeDecimal(d.soLuong), tp.dinhMuc))
      return { maSKU: tp.maSKU, soLuongQuyDoi: qty, lo: chonLo(tp.lo, qty) }
    })
    return {
      dong: i + 1,
      maSKU: goc.maSKU,
      maDonVi: goc.maDonVi,
      heSoQuyDoi: goc.heSoQuyDoi,
      soLuong: normalizeDecimal(d.soLuong),
      soLuongQuyDoi: mulDecimal(normalizeDecimal(d.soLuong), goc.heSoQuyDoi),
      dongHoaDonGoc: d.dong,
      // Đơn giá hoàn chỉ để hiển thị; số tiền hoàn tính theo tỷ lệ thực trả (xem docs/data-model-changes.md DMC-06)
      donGiaHoan: unitPrice(thanhTienHoan, normalizeDecimal(d.soLuong)),
      thanhTienHoan,
      nhapLaiKho: d.nhapLaiKho,
      lo,
      ...(thanhPhan ? { thanhPhan } : {}),
    }
  })
  if (Object.keys(errors).length) throw invalid('Dòng trả chưa hợp lệ', { truongLoi: errors })
  const tongTienHoan = built.reduce((s, l) => s + l.thanhTienHoan, 0)
  const { ma } = nextCounter(tx, 'TH')
  const doc: TraHangRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maTraHang: ma,
    maCuaHang: ctx.maCuaHang,
    maHoaDonGoc: hd.maHoaDon,
    maKhachHang: hd.maKhachHang,
    maCa: ca.maCa,
    chiTiet: built,
    tongTienHoan,
    phiTraHang: 0,
    phuongThucHoan: input.phuongThucHoan,
    trangThai: 'HOAN_THANH',
    thoiDiem: ctx.now,
    ngayNghiepVu: ctx.today,
    idempotencyKey: input.idempotencyKey,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
  }
  tx.put('Tra_hang', doc)
  const restock = mergeByLot(built.filter((l) => l.nhapLaiKho).flatMap((l) => loCuaDong(l)))
  if (restock.length) {
    postMovements(
      tx,
      ctx,
      restock.map((m) => ({
        maSKU: m.maSKU,
        maLoHang: m.maLoHang,
        soLuongThayDoi: m.soLuong,
        loaiGiaoDich: 'TRA_HANG',
        maChungTu: ma,
      })),
    )
  }
  if (tongTienHoan > 0) {
    addCashbook(tx, ctx, {
      loaiPhieu: 'CHI',
      nhomThuChi: 'TRA_HANG_KHACH',
      phuongThuc: input.phuongThucHoan,
      soTien: tongTienHoan,
      maChungTuLienQuan: ma,
      maCa: ca.maCa,
      doiTac: { loai: 'KHACH_HANG', ma: hd.maKhachHang, ten: hd.maKhachHang ? null : 'Khách lẻ' },
      ghiChu: `Hoàn tiền hóa đơn ${hd.maHoaDon}`,
    })
    if (input.phuongThucHoan === 'TIEN_MAT') adjustShiftCash(tx, ca.maCa, 0, tongTienHoan)
    adjustCustomerSpend(tx, ctx, hd.maKhachHang, -tongTienHoan)
  }
  audit(tx, ctx, {
    hanhDong: 'TRA_HANG',
    collection: 'Tra_hang',
    ma,
    sau: { maHoaDonGoc: hd.maHoaDon, tongTienHoan },
  })
  return { doc, trung: false }
}
