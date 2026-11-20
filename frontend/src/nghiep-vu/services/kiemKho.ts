/**
 * Kiểm kho theo lô (DATA_MODEL §6, CLAUDE.md §8.4): phiếu tạm → cân bằng kho.
 * - Phiếu tạm được để trống số đếm (DMC-01); cân bằng thì mọi dòng phải có số đếm.
 * - Cân bằng: tính lại tồn hệ thống TẠI LÚC CÂN BẰNG, dòng có chênh lệch ≠ 0 sinh bút toán KIEM_KHO (±).
 * - Đếm vượt số đã nhập của lô (bất biến B-04 giữ nguyên): phần vượt thành LÔ MỚI qua phiếu nhập loại
 *   KIEM_KE_THUA sinh trong cùng giao dịch (DMC-02, chủ dự án chốt 15/11/2026) — lô mới cùng NSX/HSD với lô
 *   được đếm, giá nhập = giá vốn bình quân lúc cân bằng (giá vốn không đổi), không NCC, không tiền/công nợ.
 * Chặn: số đếm âm, sai quy tắc số lẻ của đơn vị.
 */
import {
  compareDecimal,
  isDecimalString,
  isPositiveDecimal,
  isZeroDecimal,
  minDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from '../../domain/decimal.ts'
import { lineAmount } from '../../domain/money.ts'
import { movingAverageCost } from '../../domain/purchase.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { CollectionName, LoHangRecord, PhieuKiemKhoRecord, PhieuNhapRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter } from './core.ts'
import { INVENTORY_COLLECTIONS, type StockMovement, nextLotCode, postMovements } from './inventory.ts'

export const KIEM_KHO_COLLECTIONS: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'Phieu_kiem_kho',
  'Phieu_nhap',
  'San_pham',
  'Don_vi_tinh',
  'Audit_log',
]

export interface KiemKhoInput {
  /** tonThucTe = null: chưa đếm (chỉ khi lưu phiếu tạm). */
  chiTiet: Array<{ maSKU: string; maLoHang: string; tonThucTe: string | null }>
  ghiChu: string | null
  /** true = cân bằng kho ngay; false = lưu phiếu tạm. */
  canBang: boolean
}

type Line = PhieuKiemKhoRecord['chiTiet'][number]
const MAX_DONG = 2000

function buildLines(tx: Tx, ctx: ServiceContext, input: KiemKhoInput): Line[] {
  if (!input.chiTiet.length) throw invalid('Phiếu kiểm kho cần ít nhất 1 dòng')
  if (input.chiTiet.length > MAX_DONG) throw invalid(`Tối đa ${MAX_DONG} dòng mỗi phiếu`)
  const errors: Record<string, string> = {}
  const seen = new Set<string>()
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const lots = new Map(tx.all('Lo_hang').map((l) => [l.maLoHang, l]))
  const stock = new Map(
    tx
      .all('Ton_kho')
      .filter((t) => t.maCuaHang === ctx.maCuaHang)
      .map((t) => [t.maSKU, t]),
  )
  const lines = input.chiTiet.map((d, i): Line | null => {
    const key = `chiTiet.${i}.tonThucTe`
    const lot = lots.get(d.maLoHang)
    const sp = products.get(d.maSKU)
    if (!lot || !sp || lot.maSKU !== d.maSKU) {
      errors[key] = `Lô ${d.maLoHang} không thuộc hàng ${d.maSKU}`
      return null
    }
    if (seen.has(d.maLoHang)) errors[key] = `Lô ${d.maLoHang} bị lặp`
    seen.add(d.maLoHang)
    const unit = units.get(sp.maDonVi)
    if (d.tonThucTe === null) {
      if (input.canBang) errors[key] = 'Chưa đếm — nhập số đếm trước khi cân bằng kho'
    } else if (!isDecimalString(d.tonThucTe) || compareDecimal(d.tonThucTe, '0') < 0)
      errors[key] = 'Nhập số đếm thực tế ≥ 0'
    else if (unit && !isQuantityValidForUnit(d.tonThucTe, unit)) {
      errors[key] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    }
    if (errors[key]) return null
    const giaVon = stock.get(d.maSKU)?.giaVonBinhQuan ?? lot.giaNhap
    const tonThucTe = d.tonThucTe === null ? null : normalizeDecimal(d.tonThucTe)
    const chenhLech = tonThucTe === null ? null : subDecimal(tonThucTe, lot.soLuongTon)
    return {
      maSKU: d.maSKU,
      maLoHang: d.maLoHang,
      tonHeThong: lot.soLuongTon,
      tonThucTe,
      chenhLech,
      giaVonDonVi: giaVon,
      giaTriChenhLech: chenhLech === null ? null : lineAmount(chenhLech, giaVon),
      maLoHangThua: null,
    }
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} dòng chưa hợp lệ`, { truongLoi: errors })
  return lines as Line[]
}

function totals(lines: readonly Line[]) {
  const diffs = lines.flatMap((l) => (l.chenhLech === null ? [] : [l.chenhLech]))
  return {
    tongChenhLechTang: sumDecimal(diffs.filter((x) => compareDecimal(x, '0') > 0)),
    tongChenhLechGiam: sumDecimal(
      diffs.filter((x) => compareDecimal(x, '0') < 0).map((x) => subDecimal('0', x)),
    ),
    tongGiaTriChenhLech: lines.reduce((s, l) => s + (l.giaTriChenhLech ?? 0), 0),
  }
}

/**
 * Cân bằng: lô được đếm điều chỉnh tới min(số đếm, số đã nhập của lô); phần vượt số đã nhập → lô mới qua
 * phiếu nhập KIEM_KE_THUA (bút toán KIEM_KHO, chứng từ = phiếu nhập đó). Trả phiếu kiểm kho đã gắn lô thừa.
 */
function balance(tx: Tx, ctx: ServiceContext, doc: PhieuKiemKhoRecord): PhieuKiemKhoRecord {
  const lots = new Map(tx.all('Lo_hang').map((l) => [l.maLoHang, l]))
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const movements: StockMovement[] = []
  const extras: Array<{ index: number; source: LoHangRecord; qty: string }> = []
  doc.chiTiet.forEach((l, index) => {
    const lot = lots.get(l.maLoHang) as LoHangRecord
    const counted = l.tonThucTe as string
    const toLot = subDecimal(minDecimal(counted, lot.soLuongNhap), l.tonHeThong)
    if (!isZeroDecimal(toLot))
      movements.push({
        maSKU: l.maSKU,
        maLoHang: l.maLoHang,
        soLuongThayDoi: toLot,
        loaiGiaoDich: 'KIEM_KHO',
        maChungTu: doc.maPhieuKiemKho,
      })
    const over = subDecimal(counted, lot.soLuongNhap)
    if (isPositiveDecimal(over)) extras.push({ index, source: lot, qty: over })
  })
  if (!extras.length) {
    postMovements(tx, ctx, movements)
    return doc
  }

  // Phiếu nhập kiểm kê thừa: 1 dòng / lô vượt, lô mới tồn 0 (postMovements cộng tồn, kiểm B-03/B-04)
  const { ma: maPhieuNhap } = nextCounter(tx, 'PN')
  const chiTiet: PhieuNhapRecord['chiTiet'] = []
  const created = extras.map(({ source, qty, index }, i) => {
    const line = doc.chiTiet[index] as Line
    const giaNhap = line.giaVonDonVi
    const lot: LoHangRecord = {
      _id: newObjectId(new Date(ctx.now)),
      maLoHang: nextLotCode(tx, ctx),
      maSKU: source.maSKU,
      maCuaHang: ctx.maCuaHang,
      maNhaCungCap: null,
      ngayNhap: ctx.now,
      ngaySanXuat: source.ngaySanXuat,
      hanSuDung: source.hanSuDung,
      soLuongNhap: qty,
      soLuongTon: '0',
      giaNhap,
      trangThai: 'HOAT_DONG',
      loaiDuLieu: 'THAT',
      soLoNhaSanXuat: source.soLoNhaSanXuat,
      soLuongNhapGoc: null,
      maChungTuNhap: maPhieuNhap,
      ghiChu: `Kiểm kê thừa so với lô ${source.maLoHang} (phiếu ${doc.maPhieuKiemKho})`,
    }
    tx.put('Lo_hang', lot)
    chiTiet.push({
      dong: i + 1,
      maSKU: source.maSKU,
      maDonVi: products.get(source.maSKU)?.maDonVi ?? '',
      heSoQuyDoi: '1',
      soLuong: qty,
      soLuongQuyDoi: qty,
      donGia: giaNhap,
      giamGia: 0,
      thanhTien: lineAmount(qty, giaNhap),
      maLoHang: lot.maLoHang,
      ngaySanXuat: source.ngaySanXuat,
      hanSuDung: source.hanSuDung,
      soLoNhaSanXuat: source.soLoNhaSanXuat,
    })
    return { index, lot }
  })
  const tong = chiTiet.reduce((s, l) => s + l.thanhTien, 0)
  const pn: PhieuNhapRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieuNhap,
    maCuaHang: ctx.maCuaHang,
    loaiPhieu: 'KIEM_KE_THUA',
    maNhaCungCap: null,
    maPhieuKiemKho: doc.maPhieuKiemKho,
    maDatHangNhap: null,
    trangThai: 'HOAN_THANH',
    thoiDiemNhap: ctx.now,
    ngayNghiepVu: ctx.today,
    chiTiet,
    tongTienHang: tong,
    giamGiaPhieu: 0,
    chiPhiNhap: 0,
    tongCong: tong,
    daTra: 0,
    conNo: 0,
    ghiNhanCongNo: false,
    ghiChu: `Hàng kiểm kho đếm thừa so với số đã nhập của lô — phiếu ${doc.maPhieuKiemKho}`,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
    thoiDiemHuy: null,
    lyDoHuy: null,
  }
  tx.put('Phieu_nhap', pn)
  // Giá vốn BQ: nhập ở đúng giá BQ nên không đổi; SKU chưa có BQ thì nhận giá này
  for (const { lot } of created) {
    const row = tx.all('Ton_kho').find((t) => t.maSKU === lot.maSKU && t.maCuaHang === ctx.maCuaHang)
    if (row && row.giaVonBinhQuan === null) {
      tx.put('Ton_kho', {
        ...edit(row),
        giaVonBinhQuan: movingAverageCost(
          row.soLuongTon,
          null,
          lot.soLuongNhap,
          lineAmount(lot.soLuongNhap, lot.giaNhap),
        ),
      })
    }
    movements.push({
      maSKU: lot.maSKU,
      maLoHang: lot.maLoHang,
      soLuongThayDoi: lot.soLuongNhap,
      loaiGiaoDich: 'KIEM_KHO',
      maChungTu: maPhieuNhap,
      giaVonDonVi: lot.giaNhap,
    })
  }
  postMovements(tx, ctx, movements)
  audit(tx, ctx, {
    hanhDong: 'NHAP_KIEM_KE_THUA',
    collection: 'Phieu_nhap',
    ma: maPhieuNhap,
    sau: { maPhieuKiemKho: doc.maPhieuKiemKho, soLo: created.length, tongCong: tong },
  })
  const byIndex = new Map(created.map((c) => [c.index, c.lot.maLoHang]))
  return {
    ...doc,
    maPhieuNhapThua: maPhieuNhap,
    chiTiet: doc.chiTiet.map((l, i) => ({ ...l, maLoHangThua: byIndex.get(i) ?? null })),
  }
}

export function createKiemKho(tx: Tx, ctx: ServiceContext, input: KiemKhoInput): PhieuKiemKhoRecord {
  const chiTiet = buildLines(tx, ctx, input)
  const { ma } = nextCounter(tx, 'KK')
  let doc: PhieuKiemKhoRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieuKiemKho: ma,
    maCuaHang: ctx.maCuaHang,
    trangThai: input.canBang ? 'DA_CAN_BANG' : 'PHIEU_TAM',
    chiTiet,
    ...totals(chiTiet),
    maPhieuNhapThua: null,
    ngayNghiepVu: ctx.today,
    thoiDiemCanBang: input.canBang ? ctx.now : null,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
  }
  if (input.canBang) doc = balance(tx, ctx, doc)
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, {
    hanhDong: input.canBang ? 'CAN_BANG_KHO' : 'TAO_PHIEU_KIEM_KHO',
    collection: 'Phieu_kiem_kho',
    ma,
    sau: {
      soDong: chiTiet.length,
      tongGiaTriChenhLech: doc.tongGiaTriChenhLech,
      maPhieuNhapThua: doc.maPhieuNhapThua,
    },
  })
  return doc
}

function draftOf(tx: Tx, ma: string): PhieuKiemKhoRecord {
  const doc = tx.all('Phieu_kiem_kho').find((p) => p.maPhieuKiemKho === ma)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${ma}`)
  if (doc.trangThai !== 'PHIEU_TAM') {
    throw new BusinessError(
      409,
      'PHIEU_DA_CHOT',
      `Phiếu ${ma} đã ${doc.trangThai === 'DA_CAN_BANG' ? 'cân bằng' : 'hủy'}, không sửa được`,
    )
  }
  return doc
}

/** Sửa phiếu tạm (và có thể cân bằng luôn). Tồn hệ thống được tính lại tại lúc lưu/cân bằng. */
export function updateKiemKho(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  input: KiemKhoInput,
): PhieuKiemKhoRecord {
  const current = draftOf(tx, ma)
  const chiTiet = buildLines(tx, ctx, input)
  let doc: PhieuKiemKhoRecord = {
    ...current,
    trangThai: input.canBang ? 'DA_CAN_BANG' : 'PHIEU_TAM',
    chiTiet,
    ...totals(chiTiet),
    maPhieuNhapThua: null,
    ngayNghiepVu: input.canBang ? ctx.today : current.ngayNghiepVu,
    thoiDiemCanBang: input.canBang ? ctx.now : null,
    ghiChu: input.ghiChu?.trim() || null,
  }
  if (input.canBang) doc = balance(tx, ctx, doc)
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, {
    hanhDong: input.canBang ? 'CAN_BANG_KHO' : 'SUA_PHIEU_KIEM_KHO',
    collection: 'Phieu_kiem_kho',
    ma,
    sau: {
      soDong: chiTiet.length,
      tongGiaTriChenhLech: doc.tongGiaTriChenhLech,
      maPhieuNhapThua: doc.maPhieuNhapThua,
    },
  })
  return doc
}

export function cancelKiemKho(tx: Tx, ctx: ServiceContext, ma: string): PhieuKiemKhoRecord {
  const doc = { ...draftOf(tx, ma), trangThai: 'DA_HUY' as const }
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, { hanhDong: 'HUY_PHIEU_KIEM_KHO', collection: 'Phieu_kiem_kho', ma })
  return doc
}
