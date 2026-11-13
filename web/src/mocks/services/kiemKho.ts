/**
 * Kiểm kho theo lô (DATA_MODEL §6, CLAUDE.md §8.4): phiếu tạm → cân bằng kho.
 * Cân bằng: tính lại tồn hệ thống TẠI LÚC CÂN BẰNG, dòng có chênh lệch ≠ 0 sinh bút toán KIEM_KHO (±).
 * Chặn: số đếm âm, sai quy tắc số lẻ của đơn vị, vượt lượng đã nhập của lô (bất biến B-04).
 */
import {
  compareDecimal,
  isDecimalString,
  isZeroDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from '../../domain/decimal.ts'
import { lineAmount } from '../../domain/money.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { CollectionName, PhieuKiemKhoRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { INVENTORY_COLLECTIONS, postMovements } from './inventory.ts'

export const KIEM_KHO_COLLECTIONS: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'Phieu_kiem_kho',
  'San_pham',
  'Don_vi_tinh',
  'Audit_log',
]

export interface KiemKhoInput {
  chiTiet: Array<{ maSKU: string; maLoHang: string; tonThucTe: string }>
  ghiChu: string | null
  /** true = cân bằng kho ngay; false = lưu phiếu tạm. */
  canBang: boolean
}

const MAX_DONG = 2000

function buildLines(tx: Tx, ctx: ServiceContext, input: KiemKhoInput): PhieuKiemKhoRecord['chiTiet'] {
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
  const lines = input.chiTiet.map((d, i): PhieuKiemKhoRecord['chiTiet'][number] | null => {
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
    if (!isDecimalString(d.tonThucTe) || compareDecimal(d.tonThucTe, '0') < 0)
      errors[key] = 'Nhập số đếm thực tế ≥ 0'
    else if (unit && !isQuantityValidForUnit(d.tonThucTe, unit)) {
      errors[key] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    } else if (compareDecimal(d.tonThucTe, lot.soLuongNhap) > 0) {
      errors[key] = `Vượt số đã nhập của lô (${lot.soLuongNhap}) — hàng thừa không rõ lô cần lập phiếu nhập`
    }
    if (errors[key]) return null
    const tonThucTe = normalizeDecimal(d.tonThucTe)
    const chenhLech = subDecimal(tonThucTe, lot.soLuongTon)
    const giaVon = stock.get(d.maSKU)?.giaVonBinhQuan ?? lot.giaNhap
    return {
      maSKU: d.maSKU,
      maLoHang: d.maLoHang,
      tonHeThong: lot.soLuongTon,
      tonThucTe,
      chenhLech,
      giaVonDonVi: giaVon,
      giaTriChenhLech: lineAmount(chenhLech, giaVon),
    }
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} dòng chưa hợp lệ`, { truongLoi: errors })
  return lines as PhieuKiemKhoRecord['chiTiet']
}

function totals(lines: PhieuKiemKhoRecord['chiTiet']) {
  const up = lines.filter((l) => compareDecimal(l.chenhLech, '0') > 0).map((l) => l.chenhLech)
  const down = lines
    .filter((l) => compareDecimal(l.chenhLech, '0') < 0)
    .map((l) => subDecimal('0', l.chenhLech))
  return {
    tongChenhLechTang: sumDecimal(up),
    tongChenhLechGiam: sumDecimal(down),
    tongGiaTriChenhLech: lines.reduce((s, l) => s + l.giaTriChenhLech, 0),
  }
}

function balance(tx: Tx, ctx: ServiceContext, doc: PhieuKiemKhoRecord): void {
  postMovements(
    tx,
    ctx,
    doc.chiTiet
      .filter((l) => !isZeroDecimal(l.chenhLech))
      .map((l) => ({
        maSKU: l.maSKU,
        maLoHang: l.maLoHang,
        soLuongThayDoi: l.chenhLech,
        loaiGiaoDich: 'KIEM_KHO' as const,
        maChungTu: doc.maPhieuKiemKho,
      })),
  )
}

export function createKiemKho(tx: Tx, ctx: ServiceContext, input: KiemKhoInput): PhieuKiemKhoRecord {
  const chiTiet = buildLines(tx, ctx, input)
  const { ma } = nextCounter(tx, 'KK')
  const doc: PhieuKiemKhoRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieuKiemKho: ma,
    maCuaHang: ctx.maCuaHang,
    trangThai: input.canBang ? 'DA_CAN_BANG' : 'PHIEU_TAM',
    chiTiet,
    ...totals(chiTiet),
    ngayNghiepVu: ctx.today,
    thoiDiemCanBang: input.canBang ? ctx.now : null,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
  }
  if (input.canBang) balance(tx, ctx, doc)
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, {
    hanhDong: input.canBang ? 'CAN_BANG_KHO' : 'TAO_PHIEU_KIEM_KHO',
    collection: 'Phieu_kiem_kho',
    ma,
    sau: { soDong: chiTiet.length, tongGiaTriChenhLech: doc.tongGiaTriChenhLech },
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
  const doc: PhieuKiemKhoRecord = {
    ...current,
    trangThai: input.canBang ? 'DA_CAN_BANG' : 'PHIEU_TAM',
    chiTiet,
    ...totals(chiTiet),
    ngayNghiepVu: input.canBang ? ctx.today : current.ngayNghiepVu,
    thoiDiemCanBang: input.canBang ? ctx.now : null,
    ghiChu: input.ghiChu?.trim() || null,
  }
  if (input.canBang) balance(tx, ctx, doc)
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, {
    hanhDong: input.canBang ? 'CAN_BANG_KHO' : 'SUA_PHIEU_KIEM_KHO',
    collection: 'Phieu_kiem_kho',
    ma,
    sau: { soDong: chiTiet.length, tongGiaTriChenhLech: doc.tongGiaTriChenhLech },
  })
  return doc
}

export function cancelKiemKho(tx: Tx, ctx: ServiceContext, ma: string): PhieuKiemKhoRecord {
  const doc = { ...draftOf(tx, ma), trangThai: 'DA_HUY' as const }
  tx.put('Phieu_kiem_kho', doc)
  audit(tx, ctx, { hanhDong: 'HUY_PHIEU_KIEM_KHO', collection: 'Phieu_kiem_kho', ma })
  return doc
}
