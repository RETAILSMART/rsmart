/**
 * Đối tác (plan.md 2.11, 2.15): nhà cung cấp + điều kiện mua theo SKU (NCC_San_pham — đầu vào AI-04),
 * khách hàng & nhóm khách hàng. Dữ liệu cá nhân khách hàng: chỉ lưu những gì cửa hàng cần (CLAUDE.md §17).
 */
import { type LocalDate, isValidLocalDate } from '../../domain/date.ts'
import { isDecimalString, isPositiveDecimal, compareDecimal, normalizeDecimal } from '../../domain/decimal.ts'
import { isVnd } from '../../domain/money.ts'
import { normalizeVi } from '../../domain/text.ts'
import { normalizePhone, phoneError } from '../../domain/phone.ts'
import { type Tx, newObjectId } from '../db.ts'
import type {
  CollectionName,
  KhachHangRecord,
  NccSanPhamRecord,
  NhaCungCapRecord,
  NhomKhachHangRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'

export const DOI_TAC_COLLECTIONS: readonly CollectionName[] = [
  'Nha_cung_cap',
  'NCC_San_pham',
  'San_pham',
  'Khach_hang',
  'Nhom_khach_hang',
  'Bo_dem',
  'Audit_log',
]

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MST = /^\d{10}(-\d{3})?$/
const nul = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)

// ===================================================================== Nhà cung cấp
export interface NhaCungCapInput {
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  dangHopTac: boolean
  ghiChu: string | null
}

function checkNcc(tx: Tx, input: NhaCungCapInput, self: string | null): NhaCungCapInput {
  const v: NhaCungCapInput = {
    tenNhaCungCap: input.tenNhaCungCap.trim().replace(/\s+/g, ' '),
    soDienThoai: normalizePhone(input.soDienThoai),
    email: nul(input.email),
    diaChi: nul(input.diaChi),
    maSoThue: nul(input.maSoThue),
    dangHopTac: input.dangHopTac,
    ghiChu: nul(input.ghiChu),
  }
  const e: Record<string, string> = {}
  if (v.tenNhaCungCap.length < 2 || v.tenNhaCungCap.length > 150) e.tenNhaCungCap = 'Tên dài 2–150 ký tự'
  else if (
    tx
      .all('Nha_cung_cap')
      .some((n) => n.maNhaCungCap !== self && normalizeVi(n.tenNhaCungCap) === normalizeVi(v.tenNhaCungCap))
  )
    e.tenNhaCungCap = 'Đã có nhà cung cấp cùng tên'
  const sdtErr = v.soDienThoai ? phoneError(v.soDienThoai, 'LIEN_HE') : null
  if (sdtErr) e.soDienThoai = sdtErr
  if (v.email && !EMAIL.test(v.email)) e.email = 'Email không hợp lệ'
  if (v.maSoThue && !MST.test(v.maSoThue)) e.maSoThue = 'MST gồm 10 số (chi nhánh: thêm -xxx)'
  if (v.ghiChu && v.ghiChu.length > 500) e.ghiChu = 'Tối đa 500 ký tự'
  if (Object.keys(e).length) throw invalid('Thông tin nhà cung cấp chưa hợp lệ', { truongLoi: e })
  return v
}

export function createNhaCungCap(tx: Tx, ctx: ServiceContext, input: NhaCungCapInput): NhaCungCapRecord {
  const v = checkNcc(tx, input, null)
  const { ma } = nextCounter(tx, 'NCC')
  const doc: NhaCungCapRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maNhaCungCap: ma,
    ...v,
    congNo: 0,
    loaiDuLieu: 'THAT',
    ngayTao: ctx.now,
  }
  tx.put('Nha_cung_cap', doc)
  audit(tx, ctx, {
    hanhDong: 'TAO_NHA_CUNG_CAP',
    collection: 'Nha_cung_cap',
    ma,
    sau: { ten: v.tenNhaCungCap },
  })
  return doc
}

export function updateNhaCungCap(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  input: NhaCungCapInput,
): NhaCungCapRecord {
  const cur = tx.all('Nha_cung_cap').find((n) => n.maNhaCungCap === ma)
  if (!cur) throw new BusinessError(404, 'KHONG_TIM_THAY_NCC', `Không tìm thấy nhà cung cấp ${ma}`)
  const v = checkNcc(tx, input, ma)
  const doc: NhaCungCapRecord = { ...cur, ...v }
  tx.put('Nha_cung_cap', doc)
  audit(tx, ctx, {
    hanhDong: 'SUA_NHA_CUNG_CAP',
    collection: 'Nha_cung_cap',
    ma,
    truoc: { ten: cur.tenNhaCungCap, dangHopTac: cur.dangHopTac },
    sau: { ten: v.tenNhaCungCap, dangHopTac: v.dangHopTac },
  })
  return doc
}

// ===================================================================== Điều kiện mua NCC × SKU
export interface NccSanPhamInput {
  maSKU: string
  maDonViNhap: string
  giaNhapGanNhat: number | null
  moq: string | null
  quyCachDongGoi: string | null
  leadTimeNgay: number | null
  nguonLeadTime: 'CONTRACTED' | 'ESTIMATED' | 'UNKNOWN'
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
}

export function saveNccSanPham(
  tx: Tx,
  ctx: ServiceContext,
  maNhaCungCap: string,
  input: NccSanPhamInput,
): NccSanPhamRecord {
  const ncc = tx.all('Nha_cung_cap').find((n) => n.maNhaCungCap === maNhaCungCap)
  if (!ncc) throw new BusinessError(404, 'KHONG_TIM_THAY_NCC', `Không tìm thấy nhà cung cấp ${maNhaCungCap}`)
  const e: Record<string, string> = {}
  const sp = tx.all('San_pham').find((s) => s.maSKU === input.maSKU)
  if (!sp) throw invalid(`Không có hàng ${input.maSKU}`, { truongLoi: { maSKU: 'Chọn hàng hóa' } })
  if (sp.loaiHang !== 'HANG_HOA')
    throw invalid(`${sp.tenSanPham} không nhập từ nhà cung cấp (combo / dịch vụ)`, {
      truongLoi: { maSKU: 'Chọn hàng thường' },
    })
  const conv =
    input.maDonViNhap === sp.maDonVi ? null : sp.donViQuyDoi.find((d) => d.maDonVi === input.maDonViNhap)
  if (input.maDonViNhap !== sp.maDonVi && !conv) e.maDonViNhap = 'Đơn vị không thuộc hàng này'
  if (input.giaNhapGanNhat !== null && (!isVnd(input.giaNhapGanNhat) || input.giaNhapGanNhat < 0))
    e.giaNhapGanNhat = 'Số tiền ≥ 0'
  if (input.moq !== null && !(isDecimalString(input.moq) && compareDecimal(input.moq, '0') >= 0))
    e.moq = 'Số lượng ≥ 0'
  if (
    input.quyCachDongGoi !== null &&
    !(isDecimalString(input.quyCachDongGoi) && isPositiveDecimal(input.quyCachDongGoi))
  )
    e.quyCachDongGoi = 'Số lượng > 0'
  if (
    input.leadTimeNgay !== null &&
    (!Number.isInteger(input.leadTimeNgay) || input.leadTimeNgay < 0 || input.leadTimeNgay > 60)
  )
    e.leadTimeNgay = 'Từ 0 đến 60 ngày'
  // MEASURED do hệ thống đo từ phiếu nhập (≥ 3 lần nhập) — không nhập tay
  if (!['CONTRACTED', 'ESTIMATED', 'UNKNOWN'].includes(input.nguonLeadTime))
    e.nguonLeadTime = 'Nguồn không hợp lệ'
  if (input.leadTimeNgay === null && input.nguonLeadTime !== 'UNKNOWN')
    e.nguonLeadTime = 'Chưa có lead time → "Chưa biết"'
  if (input.leadTimeNgay !== null && input.nguonLeadTime === 'UNKNOWN')
    e.nguonLeadTime = 'Chọn nguồn của lead time'
  const lg = input.lichGiao
  if (
    lg !== null &&
    (!lg.length || lg.some((d) => !Number.isInteger(d) || d < 1 || d > 7) || new Set(lg).size !== lg.length)
  )
    e.lichGiao = 'Chọn thứ giao hợp lệ'
  if (Object.keys(e).length) throw invalid('Điều kiện mua chưa hợp lệ', { truongLoi: e })
  const all = tx.all('NCC_San_pham')
  const cur = all.find((r) => r.maNhaCungCap === maNhaCungCap && r.maSKU === input.maSKU)
  // B-10: tối đa 1 NCC chính / SKU → bỏ cờ chính của NCC khác
  if (input.laNhaCungCapChinh) {
    for (const r of all.filter(
      (x) => x.maSKU === input.maSKU && x.laNhaCungCapChinh && x.maNhaCungCap !== maNhaCungCap,
    ))
      tx.put('NCC_San_pham', { ...r, laNhaCungCapChinh: false, ngayCapNhat: ctx.now })
  }
  const doc: NccSanPhamRecord = {
    _id: cur?._id ?? newObjectId(new Date(ctx.now)),
    maNhaCungCap,
    maSKU: input.maSKU,
    giaNhapGanNhat: input.giaNhapGanNhat,
    maDonViNhap: input.maDonViNhap,
    heSoQuyDoi: conv ? normalizeDecimal(conv.heSoQuyDoi) : '1',
    moq: input.moq === null ? null : normalizeDecimal(input.moq),
    quyCachDongGoi: input.quyCachDongGoi === null ? null : normalizeDecimal(input.quyCachDongGoi),
    leadTimeNgay: input.leadTimeNgay,
    nguonLeadTime: input.nguonLeadTime,
    lichGiao: lg ? [...lg].sort((a, b) => a - b) : null,
    laNhaCungCapChinh: input.laNhaCungCapChinh,
    ngayCapNhat: ctx.now,
  }
  tx.put('NCC_San_pham', doc)
  audit(tx, ctx, {
    hanhDong: cur ? 'SUA_NCC_SAN_PHAM' : 'THEM_NCC_SAN_PHAM',
    collection: 'NCC_San_pham',
    ma: `${maNhaCungCap}/${input.maSKU}`,
    sau: { giaNhapGanNhat: doc.giaNhapGanNhat, leadTimeNgay: doc.leadTimeNgay, chinh: doc.laNhaCungCapChinh },
  })
  return doc
}

// ===================================================================== Khách hàng
export interface KhachHangInput {
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  ghiChu: string | null
  dangHoatDong: boolean
}

function checkKhach(tx: Tx, ctx: ServiceContext, input: KhachHangInput, self: string | null): KhachHangInput {
  const v: KhachHangInput = {
    tenKhachHang: input.tenKhachHang.trim().replace(/\s+/g, ' '),
    soDienThoai: normalizePhone(input.soDienThoai),
    maNhom: nul(input.maNhom),
    gioiTinh: input.gioiTinh,
    ngaySinh: nul(input.ngaySinh),
    diaChi: nul(input.diaChi),
    email: nul(input.email),
    ghiChu: nul(input.ghiChu),
    dangHoatDong: input.dangHoatDong,
  }
  const e: Record<string, string> = {}
  if (!v.tenKhachHang || v.tenKhachHang.length > 100) e.tenKhachHang = 'Tên dài 1–100 ký tự'
  if (v.soDienThoai) {
    const sdtErr = phoneError(v.soDienThoai, 'DI_DONG')
    if (sdtErr) e.soDienThoai = sdtErr
    else {
      const dup = tx.all('Khach_hang').find((k) => k.soDienThoai === v.soDienThoai && k.maKhachHang !== self)
      if (dup) e.soDienThoai = `SĐT đã dùng cho ${dup.maKhachHang} — ${dup.tenKhachHang}`
    }
  }
  if (v.maNhom && !tx.all('Nhom_khach_hang').some((n) => n.maNhom === v.maNhom))
    e.maNhom = 'Nhóm không tồn tại'
  if (v.gioiTinh !== null && !['NAM', 'NU', 'KHAC'].includes(v.gioiTinh))
    e.gioiTinh = 'Giới tính không hợp lệ'
  if (v.ngaySinh && (!isValidLocalDate(v.ngaySinh) || v.ngaySinh > ctx.today || v.ngaySinh < '1900-01-01'))
    e.ngaySinh = 'Ngày sinh không hợp lệ'
  if (v.email && !EMAIL.test(v.email)) e.email = 'Email không hợp lệ'
  if (v.ghiChu && v.ghiChu.length > 500) e.ghiChu = 'Tối đa 500 ký tự'
  if (Object.keys(e).length) throw invalid('Thông tin khách hàng chưa hợp lệ', { truongLoi: e })
  return v
}

export function createKhachHang(tx: Tx, ctx: ServiceContext, input: KhachHangInput): KhachHangRecord {
  const v = checkKhach(tx, ctx, input, null)
  const { ma } = nextCounter(tx, 'KH')
  const doc: KhachHangRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maKhachHang: ma,
    ...v,
    diemTichLuy: 0,
    congNo: 0,
    tongChiTieu: 0,
    loaiDuLieu: 'THAT',
    ngayTao: ctx.now,
    ngayCapNhat: ctx.now,
  }
  tx.put('Khach_hang', doc)
  audit(tx, ctx, { hanhDong: 'TAO_KHACH_HANG', collection: 'Khach_hang', ma }) // không ghi PII vào nhật ký
  return doc
}

export function updateKhachHang(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  input: KhachHangInput,
): KhachHangRecord {
  const cur = tx.all('Khach_hang').find((k) => k.maKhachHang === ma)
  if (!cur) throw new BusinessError(404, 'KHONG_TIM_THAY_KHACH_HANG', `Không tìm thấy khách hàng ${ma}`)
  const v = checkKhach(tx, ctx, input, ma)
  const doc: KhachHangRecord = { ...cur, ...v, ngayCapNhat: ctx.now }
  tx.put('Khach_hang', doc)
  audit(tx, ctx, { hanhDong: 'SUA_KHACH_HANG', collection: 'Khach_hang', ma })
  return doc
}

// ===================================================================== Nhóm khách hàng
export interface NhomKhachHangInput {
  tenNhom: string
  moTa: string | null
}

function groupCode(tx: Tx, ten: string): string {
  const base =
    'NKH_' +
    (normalizeVi(ten)
      .toUpperCase()
      .replace(/[^A-Z]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'NHOM')
  const used = new Set(tx.all('Nhom_khach_hang').map((n) => n.maNhom))
  if (!used.has(base)) return base
  for (const suffix of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    if (!used.has(`${base}_${suffix}`)) return `${base}_${suffix}`
  throw invalid('Đặt tên nhóm khác (trùng mã)')
}

export function saveNhomKhachHang(
  tx: Tx,
  ctx: ServiceContext,
  ma: string | null,
  input: NhomKhachHangInput,
): NhomKhachHangRecord {
  const ten = input.tenNhom.trim().replace(/\s+/g, ' ')
  const e: Record<string, string> = {}
  if (ten.length < 2 || ten.length > 50) e.tenNhom = 'Tên dài 2–50 ký tự'
  else if (
    tx.all('Nhom_khach_hang').some((n) => n.maNhom !== ma && normalizeVi(n.tenNhom) === normalizeVi(ten))
  )
    e.tenNhom = 'Đã có nhóm cùng tên'
  if (Object.keys(e).length) throw invalid('Nhóm khách hàng chưa hợp lệ', { truongLoi: e })
  const cur = ma ? tx.all('Nhom_khach_hang').find((n) => n.maNhom === ma) : undefined
  if (ma && !cur) throw new BusinessError(404, 'KHONG_TIM_THAY_NHOM', `Không tìm thấy nhóm ${ma}`)
  const doc: NhomKhachHangRecord = cur
    ? { ...cur, tenNhom: ten, moTa: nul(input.moTa) }
    : {
        _id: newObjectId(new Date(ctx.now)),
        maNhom: groupCode(tx, ten),
        tenNhom: ten,
        // Ưu đãi theo nhóm làm bằng khuyến mại (nhomKhachHangApDung) — không có giảm giá mặc định theo nhóm (DMC-13)
        moTa: nul(input.moTa),
        ngayTao: ctx.now,
      }
  tx.put('Nhom_khach_hang', doc)
  audit(tx, ctx, {
    hanhDong: cur ? 'SUA_NHOM_KHACH_HANG' : 'TAO_NHOM_KHACH_HANG',
    collection: 'Nhom_khach_hang',
    ma: doc.maNhom,
  })
  return doc
}
