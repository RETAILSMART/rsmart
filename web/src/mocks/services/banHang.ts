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
  minDecimal,
  mulDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from '../../domain/decimal.ts'
import { allocateFefo, isLotSellable } from '../../domain/fefo.ts'
import { InvoiceError, computeInvoice, discountBps, refundAmount } from '../../domain/invoice.ts'
import { isVnd } from '../../domain/money.ts'
import { parseDecimal } from '../../domain/decimal.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type {
  CaLamViecRecord,
  CollectionName,
  DongLo,
  HoaDonRecord,
  LoHangRecord,
  PhuongThucThanhToan,
  SoQuyRecord,
  TraHangRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter } from './core.ts'
import { INVENTORY_COLLECTIONS, type StockMovement, postMovements } from './inventory.ts'

export const BAN_HANG_COLLECTIONS: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'San_pham',
  'Don_vi_tinh',
  'Hoa_don',
  'Tra_hang',
  'Ca_lam_viec',
  'So_quy',
  'Vai_tro',
  'Nguoi_dung',
  'Audit_log',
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

function requireShift(tx: Tx, ctx: ServiceContext): CaLamViecRecord {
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
  input: { tienCuoiCaThucTe: number; ghiChu: string | null; maNguoiDuyet: string | null },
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
  audit(tx, ctx, {
    hanhDong: 'KET_CA',
    collection: 'Ca_lam_viec',
    ma: maCa,
    sau: { duKien, thucTe: input.tienCuoiCaThucTe, chenhLech, nguoiDuyet },
  })
  return closed
}

function addCashbook(
  tx: Tx,
  ctx: ServiceContext,
  e: Pick<
    SoQuyRecord,
    'loaiPhieu' | 'nhomThuChi' | 'phuongThuc' | 'soTien' | 'maChungTuLienQuan' | 'maCa' | 'ghiChu'
  >,
): void {
  const { ma } = nextCounter(tx, e.loaiPhieu === 'THU' ? 'PT' : 'PC')
  tx.put('So_quy', {
    _id: newObjectId(new Date(ctx.now)),
    maPhieu: ma,
    maCuaHang: ctx.maCuaHang,
    ...e,
    doiTac: { loai: 'KHACH_HANG', ma: null, ten: 'Khách lẻ' },
    thoiDiem: ctx.now,
    ngayNghiepVu: ctx.today,
    // Doanh thu lấy từ hóa đơn — phiếu thu/chi do bán/trả hàng không hạch toán lại vào kết quả kinh doanh
    hachToanKetQuaKinhDoanh: false,
    trangThai: 'HOAN_THANH',
    nguoiTao: ctx.maNguoiDung,
  })
}

function adjustShiftCash(tx: Tx, maCa: string, thu: number, chi: number): void {
  const ca = tx.all('Ca_lam_viec').find((c) => c.maCa === maCa)
  if (!ca) throw new Error(`Thiếu ca ${maCa}`)
  tx.put('Ca_lam_viec', {
    ...ca,
    tienMatThuTrongCa: ca.tienMatThuTrongCa + thu,
    tienMatChiTrongCa: ca.tienMatChiTrongCa + chi,
  })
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
}

export function createHoaDon(
  tx: Tx,
  ctx: ServiceContext,
  input: HoaDonInput,
): { doc: HoaDonRecord; trung: boolean } {
  if (input.idempotencyKey.length < 8) throw invalid('idempotencyKey tối thiểu 8 ký tự')
  // POS gửi lại (mất mạng, bấm 2 lần) → trả hóa đơn đã ghi, KHÔNG ghi thêm (B-17)
  const existing = tx.all('Hoa_don').find((h) => h.idempotencyKey === input.idempotencyKey)
  if (existing) return { doc: existing, trung: true }
  const ca = requireShift(tx, ctx)
  if (!input.chiTiet.length) throw invalid('Hóa đơn chưa có hàng')
  if (input.chiTiet.length > 200) throw invalid('Tối đa 200 dòng mỗi hóa đơn')

  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cfg) throw new Error('Thiếu Cau_hinh')
  const rules = { soNgayNgungBanTruocHSD: cfg.tonKho.soNgayNgungBanTruocHSD }
  const capBps = cfg.quyTacGiamGia.tranGiamToiDaPhanTram * 100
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
    if (!sp.dangKinhDoanh) errors[`${path}.maSKU`] = `${sp.tenSanPham} đã ngừng kinh doanh`
    const conv = d.maDonVi === sp.maDonVi ? null : sp.donViQuyDoi.find((q) => q.maDonVi === d.maDonVi)
    if (d.maDonVi !== sp.maDonVi && !conv) throw invalid(`${sp.maSKU} không bán theo đơn vị ${d.maDonVi}`)
    const heSo = conv ? conv.heSoQuyDoi : '1'
    const giaHienTai = conv ? conv.giaBan : sp.giaBan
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
    return { d, sp, heSo, giaHienTai, path }
  })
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

  let totals
  try {
    totals = computeInvoice(
      lines.map((l) => ({ soLuong: l.d.soLuong, donGia: l.giaHienTai, giamGiaDong: l.d.giamGiaDong })),
      input.giamGiaHoaDon,
    )
  } catch (e) {
    if (e instanceof InvoiceError) throw invalid(e.message)
    throw e
  }
  // Quyền giảm giá: > 0 cần GIAM_GIA_DONG; vượt trần (Cau_hinh.tranGiamToiDaPhanTram) cần GIAM_GIA_VUOT_NGUONG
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
          ? `Giảm quá ${cfg.quyTacGiamGia.tranGiamToiDaPhanTram}% cần quản lý (quyền GIAM_GIA_VUOT_NGUONG)`
          : 'Vai trò này không được giảm giá (GIAM_GIA_DONG)',
      )
    }
  }

  // Lô: FEFO tự động hoặc lô thu ngân chọn — chỉ lô còn bán được, không bao giờ bán âm (INV-08, INV-09)
  const lineLots = lines.map((l, i) => {
    const soLuongQuyDoi = mulDecimal(l.d.soLuong, l.heSo)
    let alloc: DongLo[]
    if (l.d.lo && l.d.lo.length) {
      const sum = sumDecimal(l.d.lo.map((x) => x.soLuongQuyDoi))
      if (compareDecimal(sum, soLuongQuyDoi) !== 0)
        throw invalid(`Dòng ${i + 1}: tổng số lượng các lô phải bằng ${soLuongQuyDoi}`)
      for (const x of l.d.lo) {
        const lot = lotsOf(l.sp.maSKU).find((lo) => lo.maLoHang === x.maLoHang)
        if (!lot || !isLotSellable(lot, ctx.today, rules)) {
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
      const r = allocateFefo(lotsOf(l.sp.maSKU), soLuongQuyDoi, ctx.today, rules)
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
    return { soLuongQuyDoi, alloc }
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
  if (totals.tongThanhToan === 0 && input.thanhToan.length) throw invalid('Hóa đơn 0 ₫ không cần thanh toán')
  if (paid !== totals.tongThanhToan) {
    throw new BusinessError(
      400,
      'SAI_SO_TIEN_THANH_TOAN',
      `Tổng thanh toán ${paid} ≠ khách cần trả ${totals.tongThanhToan}`,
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
    kenhBan: 'TAI_QUAY',
    maKhachHang: null,
    maNguoiBan: ctx.maNguoiDung,
    thoiDiemBan: ctx.now,
    ngayNghiepVu: ctx.today,
    chiTiet: lines.map((l, i) => {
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
        khuyenMai: [],
        giamGiaHoaDonPhanBo: r.giamGiaHoaDonPhanBo,
        thanhTien: r.thanhTien,
        giaVonDonVi: stock.get(l.sp.maSKU)?.giaVonBinhQuan ?? 0,
        lo: ll.alloc,
      }
    }),
    tongTienHang: totals.tongTienHang,
    giamGiaHoaDon: input.giamGiaHoaDon,
    khuyenMaiHoaDon: [],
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
    banOffline: false,
    idempotencyKey: input.idempotencyKey,
    ghiChu: input.ghiChu?.trim() || null,
    thoiDiemTao: ctx.now,
  }
  tx.put('Hoa_don', doc)
  postMovements(
    tx,
    ctx,
    mergeByLot(
      doc.chiTiet.flatMap((l) =>
        l.lo.map((x) => ({ maSKU: l.maSKU, maLoHang: x.maLoHang, soLuong: x.soLuongQuyDoi })),
      ),
    ).map((m): StockMovement => ({
      maSKU: m.maSKU,
      maLoHang: m.maLoHang,
      soLuongThayDoi: `-${m.soLuong}`,
      loaiGiaoDich: 'BAN_HANG',
      maChungTu: ma,
    })),
  )
  for (const t of doc.thanhToan) {
    addCashbook(tx, ctx, {
      loaiPhieu: 'THU',
      nhomThuChi: 'BAN_HANG',
      phuongThuc: t.phuongThuc,
      soTien: t.soTien,
      maChungTuLienQuan: ma,
      maCa: ca.maCa,
      ghiChu: null,
    })
  }
  if (cash) adjustShiftCash(tx, ca.maCa, cash, 0)
  return { doc, trung: false }
}

/** Hủy hóa đơn: bút toán đảo HUY_HOA_DON đúng các lô đã trừ, phiếu thu → DA_HUY, trả lại tiền mặt từ ca đang mở. */
export function cancelHoaDon(tx: Tx, ctx: ServiceContext, maHoaDon: string, lyDo: string): HoaDonRecord {
  const doc = tx.all('Hoa_don').find((h) => h.maHoaDon === maHoaDon)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_HOA_DON', `Không tìm thấy hóa đơn ${maHoaDon}`)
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
    mergeByLot(
      doc.chiTiet.flatMap((l) =>
        l.lo.map((x) => ({ maSKU: l.maSKU, maLoHang: x.maLoHang, soLuong: x.soLuongQuyDoi })),
      ),
    ).map((m): StockMovement => ({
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
      for (const x of l.lo) cur.lo.set(x.maLoHang, addDecimal(cur.lo.get(x.maLoHang) ?? '0', x.soLuongQuyDoi))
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
    let need = mulDecimal(normalizeDecimal(d.soLuong), goc.heSoQuyDoi)
    const lo: DongLo[] = []
    for (const x of [...goc.lo].reverse()) {
      if (!isPositiveDecimal(need)) break
      const room = subDecimal(x.soLuongQuyDoi, prev.lo.get(x.maLoHang) ?? '0')
      if (!isPositiveDecimal(room)) continue
      const take = minDecimal(room, need)
      lo.push({ maLoHang: x.maLoHang, soLuongQuyDoi: take })
      need = subDecimal(need, take)
    }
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
  const restock = mergeByLot(
    built
      .filter((l) => l.nhapLaiKho)
      .flatMap((l) => l.lo.map((x) => ({ maSKU: l.maSKU, maLoHang: x.maLoHang, soLuong: x.soLuongQuyDoi }))),
  )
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
      ghiChu: `Hoàn tiền hóa đơn ${hd.maHoaDon}`,
    })
    if (input.phuongThucHoan === 'TIEN_MAT') adjustShiftCash(tx, ca.maCa, 0, tongTienHoan)
  }
  audit(tx, ctx, {
    hanhDong: 'TRA_HANG',
    collection: 'Tra_hang',
    ma,
    sau: { maHoaDonGoc: hd.maHoaDon, tongTienHoan },
  })
  return { doc, trung: false }
}
