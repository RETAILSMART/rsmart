/**
 * Dựng "bản đọc" hàng hóa cho API giả lập: ghép San_pham với nhóm hàng, thương hiệu, đơn vị, tồn kho, lô.
 * Tồn kho có thể bán / hết hạn tính bằng domain/fefo.ts — cùng một logic mà backend thật phải dùng.
 */
import type {
  CauHinh,
  DonViHienThi,
  LoHangChiTiet,
  LocalDate,
  SanPhamChiTiet,
  SanPhamListItem,
} from '../api/types.ts'
import { soBoGhepDuoc } from '../domain/combo.ts'
import { isPositiveDecimal, sumDecimal } from '../domain/decimal.ts'
import { lineAmount } from '../domain/money.ts'
import {
  availableQuantity,
  compareFefo,
  isLotExpired,
  isLotSellable,
  sellableLotsFefo,
} from '../domain/fefo.ts'
import { collection } from './db.ts'
import type { DanhMucRecord, LoHangRecord, SanPhamRecord, TonKhoRecord } from './records.ts'

export interface CatalogContext {
  today: LocalDate
  cauHinh: CauHinh
  sanPham: SanPhamRecord[]
  danhMucBy: Map<string, DanhMucRecord>
  /** maDanhMuc → mọi mã nhóm con (kể cả chính nó). */
  danhMucDescendants: (maDanhMuc: string) => Set<string>
  thuongHieuBy: Map<string, { tenThuongHieu: string }>
  donViBy: Map<string, DonViHienThi>
  tonBy: Map<string, TonKhoRecord>
  lotsBy: Map<string, LoHangRecord[]>
  nccBy: Map<string, string>
}

export async function loadCatalog(today: LocalDate): Promise<CatalogContext> {
  const [cauHinhList, sanPham, danhMuc, thuongHieu, donViTinh, tonKho, loHang, ncc] = await Promise.all([
    collection('Cau_hinh'),
    collection('San_pham'),
    collection('Danh_muc'),
    collection('Thuong_hieu'),
    collection('Don_vi_tinh'),
    collection('Ton_kho'),
    collection('Lo_hang'),
    collection('Nha_cung_cap'),
  ])
  const cauHinh = cauHinhList[0]
  if (!cauHinh) throw new Error('Thiếu Cau_hinh trong dữ liệu demo')
  const children = new Map<string, string[]>()
  for (const d of danhMuc) {
    if (!d.maDanhMucCha) continue
    children.set(d.maDanhMucCha, [...(children.get(d.maDanhMucCha) ?? []), d.maDanhMuc])
  }
  const descendants = (ma: string): Set<string> => {
    const out = new Set<string>([ma])
    const stack = [ma]
    while (stack.length) {
      for (const c of children.get(stack.pop() as string) ?? []) {
        if (!out.has(c)) {
          out.add(c)
          stack.push(c)
        }
      }
    }
    return out
  }
  const lotsBy = new Map<string, LoHangRecord[]>()
  for (const lot of loHang) lotsBy.set(lot.maSKU, [...(lotsBy.get(lot.maSKU) ?? []), lot])
  return {
    today,
    cauHinh,
    sanPham,
    danhMucBy: new Map(danhMuc.map((d) => [d.maDanhMuc, d])),
    danhMucDescendants: descendants,
    thuongHieuBy: new Map(thuongHieu.map((t) => [t.maThuongHieu, t])),
    donViBy: new Map(
      donViTinh.map((d) => [
        d.maDonVi,
        {
          maDonVi: d.maDonVi,
          tenDonVi: d.tenDonVi,
          choPhepSoLe: d.choPhepSoLe,
          soChuSoThapPhan: d.soChuSoThapPhan,
        },
      ]),
    ),
    tonBy: new Map(tonKho.map((t) => [t.maSKU, t])),
    lotsBy,
    nccBy: new Map(ncc.map((n) => [n.maNhaCungCap, n.tenNhaCungCap])),
  }
}

const spCache = new WeakMap<CatalogContext, Map<string, SanPhamRecord>>()
const spBy = (ctx: CatalogContext) => {
  let m = spCache.get(ctx)
  if (!m) spCache.set(ctx, (m = new Map(ctx.sanPham.map((s) => [s.maSKU, s]))))
  return m
}

/** Có thể bán của một hàng thường (đơn vị cơ bản). */
export function coTheBanCua(ctx: CatalogContext, maSKU: string) {
  const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
  return availableQuantity(
    ctx.lotsBy.get(maSKU) ?? [],
    ctx.tonBy.get(maSKU)?.soLuongDaGiuCho ?? '0',
    ctx.today,
    rules,
  )
}

/** Combo (DMC-27): số bộ ghép được, thành phần hiển thị, cảnh báo thành phần ngừng kinh doanh, giá vốn hiện tại. */
function comboView(ctx: CatalogContext, sp: SanPhamRecord) {
  const by = spBy(ctx)
  const unit = (ma: string) => ctx.donViBy.get(ma)?.tenDonVi ?? ma
  const parts = (sp.thanhPhanCombo ?? []).map((c) => {
    const t = by.get(c.maSKU)
    return {
      maSKU: c.maSKU,
      soLuong: c.soLuong,
      tenSanPham: t?.tenSanPham ?? c.maSKU,
      tenDonVi: t ? unit(t.maDonVi) : '',
      soLuongCoTheBan: coTheBanCua(ctx, c.maSKU),
      dangKinhDoanh: !!t?.dangKinhDoanh,
    }
  })
  const ngung = parts.filter((p) => !p.dangKinhDoanh)
  const soBo = soBoGhepDuoc(parts, (m) => parts.find((p) => p.maSKU === m)?.soLuongCoTheBan)
  const giaVon = parts.reduce((s, p) => {
    const t = by.get(p.maSKU)
    return (
      s + lineAmount(p.soLuong, Math.max(t?.giaVonThamKhao ?? 0, ctx.tonBy.get(p.maSKU)?.giaVonBinhQuan ?? 0))
    )
  }, 0)
  return {
    parts,
    soBo: ngung.length ? '0' : soBo,
    canhBao: ngung.length
      ? `Thành phần ngừng kinh doanh: ${ngung.map((p) => p.tenSanPham).join(', ')}`
      : null,
    giaVon,
  }
}

/** Một dòng danh sách hàng hóa. `withCost` = vai trò có quyền GIA_VON_XEM. */
export function toListItem(ctx: CatalogContext, sp: SanPhamRecord, withCost: boolean): SanPhamListItem {
  const { giaVonThamKhao: _cost, donViQuyDoi, ...rest } = sp
  void _cost
  const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
  const lots = ctx.lotsBy.get(sp.maSKU) ?? []
  const ton = ctx.tonBy.get(sp.maSKU)
  const expiredLots = lots.filter((l) => isPositiveDecimal(l.soLuongTon) && isLotExpired(l, ctx.today, rules))
  const dm = ctx.danhMucBy.get(sp.maDanhMuc)
  const unit = (ma: string): DonViHienThi =>
    ctx.donViBy.get(ma) ?? { maDonVi: ma, tenDonVi: ma, choPhepSoLe: false, soChuSoThapPhan: 0 }
  const item: SanPhamListItem = {
    ...rest,
    tenDanhMuc: dm?.tenDanhMuc ?? sp.maDanhMuc,
    tenDanhMucCha: dm?.maDanhMucCha ? (ctx.danhMucBy.get(dm.maDanhMucCha)?.tenDanhMuc ?? null) : null,
    tenThuongHieu: sp.maThuongHieu ? (ctx.thuongHieuBy.get(sp.maThuongHieu)?.tenThuongHieu ?? null) : null,
    donVi: unit(sp.maDonVi),
    donViQuyDoi: donViQuyDoi.map((d) => ({ ...d, tenDonVi: unit(d.maDonVi).tenDonVi })),
    soLuongTon: ton?.soLuongTon ?? '0',
    soLuongCoTheBan: availableQuantity(lots, ton?.soLuongDaGiuCho ?? '0', ctx.today, rules),
    soLuongHetHan: sumDecimal(expiredLots.map((l) => l.soLuongTon)),
    soLoHetHanConTon: expiredLots.length,
    hsdGanNhat: sellableLotsFefo(lots, ctx.today, rules)[0]?.hanSuDung ?? null,
  }
  if (withCost) {
    item.giaVonBinhQuan = ton?.giaVonBinhQuan ?? null
    item.giaVonKiemSanBien = Math.max(sp.giaVonThamKhao, ton?.giaVonBinhQuan ?? 0)
  }
  if (sp.loaiHang === 'COMBO') {
    const c = comboView(ctx, sp)
    Object.assign(item, {
      soLuongTon: c.soBo,
      soLuongCoTheBan: c.soBo,
      soLuongHetHan: '0',
      soLoHetHanConTon: 0,
      hsdGanNhat: null,
      thanhPhanComboChiTiet: c.parts,
      canhBaoCombo: c.canhBao,
    })
    if (withCost) {
      item.giaVonBinhQuan = null
      item.giaVonKiemSanBien = c.giaVon
    }
  }
  return item
}

/** Chi tiết một hàng hóa (GET /san-pham/:maSKU, và phản hồi sau khi thêm/sửa). */
export function toDetail(ctx: CatalogContext, sp: SanPhamRecord, withCost: boolean): SanPhamChiTiet {
  const rules = { soNgayNgungBanTruocHSD: ctx.cauHinh.tonKho.soNgayNgungBanTruocHSD }
  const lots = ctx.lotsBy.get(sp.maSKU) ?? []
  const fefoOrder = new Map(sellableLotsFefo(lots, ctx.today, rules).map((l, i) => [l.maLoHang, i + 1]))
  const ton = ctx.tonBy.get(sp.maSKU)
  const base = toListItem(ctx, sp, withCost)
  const lo: LoHangChiTiet[] = [...lots].sort(compareFefo).map((l) => {
    const row: LoHangChiTiet = {
      maLoHang: l.maLoHang,
      maNhaCungCap: l.maNhaCungCap,
      tenNhaCungCap: l.maNhaCungCap ? (ctx.nccBy.get(l.maNhaCungCap) ?? null) : null,
      ngayNhap: l.ngayNhap,
      ngaySanXuat: l.ngaySanXuat,
      hanSuDung: l.hanSuDung,
      soLuongNhap: l.soLuongNhap,
      soLuongTon: l.soLuongTon,
      trangThai: l.trangThai,
      banDuoc: isLotSellable(l, ctx.today, rules),
      thuTuFefo: fefoOrder.get(l.maLoHang) ?? null,
      loaiDuLieu: l.loaiDuLieu,
    }
    if (withCost) row.giaNhap = l.giaNhap
    return row
  })
  const data: SanPhamChiTiet = {
    ...base,
    tonKho: {
      soLuongTon: ton?.soLuongTon ?? '0',
      soLuongDaGiuCho: ton?.soLuongDaGiuCho ?? '0',
      soLuongDatHangChoNhap: ton?.soLuongDatHangChoNhap ?? '0',
      soLuongCoTheBan: base.soLuongCoTheBan,
      mucTonToiThieu: ton?.mucTonToiThieu ?? null,
      mucTonToiDa: ton?.mucTonToiDa ?? null,
    },
    lo,
  }
  if (withCost) data.giaVonThamKhao = sp.giaVonThamKhao
  return data
}
