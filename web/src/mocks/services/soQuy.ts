/**
 * Sổ quỹ (DATA_MODEL §6, CLAUDE.md §8.7): phiếu thu/chi tự sinh từ chứng từ + thu/chi khác nhập tay.
 * Quy ước quỹ (chủ dự án chốt 13/11/2026):
 * - Phiếu gắn `maCa` = tiền trong KÉT QUẦY của ca đó (bán hàng, hoàn tiền khách, chênh lệch kết ca).
 * - Phiếu `maCa = null` = QUỸ CHUNG của cửa hàng (trả NCC, NCC hoàn tiền, thu/chi khác) — không ảnh hưởng ca thu ngân.
 */
import { type Tx, type TxCollections, chiGhi, newObjectId } from '../db.ts'
import type { CollectionName, PhuongThucThanhToan, SoQuyRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { isVnd } from '../../domain/money.ts'

const SO_QUY_DANH_MUC: readonly CollectionName[] = ['Bo_dem', 'Nha_cung_cap', 'Audit_log']

/** Lập phiếu thu/chi tay: chỉ ghi thêm vào sổ quỹ; đọc khách hàng nếu đối tác là khách (Phase 5 · B4). */
export const phamViLapPhieu = (doiTac: { loai: string; ma: string | null } | null): TxCollections => [
  ...SO_QUY_DANH_MUC,
  chiGhi('So_quy'),
  { name: 'Khach_hang', where: doiTac?.loai === 'KHACH_HANG' && doiTac.ma ? { maKhachHang: doiTac.ma } : [] },
]

export const phamViHuyPhieu = (maPhieu: string): TxCollections => [
  ...SO_QUY_DANH_MUC,
  { name: 'So_quy', where: { maPhieu } },
]

export type DoiTacSoQuy = NonNullable<SoQuyRecord['doiTac']>

export function addCashbook(
  tx: Tx,
  ctx: ServiceContext,
  e: Pick<
    SoQuyRecord,
    'loaiPhieu' | 'nhomThuChi' | 'phuongThuc' | 'soTien' | 'maChungTuLienQuan' | 'maCa' | 'ghiChu'
  > & { doiTac: DoiTacSoQuy | null; hachToanKetQuaKinhDoanh?: boolean },
): SoQuyRecord {
  if (!isVnd(e.soTien) || e.soTien < 1) throw new Error(`Phiếu ${e.nhomThuChi}: số tiền phải ≥ 1`)
  const { ma } = nextCounter(tx, e.loaiPhieu === 'THU' ? 'PT' : 'PC')
  const doc: SoQuyRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieu: ma,
    maCuaHang: ctx.maCuaHang,
    loaiPhieu: e.loaiPhieu,
    nhomThuChi: e.nhomThuChi,
    phuongThuc: e.phuongThuc,
    soTien: e.soTien,
    maChungTuLienQuan: e.maChungTuLienQuan,
    doiTac: e.doiTac,
    maCa: e.maCa,
    thoiDiem: ctx.now,
    ngayNghiepVu: ctx.today,
    // Mặc định: tiền theo chứng từ (bán, nhập, trả) không hạch toán lại — doanh thu/giá vốn lấy từ chính chứng từ
    hachToanKetQuaKinhDoanh: e.hachToanKetQuaKinhDoanh ?? false,
    trangThai: 'HOAN_THANH',
    ghiChu: e.ghiChu,
    nguoiTao: ctx.maNguoiDung,
  }
  tx.put('So_quy', doc)
  return doc
}

// ===================================================================== Thu/chi khác (nhập tay)
export const NHOM_THU_TAY = ['THU_KHAC'] as const
export const NHOM_CHI_TAY = ['CHI_PHI_VAN_HANH', 'CHI_KHAC'] as const

/** Phiếu lập tay (thu/chi khác) — phiếu theo chứng từ, trả nợ NCC, chênh lệch kết ca không tính. */
export function isManual(doc: Pick<SoQuyRecord, 'nhomThuChi' | 'maChungTuLienQuan'>): boolean {
  return (
    doc.maChungTuLienQuan === null &&
    ([...NHOM_THU_TAY, ...NHOM_CHI_TAY] as readonly string[]).includes(doc.nhomThuChi)
  )
}

export interface PhieuThuChiInput {
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi: SoQuyRecord['nhomThuChi']
  phuongThuc: PhuongThucThanhToan
  soTien: number
  doiTac: { loai: DoiTacSoQuy['loai']; ma: string | null; ten: string | null } | null
  hachToanKetQuaKinhDoanh: boolean
  ghiChu: string | null
}

export function createPhieuThuChi(tx: Tx, ctx: ServiceContext, input: PhieuThuChiInput): SoQuyRecord {
  const errors: Record<string, string> = {}
  const allowed: readonly string[] = input.loaiPhieu === 'THU' ? NHOM_THU_TAY : NHOM_CHI_TAY
  if (!['THU', 'CHI'].includes(input.loaiPhieu)) errors.loaiPhieu = 'Chọn thu hoặc chi'
  if (!allowed.includes(input.nhomThuChi))
    errors.nhomThuChi = 'Phiếu nhập tay chỉ dùng nhóm thu/chi khác (phiếu theo chứng từ do hệ thống tự sinh)'
  if (!['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU'].includes(input.phuongThuc))
    errors.phuongThuc = 'Chọn phương thức'
  if (!isVnd(input.soTien) || input.soTien < 1) errors.soTien = 'Số tiền ≥ 1'
  else if (input.soTien > 10_000_000_000) errors.soTien = 'Số tiền quá lớn'
  if (!input.ghiChu?.trim()) errors.ghiChu = 'Ghi rõ nội dung thu/chi'
  let doiTac: DoiTacSoQuy | null = null
  if (input.doiTac) {
    const ten = input.doiTac.ten?.trim() || null
    if (input.doiTac.loai === 'NHA_CUNG_CAP') {
      const ncc = tx.all('Nha_cung_cap').find((n) => n.maNhaCungCap === input.doiTac?.ma)
      if (!ncc) errors['doiTac.ma'] = 'Không có nhà cung cấp này'
      else doiTac = { loai: 'NHA_CUNG_CAP', ma: ncc.maNhaCungCap, ten: ncc.tenNhaCungCap }
    } else if (input.doiTac.loai === 'KHACH_HANG') {
      const kh = tx.all('Khach_hang').find((k) => k.maKhachHang === input.doiTac?.ma)
      if (!kh) errors['doiTac.ma'] = 'Không có khách hàng này'
      else doiTac = { loai: 'KHACH_HANG', ma: kh.maKhachHang, ten: kh.tenKhachHang }
    } else if (['NHAN_VIEN', 'KHAC'].includes(input.doiTac.loai)) {
      if (!ten) errors['doiTac.ten'] = 'Nhập tên người nộp/nhận'
      doiTac = { loai: input.doiTac.loai, ma: null, ten }
    } else errors['doiTac.loai'] = 'Loại đối tác không hợp lệ'
  }
  if (Object.keys(errors).length) throw invalid('Phiếu thu/chi chưa hợp lệ', { truongLoi: errors })
  const doc = addCashbook(tx, ctx, {
    loaiPhieu: input.loaiPhieu,
    nhomThuChi: input.nhomThuChi,
    phuongThuc: input.phuongThuc,
    soTien: input.soTien,
    maChungTuLienQuan: null,
    maCa: null, // quỹ chung
    doiTac,
    hachToanKetQuaKinhDoanh: input.hachToanKetQuaKinhDoanh,
    ghiChu: input.ghiChu?.trim() || null,
  })
  audit(tx, ctx, {
    hanhDong: input.loaiPhieu === 'THU' ? 'LAP_PHIEU_THU' : 'LAP_PHIEU_CHI',
    collection: 'So_quy',
    ma: doc.maPhieu,
    sau: { nhomThuChi: doc.nhomThuChi, soTien: doc.soTien, phuongThuc: doc.phuongThuc },
  })
  return doc
}

/** Hủy phiếu thu/chi NHẬP TAY (phiếu theo chứng từ chỉ hủy cùng chứng từ gốc). */
export function cancelPhieuThuChi(tx: Tx, ctx: ServiceContext, maPhieu: string, lyDo: string): SoQuyRecord {
  const doc = tx.all('So_quy').find((p) => p.maPhieu === maPhieu)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${maPhieu}`)
  if (doc.trangThai === 'DA_HUY') throw new BusinessError(409, 'PHIEU_DA_HUY', `Phiếu ${maPhieu} đã hủy`)
  if (doc.maChungTuLienQuan || !isManual(doc)) {
    throw new BusinessError(
      409,
      'PHIEU_THEO_CHUNG_TU',
      `Phiếu ${maPhieu} do hệ thống sinh${doc.maChungTuLienQuan ? ` từ chứng từ ${doc.maChungTuLienQuan}` : ''} — điều chỉnh bằng chứng từ gốc thay vì hủy phiếu`,
    )
  }
  if (!lyDo.trim()) throw invalid('Nhập lý do hủy', { truongLoi: { lyDo: 'Bắt buộc' } })
  const cancelled: SoQuyRecord = {
    ...doc,
    trangThai: 'DA_HUY',
    ghiChu: `${doc.ghiChu ?? ''}${doc.ghiChu ? ' · ' : ''}Hủy: ${lyDo.trim()}`,
  }
  tx.put('So_quy', cancelled)
  audit(tx, ctx, {
    hanhDong: 'HUY_PHIEU_THU_CHI',
    collection: 'So_quy',
    ma: maPhieu,
    truoc: { trangThai: 'HOAN_THANH' },
    sau: { trangThai: 'DA_HUY', lyDo },
  })
  return cancelled
}
