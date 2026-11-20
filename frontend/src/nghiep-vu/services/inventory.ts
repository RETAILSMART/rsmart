/**
 * Ghi sổ kho — điểm DUY NHẤT làm thay đổi tồn kho (CLAUDE.md INV-07, DATA_MODEL §6):
 * mỗi biến động lô ⇒ cập nhật Lo_hang + Ton_kho + thêm 1 bút toán The_kho (thuTu từ Bo_dem THE_KHO,
 * tonSauGiaoDich = tồn lũy kế của SKU), rồi mở/đóng Su_kien_het_hang theo tồn bán được. Tất cả trong 1 giao dịch.
 */
import type { LoaiGiaoDichKho } from '../../api/types.ts'
import { addDecimal, compareDecimal, isZeroDecimal, sumDecimal } from '../../domain/decimal.ts'
import { expiredQuantity, sellableQuantity } from '../../domain/fefo.ts'
import { lineAmount } from '../../domain/money.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { LoHangRecord, SuKienHetHangRecord, TonKhoRecord } from '../records.ts'
import { BusinessError, type ServiceContext, edit, nextCounter } from './core.ts'

export interface StockMovement {
  maSKU: string
  maLoHang: string
  /** + nhập / − xuất (đơn vị cơ bản), khác 0. */
  soLuongThayDoi: string
  loaiGiaoDich: LoaiGiaoDichKho
  maChungTu: string
  /** Giá vốn / đơn vị cơ bản ghi vào thẻ kho; vắng = giá vốn BQ hiện tại (nhập hàng truyền giá nhập thực của lô). */
  giaVonDonVi?: number
}

export const INVENTORY_COLLECTIONS = [
  'Lo_hang',
  'Ton_kho',
  'The_kho',
  'Bo_dem',
  'Su_kien_het_hang',
  'Cau_hinh',
] as const

/** Mã lô mới LH{YYYYMM}_{4 số} theo tháng nghiệp vụ (bộ đếm riêng mỗi tháng, tạo khi cần). */
export function nextLotCode(tx: Tx, ctx: ServiceContext): string {
  const id = `LH${ctx.today.slice(0, 4)}${ctx.today.slice(5, 7)}`
  if (!tx.all('Bo_dem').some((c) => c._id === id)) {
    tx.put('Bo_dem', {
      _id: id,
      giaTri: 0,
      doDai: 4,
      moTa: `Lô hàng tháng ${ctx.today.slice(5, 7)}/${ctx.today.slice(0, 4)}`,
    })
  }
  return nextCounter(tx, id).ma.replace(id, `${id}_`)
}

export function postMovements(tx: Tx, ctx: ServiceContext, movements: readonly StockMovement[]): void {
  const lots = new Map<string, LoHangRecord>()
  const stock = new Map<string, TonKhoRecord>()
  const lotOf = (ma: string) => {
    let lot = lots.get(ma)
    if (!lot) {
      const found = tx.all('Lo_hang').find((l) => l.maLoHang === ma)
      if (!found) throw new BusinessError(404, 'KHONG_TIM_THAY_LO', `Không tìm thấy lô ${ma}`)
      lots.set(ma, (lot = edit(found)))
    }
    return lot
  }
  const stockOf = (maSKU: string) => {
    let row = stock.get(maSKU)
    if (!row) {
      const found = tx.all('Ton_kho').find((t) => t.maSKU === maSKU && t.maCuaHang === ctx.maCuaHang)
      if (!found) throw new Error(`Thiếu Ton_kho của ${maSKU}`)
      stock.set(maSKU, (row = edit(found)))
    }
    return row
  }

  const seen = new Set<string>()
  for (const m of movements) {
    if (isZeroDecimal(m.soLuongThayDoi)) throw new Error('Biến động kho phải khác 0')
    // Unique index The_kho (maChungTu, maSKU, maLoHang, loaiGiaoDich): mỗi lô 1 bút toán / chứng từ — người gọi phải gộp
    const key = `${m.loaiGiaoDich}:${m.maChungTu}:${m.maLoHang}`
    if (seen.has(key)) throw new Error(`Bút toán trùng ${key} — gộp số lượng theo lô trước khi ghi sổ`)
    seen.add(key)
    const lot = lotOf(m.maLoHang)
    if (lot.maSKU !== m.maSKU)
      throw new BusinessError(400, 'LO_KHONG_THUOC_SAN_PHAM', `Lô ${m.maLoHang} không thuộc ${m.maSKU}`)
    const newLot = addDecimal(lot.soLuongTon, m.soLuongThayDoi)
    if (compareDecimal(newLot, '0') < 0) {
      throw new BusinessError(
        409,
        'TON_KHO_KHONG_DU',
        `Lô ${m.maLoHang} chỉ còn ${lot.soLuongTon}, không đủ để xuất`,
      )
    }
    if (compareDecimal(newLot, lot.soLuongNhap) > 0) {
      // Bất biến B-04: tồn lô không vượt lượng đã nhập vào lô
      throw new BusinessError(
        409,
        'VUOT_SO_LUONG_NHAP_CUA_LO',
        `Lô ${m.maLoHang} sẽ có ${newLot}, vượt số đã nhập ${lot.soLuongNhap}`,
      )
    }
    lot.soLuongTon = newLot
    const row = stockOf(m.maSKU)
    row.soLuongTon = addDecimal(row.soLuongTon, m.soLuongThayDoi)
    row.ngayCapNhat = ctx.now
    const giaVon = m.giaVonDonVi ?? row.giaVonBinhQuan ?? lot.giaNhap
    const { so } = nextCounter(tx, 'THE_KHO')
    tx.put('The_kho', {
      _id: newObjectId(new Date(ctx.now)),
      maCuaHang: ctx.maCuaHang,
      maSKU: m.maSKU,
      maLoHang: m.maLoHang,
      loaiGiaoDich: m.loaiGiaoDich,
      maChungTu: m.maChungTu,
      soLuongThayDoi: m.soLuongThayDoi,
      tonSauGiaoDich: row.soLuongTon,
      giaVonDonVi: giaVon,
      giaTriThayDoi: lineAmount(m.soLuongThayDoi, giaVon),
      thoiDiem: ctx.now,
      ngayNghiepVu: ctx.today,
      thuTu: so,
      nguoiThucHien: ctx.maNguoiDung,
      idempotencyKey: `${m.loaiGiaoDich}:${m.maChungTu}:${m.maLoHang}`,
    })
  }
  for (const lot of lots.values()) tx.put('Lo_hang', lot)
  for (const row of stock.values()) {
    // Bất biến B-03: Ton_kho = Σ tồn lô
    const sum = sumDecimal(
      tx
        .all('Lo_hang')
        .filter((l) => l.maSKU === row.maSKU)
        .map((l) => lots.get(l.maLoHang)?.soLuongTon ?? l.soLuongTon),
    )
    if (compareDecimal(sum, row.soLuongTon) !== 0)
      throw new Error(`Lệch tồn ${row.maSKU}: Ton_kho ${row.soLuongTon} ≠ Σ lô ${sum}`)
    tx.put('Ton_kho', row)
  }
  updateStockoutEvents(tx, ctx, [...stock.keys()])
}

/** Mở sự kiện hết hàng khi không còn hàng bán được; đóng khi có hàng lại (dữ liệu cầu bị kiểm duyệt cho AI-01). */
export function updateStockoutEvents(tx: Tx, ctx: ServiceContext, skus: readonly string[]): void {
  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  const rules = { soNgayNgungBanTruocHSD: cfg?.tonKho.soNgayNgungBanTruocHSD ?? 0 }
  for (const maSKU of skus) {
    const lots = tx.all('Lo_hang').filter((l) => l.maSKU === maSKU)
    const sellable = sellableQuantity(lots, ctx.today, rules)
    const open = tx
      .all('Su_kien_het_hang')
      .find((e) => e.maSKU === maSKU && e.maCuaHang === ctx.maCuaHang && e.ketThuc === null)
    if (isZeroDecimal(sellable) && !open) {
      const expired = expiredQuantity(lots, ctx.today, rules)
      const locked = lots.some((l) => l.trangThai === 'TAM_KHOA' && !isZeroDecimal(l.soLuongTon))
      const nguyenNhan: SuKienHetHangRecord['nguyenNhan'] = !isZeroDecimal(expired)
        ? 'CHI_CON_HANG_HET_HAN'
        : locked
          ? 'CHI_CON_HANG_TAM_KHOA'
          : 'HET_HANG'
      tx.put('Su_kien_het_hang', {
        _id: newObjectId(new Date(ctx.now)),
        maCuaHang: ctx.maCuaHang,
        maSKU,
        batDau: ctx.now,
        ketThuc: null,
        nguyenNhan,
        ghiChu: null,
      })
    } else if (!isZeroDecimal(sellable) && open) {
      tx.put('Su_kien_het_hang', { ...open, ketThuc: ctx.now })
    }
  }
}
