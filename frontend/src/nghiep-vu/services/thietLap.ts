/**
 * Thiết lập (plan.md 2.21): thông tin cửa hàng, quy tắc kinh doanh (Cau_hinh — nguồn duy nhất cho backend & AI,
 * CLAUDE.md §0.6), người dùng (4 vai trò hệ thống chỉ xem quyền — chủ dự án chốt 14/11/2026), thương hiệu (DMC-03).
 */
import {
  type CauHinhBody,
  type CuaHangBody,
  type MauIn,
  type NguoiDungBody,
  PHUONG_PHAP_DU_BAO,
  type PhuongPhapDuBao,
  type ThuongHieuBody,
} from '../../api/types.ts'
import { meetsMarginFloor } from '../../domain/pricing.ts'
import { normalizeVi } from '../../domain/text.ts'
import { type Tx, newObjectId } from '../db.ts'
import type {
  CauHinhRecord,
  CollectionName,
  CuaHangRecord,
  NguoiDungRecord,
  ThuongHieuRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { dataFromTx, previewKhuyenMai } from './khuyenMai.ts'
import { businessDate } from '../../domain/date.ts'
import { normalizePhone, phoneError } from '../../domain/phone.ts'
import { tenChuTaiKhoanChuan } from '../../domain/vietqr.ts'

export const THIET_LAP_COLLECTIONS: readonly CollectionName[] = [
  'Cua_hang',
  'Cau_hinh',
  'San_pham',
  'Ton_kho',
  'Danh_muc',
  'Don_vi_tinh',
  'Nhom_khach_hang',
  'Khuyen_mai',
  'Nguoi_dung',
  'Vai_tro',
  'Thuong_hieu',
  'Bo_dem',
  'Audit_log',
]

const MST = /^\d{10}(-\d{3})?$/
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const nul = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)

export function updateCuaHang(tx: Tx, ctx: ServiceContext, input: CuaHangBody): CuaHangRecord {
  const cur = tx.all('Cua_hang').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cua_hang')
  const e: Record<string, string> = {}
  const ten = input.tenCuaHang.trim().replace(/\s+/g, ' ')
  if (ten.length < 2 || ten.length > 100) e.tenCuaHang = 'Tên dài 2–100 ký tự'
  const sdt = normalizePhone(input.soDienThoai)
  const sdtErr = sdt ? phoneError(sdt, 'LIEN_HE') : null
  if (sdtErr) e.soDienThoai = sdtErr
  const mst = nul(input.maSoThue)
  if (mst && !MST.test(mst)) e.maSoThue = 'MST gồm 10 số (chi nhánh: thêm -xxx)'
  if (!input.hoatDong24h) {
    if (!input.gioMoCua || !HHMM.test(input.gioMoCua)) e.gioMoCua = 'Giờ mở cửa HH:mm'
    if (!input.gioDongCua || !HHMM.test(input.gioDongCua)) e.gioDongCua = 'Giờ đóng cửa HH:mm'
  }
  // VietQR (DMC-08): vắng = giữ nguyên; null = bỏ; tên chủ tài khoản chuẩn hóa in hoa không dấu như trên app ngân hàng
  let tk = cur.taiKhoanNhanTien
  if (input.taiKhoanNhanTien !== undefined) {
    const t = input.taiKhoanNhanTien
    if (t === null) tk = null
    else {
      const ten = tenChuTaiKhoanChuan(t.tenChuTaiKhoan)
      const stk = t.soTaiKhoan.replace(/\s/g, '')
      if (!/^\d{6}$/.test(t.maNganHang)) e['taiKhoanNhanTien.maNganHang'] = 'Chọn ngân hàng (mã BIN 6 số)'
      if (!/^\d{6,19}$/.test(stk)) e['taiKhoanNhanTien.soTaiKhoan'] = 'Số tài khoản 6–19 chữ số'
      if (!/^[A-Z0-9 ]{2,50}$/.test(ten))
        e['taiKhoanNhanTien.tenChuTaiKhoan'] = 'Tên chủ tài khoản 2–50 ký tự'
      tk = { maNganHang: t.maNganHang, soTaiKhoan: stk, tenChuTaiKhoan: ten }
    }
  }
  if (Object.keys(e).length) throw invalid('Thông tin cửa hàng chưa hợp lệ', { truongLoi: e })
  const doc: CuaHangRecord = {
    ...cur,
    tenCuaHang: ten,
    diaChi: nul(input.diaChi),
    tinhThanh: nul(input.tinhThanh),
    soDienThoai: sdt,
    maSoThue: mst,
    hoatDong24h: input.hoatDong24h,
    gioMoCua: input.hoatDong24h ? null : input.gioMoCua,
    gioDongCua: input.hoatDong24h ? null : input.gioDongCua,
    taiKhoanNhanTien: tk,
  }
  tx.put('Cua_hang', doc)
  audit(tx, ctx, {
    hanhDong: 'SUA_CUA_HANG',
    collection: 'Cua_hang',
    ma: cur.maCuaHang,
    sau: {
      tenCuaHang: ten,
      // Đổi tài khoản nhận tiền là thao tác nhạy cảm → ghi rõ trước / sau (không lộ gì ngoài số tài khoản đã in trên QR)
      ...(JSON.stringify(cur.taiKhoanNhanTien) !== JSON.stringify(tk) ? { taiKhoanNhanTien: tk } : {}),
    },
    ...(JSON.stringify(cur.taiKhoanNhanTien) !== JSON.stringify(tk)
      ? { truoc: { taiKhoanNhanTien: cur.taiKhoanNhanTien } }
      : {}),
  })
  return doc
}

/**
 * Sửa quy tắc kinh doanh. Sàn biên ≥ 5% là sàn cứng (validator DB, B-18). Nâng sàn biên hoặc hạ trần giảm mà còn
 * giá bán / KM đang chạy vi phạm quy tắc mới → từ chối, kèm danh sách cần sửa trước (không để dữ liệu sai quy tắc).
 */
export function updateCauHinh(tx: Tx, ctx: ServiceContext, input: CauHinhBody): CauHinhRecord {
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  const q = input.quyTacGiamGia
  const e: Record<string, string> = {}
  const intIn = (v: unknown, lo: number, hi: number) =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi
  if (!intIn(q.tranGiamToiDaPhanTram, 1, 99)) e['quyTacGiamGia.tranGiamToiDaPhanTram'] = 'Từ 1 đến 99%'
  if (!intIn(q.nguongGiamGiaThuNganPhanTram, 0, 99))
    e['quyTacGiamGia.nguongGiamGiaThuNganPhanTram'] = 'Từ 0 đến 99% (0 = mọi mức giảm tay cần quản lý)'
  if (!intIn(q.bienLaiGopToiThieuPhanTram, 5, 99))
    e['quyTacGiamGia.bienLaiGopToiThieuPhanTram'] = 'Từ 5% đến 99% (sàn cứng 5%)'
  if (![100, 500, 1000].includes(q.donViLamTronGia))
    e['quyTacGiamGia.donViLamTronGia'] = '100, 500 hoặc 1.000 ₫'
  if (!intIn(input.tonKho.soNgayCanhBaoHetHan, 1, 90)) e['tonKho.soNgayCanhBaoHetHan'] = 'Từ 1 đến 90 ngày'
  if (!intIn(input.tonKho.soNgayNgungBanTruocHSD, 0, 30))
    e['tonKho.soNgayNgungBanTruocHSD'] = 'Từ 0 đến 30 ngày'
  if (!intIn(input.ai.soGioCanhBaoDuLieuCu, 1, 720)) e['ai.soGioCanhBaoDuLieuCu'] = 'Từ 1 đến 720 giờ'
  if (Object.keys(e).length) throw invalid('Quy tắc kinh doanh chưa hợp lệ', { truongLoi: e })

  const viPham: Array<{ loai: 'GIA_BAN' | 'KHUYEN_MAI'; ma: string; ten: string; chiTiet: string }> = []
  if (q.bienLaiGopToiThieuPhanTram > cur.quyTacGiamGia.bienLaiGopToiThieuPhanTram) {
    const ton = new Map(tx.all('Ton_kho').map((t) => [t.maSKU, t]))
    for (const sp of tx.all('San_pham')) {
      if (!sp.dangKinhDoanh) continue
      const cost = Math.max(sp.giaVonThamKhao, ton.get(sp.maSKU)?.giaVonBinhQuan ?? 0)
      const units = [
        { ten: 'đơn vị cơ bản', gia: sp.giaBan, heSo: '1' },
        ...sp.donViQuyDoi.map((d) => ({ ten: d.maDonVi, gia: d.giaBan, heSo: d.heSoQuyDoi })),
      ]
      const bad = units.find((u) => !meetsMarginFloor(u.gia, cost, q.bienLaiGopToiThieuPhanTram, u.heSo))
      if (bad)
        viPham.push({
          loai: 'GIA_BAN',
          ma: sp.maSKU,
          ten: sp.tenSanPham,
          chiTiet: `Giá ${bad.gia} (${bad.ten}) dưới sàn mới`,
        })
    }
  }
  const data = { ...dataFromTx(tx, ctx), bienToiThieuPhanTram: q.bienLaiGopToiThieuPhanTram }
  for (const km of tx.all('Khuyen_mai')) {
    if (km.trangThai !== 'KICH_HOAT') continue
    const pctTooHigh =
      km.uuDai.phanTramGiam !== null && Number(km.uuDai.phanTramGiam) > q.tranGiamToiDaPhanTram
    const marginBad =
      q.bienLaiGopToiThieuPhanTram > cur.quyTacGiamGia.bienLaiGopToiThieuPhanTram &&
      previewKhuyenMai(data, {
        ...km,
        tuNgay: businessDate(km.hieuLucTu),
        denNgay: businessDate(km.hieuLucDen),
      }).soViPham > 0
    if (pctTooHigh || marginBad)
      viPham.push({
        loai: 'KHUYEN_MAI',
        ma: km.maKhuyenMai,
        ten: km.tenKhuyenMai,
        chiTiet: pctTooHigh ? `Giảm ${km.uuDai.phanTramGiam}% vượt trần mới` : 'Làm biên dưới sàn mới',
      })
  }
  if (viPham.length) {
    throw new BusinessError(
      409,
      'VI_PHAM_QUY_TAC_MOI',
      `${viPham.length} giá bán / khuyến mại đang chạy vi phạm quy tắc mới — sửa giá (Hàng hóa → Thiết lập giá) hoặc tạm dừng KM trước`,
      { viPham: viPham.slice(0, 30), soViPham: viPham.length },
    )
  }
  const doc: CauHinhRecord = {
    ...cur,
    quyTacGiamGia: { ...q },
    tonKho: { ...cur.tonKho, ...input.tonKho },
    ai: { ...cur.ai, ...input.ai }, // giữ phương pháp dự báo đang bật (DMC-22) — chỉ đổi qua API riêng
    ngayCapNhat: ctx.now,
  }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'SUA_QUY_TAC_KINH_DOANH',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { quyTacGiamGia: cur.quyTacGiamGia, tonKho: cur.tonKho, ai: cur.ai },
    sau: { quyTacGiamGia: doc.quyTacGiamGia, tonKho: doc.tonKho, ai: doc.ai },
  })
  return doc
}

/** Mẫu in hóa đơn dùng chung cả cửa hàng (Cau_hinh.mauIn — DMC-18). */
export function updateMauIn(tx: Tx, ctx: ServiceContext, input: MauIn): CauHinhRecord {
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  const e: Record<string, string> = {}
  if (input.khoGiay !== '58' && input.khoGiay !== '80') e.khoGiay = 'Khổ 58 hoặc 80 mm'
  const loiCamOn = input.loiCamOn.trim()
  const ghiChuCuoi = input.ghiChuCuoi.trim()
  if (loiCamOn.length > 120) e.loiCamOn = 'Tối đa 120 ký tự'
  if (ghiChuCuoi.length > 200) e.ghiChuCuoi = 'Tối đa 200 ký tự'
  if (Object.keys(e).length) throw invalid('Mẫu in chưa hợp lệ', { truongLoi: e })
  const doc: CauHinhRecord = { ...cur, mauIn: { ...input, loiCamOn, ghiChuCuoi }, ngayCapNhat: ctx.now }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'SUA_MAU_IN',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { mauIn: cur.mauIn },
    sau: { mauIn: doc.mauIn },
  })
  return doc
}

// ---------------------------------------------------------------- Người dùng
export function saveNguoiDung(
  tx: Tx,
  ctx: ServiceContext,
  ma: string | null,
  input: NguoiDungBody,
): NguoiDungRecord {
  const all = tx.all('Nguoi_dung')
  const cur = ma ? all.find((u) => u.maNguoiDung === ma) : undefined
  if (ma && !cur) throw new BusinessError(404, 'KHONG_TIM_THAY_NGUOI_DUNG', `Không tìm thấy người dùng ${ma}`)
  const e: Record<string, string> = {}
  const tenDangNhap = input.tenDangNhap.trim().toLowerCase()
  if (!/^[a-z0-9_.]{3,32}$/.test(tenDangNhap)) e.tenDangNhap = '3–32 ký tự: chữ thường không dấu, số, _ .'
  else if (all.some((u) => u.tenDangNhap === tenDangNhap && u.maNguoiDung !== ma))
    e.tenDangNhap = 'Tên đăng nhập đã dùng'
  const hoTen = input.hoTen.trim().replace(/\s+/g, ' ')
  if (hoTen.length < 2 || hoTen.length > 100) e.hoTen = 'Họ tên dài 2–100 ký tự'
  if (!tx.all('Vai_tro').some((v) => v.maVaiTro === input.maVaiTro)) e.maVaiTro = 'Chọn vai trò'
  const sdt = normalizePhone(input.soDienThoai)
  const sdtErr = sdt ? phoneError(sdt, 'LIEN_HE') : null
  if (sdtErr) e.soDienThoai = sdtErr
  if (!['CHO_KICH_HOAT', 'HOAT_DONG', 'KHOA'].includes(input.trangThai))
    e.trangThai = 'Trạng thái không hợp lệ'
  if (
    cur &&
    cur.maNguoiDung === ctx.maNguoiDung &&
    (input.trangThai === 'KHOA' || input.maVaiTro !== cur.maVaiTro)
  )
    e.trangThai = 'Không tự khóa hoặc tự đổi vai trò của chính mình'
  if (Object.keys(e).length) throw invalid('Thông tin người dùng chưa hợp lệ', { truongLoi: e })
  // Luôn còn ít nhất 1 chủ cửa hàng chưa bị khóa
  const after = [
    ...all.filter((u) => u.maNguoiDung !== ma),
    { maVaiTro: input.maVaiTro, trangThai: input.trangThai },
  ]
  if (!after.some((u) => u.maVaiTro === 'CHU_CUA_HANG' && u.trangThai !== 'KHOA'))
    throw invalid('Phải còn ít nhất 1 Chủ cửa hàng đang hoạt động', {
      truongLoi: { maVaiTro: 'Cần 1 chủ cửa hàng' },
    })
  const doc: NguoiDungRecord = cur
    ? { ...cur, tenDangNhap, hoTen, maVaiTro: input.maVaiTro, soDienThoai: sdt, trangThai: input.trangThai }
    : {
        _id: newObjectId(new Date(ctx.now)),
        maNguoiDung: nextCounter(tx, 'ND').ma,
        tenDangNhap,
        hoTen,
        maVaiTro: input.maVaiTro,
        // Mật khẩu đặt ở lần đăng nhập đầu (Phase 5); hash argon2id, không bao giờ lưu mật khẩu thô
        matKhauHash: null,
        batBuocDoiMatKhau: true,
        soDienThoai: sdt,
        trangThai: input.trangThai === 'HOAT_DONG' ? 'CHO_KICH_HOAT' : input.trangThai,
        lanDangNhapCuoi: null,
        ngayTao: ctx.now,
      }
  tx.put('Nguoi_dung', doc)
  audit(tx, ctx, {
    hanhDong: cur ? 'SUA_NGUOI_DUNG' : 'TAO_NGUOI_DUNG',
    collection: 'Nguoi_dung',
    ma: doc.maNguoiDung,
    truoc: cur ? { maVaiTro: cur.maVaiTro, trangThai: cur.trangThai } : null,
    sau: { maVaiTro: doc.maVaiTro, trangThai: doc.trangThai },
  })
  return doc
}

/**
 * Chủ cửa hàng đặt mật khẩu tạm cho nhân viên (chủ dự án chốt 16/11/2026): lưu hash (băm ngoài giao dịch), bắt đổi ở
 * lần đăng nhập đầu, tài khoản chờ kích hoạt → hoạt động. Mọi phiên cũ của người đó mất hiệu lực (hash đổi).
 */
export function setTemporaryPassword(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  matKhauHash: string,
): NguoiDungRecord {
  const cur = tx.all('Nguoi_dung').find((u) => u.maNguoiDung === ma)
  if (!cur) throw new BusinessError(404, 'KHONG_TIM_THAY_NGUOI_DUNG', `Không tìm thấy người dùng ${ma}`)
  if (cur.maNguoiDung === ctx.maNguoiDung)
    throw invalid('Không đặt mật khẩu tạm cho chính mình — dùng "Đổi mật khẩu"', {
      truongLoi: { matKhauTam: 'Dùng Đổi mật khẩu' },
    })
  if (cur.trangThai === 'KHOA')
    throw invalid('Tài khoản đang bị khóa — mở khóa trước khi đặt mật khẩu', {
      truongLoi: { matKhauTam: 'Tài khoản đang bị khóa' },
    })
  const doc: NguoiDungRecord = {
    ...cur,
    matKhauHash,
    batBuocDoiMatKhau: true,
    trangThai: cur.trangThai === 'CHO_KICH_HOAT' ? 'HOAT_DONG' : cur.trangThai,
  }
  tx.put('Nguoi_dung', doc)
  audit(tx, ctx, {
    hanhDong: 'DAT_MAT_KHAU_TAM',
    collection: 'Nguoi_dung',
    ma,
    truoc: { trangThai: cur.trangThai },
    sau: { trangThai: doc.trangThai, batBuocDoiMatKhau: true },
  })
  return doc
}

// ---------------------------------------------------------------- Thương hiệu (DMC-03)
export function saveThuongHieu(
  tx: Tx,
  ctx: ServiceContext,
  ma: string | null,
  input: ThuongHieuBody & { dangKinhDoanh?: boolean },
): ThuongHieuRecord {
  const all = tx.all('Thuong_hieu')
  const cur = ma ? all.find((t) => t.maThuongHieu === ma) : undefined
  if (ma && !cur)
    throw new BusinessError(404, 'KHONG_TIM_THAY_THUONG_HIEU', `Không tìm thấy thương hiệu ${ma}`)
  const ten = input.tenThuongHieu.trim().replace(/\s+/g, ' ')
  if (!ten || ten.length > 100)
    throw invalid('Tên dài 1–100 ký tự', { truongLoi: { tenThuongHieu: 'Tên dài 1–100 ký tự' } })
  if (all.some((t) => t.maThuongHieu !== ma && normalizeVi(t.tenThuongHieu) === normalizeVi(ten)))
    throw invalid('Đã có thương hiệu cùng tên', {
      truongLoi: { tenThuongHieu: 'Đã có thương hiệu cùng tên' },
    })
  let code = cur?.maThuongHieu
  if (!code) {
    const base = `TH_${
      normalizeVi(ten)
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'MOI'
    }`
    code = base
    for (let i = 2; all.some((t) => t.maThuongHieu === code); i++) code = `${base}_${i}`
  }
  const doc: ThuongHieuRecord = {
    _id: cur?._id ?? newObjectId(new Date(ctx.now)),
    maThuongHieu: code,
    tenThuongHieu: ten,
    laNhanHangRieng: input.laNhanHangRieng,
    dangKinhDoanh: input.dangKinhDoanh ?? cur?.dangKinhDoanh ?? true,
    ngayTao: cur?.ngayTao ?? ctx.now,
  }
  tx.put('Thuong_hieu', doc)
  audit(tx, ctx, {
    hanhDong: cur ? 'SUA_THUONG_HIEU' : 'TAO_THUONG_HIEU',
    collection: 'Thuong_hieu',
    ma: code,
    sau: { ten },
  })
  return doc
}

/**
 * Đổi phương pháp dự báo chính của AI-01 (DMC-22 — chủ dự án chốt 17/11/2026: AI chỉ BÁO khi một phương pháp đạt điều
 * kiện, quản lý bật mới dùng). Khác trung bình 14 ngày → phải nằm trong danh sách đạt điều kiện của bảng điểm AI-01 mới
 * nhất (`datDieuKien`); về trung bình 14 ngày luôn được. AI đọc field này ở lần chạy sau.
 */
export function doiPhuongPhapDuBao(
  tx: Tx,
  ctx: ServiceContext,
  phuongPhapDuBao: PhuongPhapDuBao,
  datDieuKien: readonly PhuongPhapDuBao[],
): CauHinhRecord {
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  if (!PHUONG_PHAP_DU_BAO.includes(phuongPhapDuBao)) throw invalid('Phương pháp dự báo không hợp lệ')
  if (phuongPhapDuBao !== 'BASELINE_MA14' && !datDieuKien.includes(phuongPhapDuBao)) {
    throw new BusinessError(
      409,
      'PHUONG_PHAP_CHUA_DAT_DIEU_KIEN',
      'Phương pháp này chưa đạt điều kiện trên bảng điểm AI-01 (cần ≥ 8 tuần hóa đơn, sai số thấp hơn trung bình 14 ngày ít nhất 5%, lệch ≤ 5%, độ phủ P90 0,85–0,95)',
      { datDieuKien },
    )
  }
  const truoc = cur.ai.phuongPhapDuBao ?? 'BASELINE_MA14'
  if (truoc === phuongPhapDuBao) return cur
  const doc: CauHinhRecord = {
    ...cur,
    ai: { ...cur.ai, phuongPhapDuBao, ngayDoiPhuongPhap: ctx.now, nguoiDoiPhuongPhap: ctx.maNguoiDung },
    ngayCapNhat: ctx.now,
  }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'DOI_PHUONG_PHAP_DU_BAO',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { phuongPhapDuBao: truoc },
    sau: { phuongPhapDuBao },
  })
  return doc
}
