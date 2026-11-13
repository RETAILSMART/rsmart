/**
 * Xuất hủy theo lô (DATA_MODEL §6, CLAUDE.md §8.5). Mỗi phiếu một lý do (schema Phieu_xuat_huy).
 * HET_HAN + HONG là chỉ số hàng hủy (waste) — KPI để đánh giá AI-03/AI-04, nên lý do phải đúng sự thật:
 * lý do "Hết hạn" chỉ nhận lô đã hết hạn tại ngày hoàn thành.
 */
import { compareDecimal, isDecimalString, normalizeDecimal } from '../../domain/decimal.ts'
import { isLotExpired } from '../../domain/fefo.ts'
import { lineAmount } from '../../domain/money.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { CollectionName, PhieuXuatHuyRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { INVENTORY_COLLECTIONS, postMovements } from './inventory.ts'

export const XUAT_HUY_COLLECTIONS: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'Phieu_xuat_huy',
  'San_pham',
  'Don_vi_tinh',
  'Audit_log',
]

export const LY_DO_XUAT_HUY = ['HET_HAN', 'HONG', 'MAT', 'KHAC'] as const

export interface XuatHuyInput {
  lyDo: PhieuXuatHuyRecord['lyDo']
  chiTiet: Array<{ maSKU: string; maLoHang: string; soLuongQuyDoi: string }>
  ghiChu: string | null
  /** true = hoàn thành (trừ kho ngay); false = lưu phiếu tạm. */
  hoanThanh: boolean
}

const MAX_DONG = 1000

function buildLines(tx: Tx, ctx: ServiceContext, input: XuatHuyInput): PhieuXuatHuyRecord['chiTiet'] {
  if (!LY_DO_XUAT_HUY.includes(input.lyDo)) throw invalid('Chọn lý do xuất hủy')
  if (!input.chiTiet.length) throw invalid('Phiếu xuất hủy cần ít nhất 1 dòng')
  if (input.chiTiet.length > MAX_DONG) throw invalid(`Tối đa ${MAX_DONG} dòng mỗi phiếu`)
  if (input.lyDo === 'KHAC' && !input.ghiChu?.trim()) {
    throw invalid('Lý do "Khác" cần ghi chú cụ thể', { truongLoi: { ghiChu: 'Ghi rõ lý do' } })
  }
  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  const rules = { soNgayNgungBanTruocHSD: cfg?.tonKho.soNgayNgungBanTruocHSD ?? 0 }
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const lots = new Map(tx.all('Lo_hang').map((l) => [l.maLoHang, l]))
  const stock = new Map(
    tx
      .all('Ton_kho')
      .filter((t) => t.maCuaHang === ctx.maCuaHang)
      .map((t) => [t.maSKU, t]),
  )
  const errors: Record<string, string> = {}
  const seen = new Set<string>()
  const lines = input.chiTiet.map((d, i) => {
    const key = `chiTiet.${i}.soLuongQuyDoi`
    const lot = lots.get(d.maLoHang)
    const sp = products.get(d.maSKU)
    if (!lot || !sp || lot.maSKU !== d.maSKU) {
      errors[key] = `Lô ${d.maLoHang} không thuộc hàng ${d.maSKU}`
      return null
    }
    if (seen.has(d.maLoHang)) errors[key] = `Lô ${d.maLoHang} bị lặp`
    seen.add(d.maLoHang)
    const unit = units.get(sp.maDonVi)
    if (!isDecimalString(d.soLuongQuyDoi) || compareDecimal(d.soLuongQuyDoi, '0') <= 0)
      errors[key] = 'Số lượng hủy phải > 0'
    else if (unit && !isQuantityValidForUnit(d.soLuongQuyDoi, unit)) {
      errors[key] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    } else if (compareDecimal(d.soLuongQuyDoi, lot.soLuongTon) > 0) {
      errors[key] = `Lô chỉ còn ${lot.soLuongTon}`
    } else if (input.lyDo === 'HET_HAN' && !isLotExpired(lot, ctx.today, rules)) {
      errors[key] =
        `Lô ${lot.maLoHang} chưa hết hạn (HSD ${lot.hanSuDung ?? 'không theo dõi'}) — chọn lý do khác`
    }
    if (errors[key]) return null
    const giaVon = stock.get(d.maSKU)?.giaVonBinhQuan ?? lot.giaNhap
    const soLuong = normalizeDecimal(d.soLuongQuyDoi)
    return {
      maSKU: d.maSKU,
      maLoHang: d.maLoHang,
      soLuongQuyDoi: soLuong,
      giaVonDonVi: giaVon,
      giaTri: lineAmount(soLuong, giaVon),
    }
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} dòng chưa hợp lệ`, { truongLoi: errors })
  return lines as PhieuXuatHuyRecord['chiTiet']
}

function complete(tx: Tx, ctx: ServiceContext, doc: PhieuXuatHuyRecord): void {
  postMovements(
    tx,
    ctx,
    doc.chiTiet.map((l) => ({
      maSKU: l.maSKU,
      maLoHang: l.maLoHang,
      soLuongThayDoi: `-${l.soLuongQuyDoi}`,
      loaiGiaoDich: 'XUAT_HUY' as const,
      maChungTu: doc.maPhieuXuatHuy,
    })),
  )
}

export function createXuatHuy(tx: Tx, ctx: ServiceContext, input: XuatHuyInput): PhieuXuatHuyRecord {
  const chiTiet = buildLines(tx, ctx, input)
  const { ma } = nextCounter(tx, 'XH')
  const doc: PhieuXuatHuyRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieuXuatHuy: ma,
    maCuaHang: ctx.maCuaHang,
    lyDo: input.lyDo,
    trangThai: input.hoanThanh ? 'HOAN_THANH' : 'PHIEU_TAM',
    chiTiet,
    tongGiaTri: chiTiet.reduce((s, l) => s + l.giaTri, 0),
    ngayNghiepVu: ctx.today,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
  }
  if (input.hoanThanh) complete(tx, ctx, doc)
  tx.put('Phieu_xuat_huy', doc)
  audit(tx, ctx, {
    hanhDong: input.hoanThanh ? 'XUAT_HUY' : 'TAO_PHIEU_XUAT_HUY',
    collection: 'Phieu_xuat_huy',
    ma,
    sau: { lyDo: doc.lyDo, soDong: chiTiet.length, tongGiaTri: doc.tongGiaTri },
  })
  return doc
}

function draftOf(tx: Tx, ma: string): PhieuXuatHuyRecord {
  const doc = tx.all('Phieu_xuat_huy').find((p) => p.maPhieuXuatHuy === ma)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${ma}`)
  if (doc.trangThai !== 'PHIEU_TAM') {
    throw new BusinessError(
      409,
      'PHIEU_DA_CHOT',
      `Phiếu ${ma} đã ${doc.trangThai === 'HOAN_THANH' ? 'hoàn thành' : 'hủy'}, không sửa được`,
    )
  }
  return doc
}

export function updateXuatHuy(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  input: XuatHuyInput,
): PhieuXuatHuyRecord {
  const current = draftOf(tx, ma)
  const chiTiet = buildLines(tx, ctx, input)
  const doc: PhieuXuatHuyRecord = {
    ...current,
    lyDo: input.lyDo,
    trangThai: input.hoanThanh ? 'HOAN_THANH' : 'PHIEU_TAM',
    chiTiet,
    tongGiaTri: chiTiet.reduce((s, l) => s + l.giaTri, 0),
    ngayNghiepVu: input.hoanThanh ? ctx.today : current.ngayNghiepVu,
    ghiChu: input.ghiChu?.trim() || null,
  }
  if (input.hoanThanh) complete(tx, ctx, doc)
  tx.put('Phieu_xuat_huy', doc)
  audit(tx, ctx, {
    hanhDong: input.hoanThanh ? 'XUAT_HUY' : 'SUA_PHIEU_XUAT_HUY',
    collection: 'Phieu_xuat_huy',
    ma,
    sau: { lyDo: doc.lyDo, soDong: chiTiet.length, tongGiaTri: doc.tongGiaTri },
  })
  return doc
}

export function cancelXuatHuy(tx: Tx, ctx: ServiceContext, ma: string): PhieuXuatHuyRecord {
  const doc = { ...draftOf(tx, ma), trangThai: 'DA_HUY' as const }
  tx.put('Phieu_xuat_huy', doc)
  audit(tx, ctx, { hanhDong: 'HUY_PHIEU_XUAT_HUY', collection: 'Phieu_xuat_huy', ma })
  return doc
}
