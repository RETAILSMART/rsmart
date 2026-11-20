/**
 * Kiểm tra KIỂU của body ở biên API (CLAUDE.md §4: validate input ở biên API) trước khi tới lớp dịch vụ.
 * Sai kiểu → 400 THAM_SO_KHONG_HOP_LE. Quy tắc nghiệp vụ (giá, biên, mã vạch…) do lớp dịch vụ kiểm.
 */
import type {
  CapNhatGiaBody,
  DatHangNhapBody,
  HoaDonBody,
  KhachHangBody,
  KhuyenMaiBody,
  NccSanPhamBody,
  NhaCungCapBody,
  NhomKhachHangBody,
  PhieuNhapBody,
  PhieuThuChiBody,
  ThanhToanNccBody,
  TraHangNhapBody,
  KetCaBody,
  MoCaBody,
  PhieuKiemKhoBody,
  PhieuXuatHuyBody,
  SanPhamInput,
  SanPhamUpdateBody,
  TraHangBody,
} from '../../api/types.ts'

type Parsed<T> = T | { error: string }
type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => typeof v === 'string'
const strOrNull = (v: unknown) => v === null || typeof v === 'string'
const int = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v)
const bool = (v: unknown) => typeof v === 'boolean'

class ShapeError extends Error {}
function need(ok: boolean, field: string): void {
  if (!ok) throw new ShapeError(`Trường "${field}" sai kiểu dữ liệu`)
}
function guard<T>(fn: () => T): Parsed<T> {
  try {
    return fn()
  } catch (e) {
    if (e instanceof ShapeError) return { error: e.message }
    throw e
  }
}

export function parseSanPhamInput(b: Obj): Parsed<SanPhamInput> {
  return guard(() => {
    need(str(b.tenSanPham), 'tenSanPham')
    need(strOrNull(b.maVach), 'maVach')
    need(Array.isArray(b.maVachPhu) && b.maVachPhu.every(str), 'maVachPhu')
    need(strOrNull(b.maPLU), 'maPLU')
    need(str(b.maDanhMuc), 'maDanhMuc')
    need(strOrNull(b.maThuongHieu), 'maThuongHieu')
    need(str(b.maDonVi), 'maDonVi')
    need(Array.isArray(b.donViQuyDoi), 'donViQuyDoi')
    for (const [i, d] of (b.donViQuyDoi as unknown[]).entries()) {
      need(
        isObj(d) && str(d.maDonVi) && str(d.heSoQuyDoi) && int(d.giaBan) && strOrNull(d.maVach),
        `donViQuyDoi.${i}`,
      )
    }
    need(int(b.giaBan), 'giaBan')
    need(int(b.giaVonThamKhao), 'giaVonThamKhao')
    need(strOrNull(b.quyCach), 'quyCach')
    need(bool(b.theoDoiHanSuDung), 'theoDoiHanSuDung')
    need(bool(b.deHong), 'deHong')
    need(['THUONG', 'MAT', 'DONG_LANH'].includes(b.dieuKienBaoQuan as string), 'dieuKienBaoQuan')
    need(b.soNgayCanhBaoHSD === null || int(b.soNgayCanhBaoHSD), 'soNgayCanhBaoHSD')
    need(b.thueSuatGTGT === null || [0, 5, 8, 10].includes(b.thueSuatGTGT as number), 'thueSuatGTGT')
    need(strOrNull(b.moTa), 'moTa')
    need(bool(b.dangKinhDoanh), 'dangKinhDoanh')
    need(strOrNull(b.mucTonToiThieu), 'mucTonToiThieu')
    need(strOrNull(b.mucTonToiDa), 'mucTonToiDa')
    need(
      b.thanhPhanCombo === undefined ||
        b.thanhPhanCombo === null ||
        (Array.isArray(b.thanhPhanCombo) &&
          b.thanhPhanCombo.every((c) => isObj(c) && str(c.maSKU) && str(c.soLuong))),
      'thanhPhanCombo',
    )
    const d = b as unknown as SanPhamInput
    // Chỉ lấy đúng các field cho phép (bỏ field lạ — giống additionalProperties: false)
    return {
      tenSanPham: d.tenSanPham,
      maVach: d.maVach,
      maVachPhu: d.maVachPhu,
      maPLU: d.maPLU,
      maDanhMuc: d.maDanhMuc,
      maThuongHieu: d.maThuongHieu,
      maDonVi: d.maDonVi,
      donViQuyDoi: d.donViQuyDoi.map((q) => ({
        maDonVi: q.maDonVi,
        heSoQuyDoi: q.heSoQuyDoi,
        giaBan: q.giaBan,
        maVach: q.maVach,
      })),
      giaBan: d.giaBan,
      giaVonThamKhao: d.giaVonThamKhao,
      quyCach: d.quyCach,
      theoDoiHanSuDung: d.theoDoiHanSuDung,
      deHong: d.deHong,
      dieuKienBaoQuan: d.dieuKienBaoQuan,
      soNgayCanhBaoHSD: d.soNgayCanhBaoHSD,
      thueSuatGTGT: d.thueSuatGTGT,
      moTa: d.moTa,
      dangKinhDoanh: d.dangKinhDoanh,
      mucTonToiThieu: d.mucTonToiThieu,
      mucTonToiDa: d.mucTonToiDa,
      ...(d.thanhPhanCombo?.length
        ? { thanhPhanCombo: d.thanhPhanCombo.map((c) => ({ maSKU: c.maSKU, soLuong: c.soLuong })) }
        : {}),
    }
  })
}

export function parseSanPhamUpdate(b: Obj): Parsed<SanPhamUpdateBody> {
  const input = parseSanPhamInput(b)
  if ('error' in input) return input
  if (!str(b.phienBan)) return { error: 'Thiếu "phienBan" (ngayCapNhat của bản đang sửa)' }
  return { ...input, phienBan: b.phienBan as string }
}

export function parseCapNhatGia(b: Obj): Parsed<CapNhatGiaBody> {
  return guard(() => {
    need(Array.isArray(b.thayDoi), 'thayDoi')
    for (const [i, c] of (b.thayDoi as unknown[]).entries()) {
      need(isObj(c) && str(c.maSKU) && str(c.maDonVi) && int(c.giaBan), `thayDoi.${i}`)
    }
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    const d = b as unknown as CapNhatGiaBody
    return {
      thayDoi: d.thayDoi.map((c) => ({ maSKU: c.maSKU, maDonVi: c.maDonVi, giaBan: c.giaBan })),
      ghiChu: d.ghiChu ?? null,
    }
  })
}

export function parseKiemKhoBody(b: Obj): Parsed<PhieuKiemKhoBody> {
  return guard(() => {
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
      need(isObj(c) && str(c.maSKU) && str(c.maLoHang) && strOrNull(c.tonThucTe), `chiTiet.${i}`)
    }
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(bool(b.canBang), 'canBang')
    const d = b as unknown as PhieuKiemKhoBody
    return {
      chiTiet: d.chiTiet.map((c) => ({ maSKU: c.maSKU, maLoHang: c.maLoHang, tonThucTe: c.tonThucTe })),
      ghiChu: d.ghiChu ?? null,
      canBang: d.canBang,
    }
  })
}

export function parseXuatHuyBody(b: Obj): Parsed<PhieuXuatHuyBody> {
  return guard(() => {
    need(['HET_HAN', 'HONG', 'MAT', 'KHAC'].includes(b.lyDo as string), 'lyDo')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
      need(isObj(c) && str(c.maSKU) && str(c.maLoHang) && str(c.soLuongQuyDoi), `chiTiet.${i}`)
    }
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(bool(b.hoanThanh), 'hoanThanh')
    const d = b as unknown as PhieuXuatHuyBody
    return {
      lyDo: d.lyDo,
      chiTiet: d.chiTiet.map((c) => ({
        maSKU: c.maSKU,
        maLoHang: c.maLoHang,
        soLuongQuyDoi: c.soLuongQuyDoi,
      })),
      ghiChu: d.ghiChu ?? null,
      hoanThanh: d.hoanThanh,
    }
  })
}

const PT = ['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU']

export function parseMoCa(b: Obj): Parsed<MoCaBody> {
  return guard(() => {
    need(int(b.tienDauCa), 'tienDauCa')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    return { tienDauCa: b.tienDauCa as number, ghiChu: (b.ghiChu as string | null | undefined) ?? null }
  })
}

export function parseKetCa(b: Obj): Parsed<KetCaBody> {
  return guard(() => {
    need(int(b.tienCuoiCaThucTe), 'tienCuoiCaThucTe')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(b.maNguoiDuyet === undefined || strOrNull(b.maNguoiDuyet), 'maNguoiDuyet')
    need(b.matKhauNguoiDuyet === undefined || strOrNull(b.matKhauNguoiDuyet), 'matKhauNguoiDuyet')
    return {
      tienCuoiCaThucTe: b.tienCuoiCaThucTe as number,
      ghiChu: (b.ghiChu as string | null | undefined) ?? null,
      maNguoiDuyet: (b.maNguoiDuyet as string | null | undefined) ?? null,
      matKhauNguoiDuyet: (b.matKhauNguoiDuyet as string | null | undefined) ?? null,
    }
  })
}

export function parseHoaDonBody(b: Obj): Parsed<HoaDonBody> {
  return guard(() => {
    need(str(b.idempotencyKey), 'idempotencyKey')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
      need(
        isObj(c) && str(c.maSKU) && str(c.maDonVi) && str(c.soLuong) && int(c.donGia) && int(c.giamGiaDong),
        `chiTiet.${i}`,
      )
      const lo = (c as Obj).lo
      need(
        lo === null ||
          lo === undefined ||
          (Array.isArray(lo) && lo.every((x) => isObj(x) && str(x.maLoHang) && str(x.soLuongQuyDoi))),
        `chiTiet.${i}.lo`,
      )
    }
    need(int(b.giamGiaHoaDon), 'giamGiaHoaDon')
    need(Array.isArray(b.thanhToan), 'thanhToan')
    for (const [i, t] of (b.thanhToan as unknown[]).entries()) {
      need(
        isObj(t) &&
          PT.includes(t.phuongThuc as string) &&
          int(t.soTien) &&
          (t.maGiaoDich === undefined || strOrNull(t.maGiaoDich)),
        `thanhToan.${i}`,
      )
    }
    need(b.tienKhachDua === undefined || b.tienKhachDua === null || int(b.tienKhachDua), 'tienKhachDua')
    need(bool(b.xacNhanDoTuoi), 'xacNhanDoTuoi')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(b.maKhachHang === undefined || strOrNull(b.maKhachHang), 'maKhachHang')
    need(b.banOffline === undefined || bool(b.banOffline), 'banOffline')
    need(b.thoiDiemBan === undefined || strOrNull(b.thoiDiemBan), 'thoiDiemBan')
    need(
      b.maDatHang === undefined ||
        b.maDatHang === null ||
        (str(b.maDatHang) && /^DH\d{6}$/.test(b.maDatHang as string)),
      'maDatHang',
    )
    const d = b as unknown as HoaDonBody
    // Đo chạy thử (DMC-25): số sai thì bỏ qua, không chặn bán
    const giay = b.thoiGianBanGiay
    const thoiGianBanGiay =
      typeof giay === 'number' && Number.isInteger(giay) && giay >= 0 && giay <= 86_400 ? giay : null
    return {
      thoiGianBanGiay,
      ...(d.banOffline ? { banOffline: true, thoiDiemBan: d.thoiDiemBan ?? null } : {}),
      ...(d.maDatHang ? { maDatHang: d.maDatHang } : {}),
      maKhachHang: d.maKhachHang ?? null,
      idempotencyKey: d.idempotencyKey,
      chiTiet: d.chiTiet.map((c) => ({
        maSKU: c.maSKU,
        maDonVi: c.maDonVi,
        soLuong: c.soLuong,
        donGia: c.donGia,
        giamGiaDong: c.giamGiaDong,
        lo: c.lo ? c.lo.map((x) => ({ maLoHang: x.maLoHang, soLuongQuyDoi: x.soLuongQuyDoi })) : null,
      })),
      giamGiaHoaDon: d.giamGiaHoaDon,
      thanhToan: d.thanhToan.map((t) => ({
        phuongThuc: t.phuongThuc,
        soTien: t.soTien,
        maGiaoDich: t.maGiaoDich ?? null,
      })),
      tienKhachDua: d.tienKhachDua ?? null,
      xacNhanDoTuoi: d.xacNhanDoTuoi,
      ghiChu: d.ghiChu ?? null,
    }
  })
}

export function parseTraHangBody(b: Obj): Parsed<TraHangBody> {
  return guard(() => {
    need(str(b.idempotencyKey), 'idempotencyKey')
    need(str(b.maHoaDonGoc), 'maHoaDonGoc')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
      need(isObj(c) && int(c.dong) && str(c.soLuong) && bool(c.nhapLaiKho), `chiTiet.${i}`)
    }
    need(PT.includes(b.phuongThucHoan as string), 'phuongThucHoan')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    const d = b as unknown as TraHangBody
    return {
      idempotencyKey: d.idempotencyKey,
      maHoaDonGoc: d.maHoaDonGoc,
      chiTiet: d.chiTiet.map((c) => ({ dong: c.dong, soLuong: c.soLuong, nhapLaiKho: c.nhapLaiKho })),
      phuongThucHoan: d.phuongThucHoan,
      ghiChu: d.ghiChu ?? null,
    }
  })
}

// ===================================================================== Sprint UI-3
const intOrNull = (v: unknown) => v === null || int(v)
const strArr = (v: unknown) => Array.isArray(v) && v.every(str)
const intArrOrNull = (v: unknown) => v === null || (Array.isArray(v) && v.every(int))
const dateOrNull = strOrNull

export function parseNhaCungCapBody(b: Obj): Parsed<NhaCungCapBody> {
  return guard(() => {
    need(str(b.tenNhaCungCap), 'tenNhaCungCap')
    for (const k of ['soDienThoai', 'email', 'diaChi', 'maSoThue', 'ghiChu'])
      need(b[k] === undefined || strOrNull(b[k]), k)
    need(bool(b.dangHopTac), 'dangHopTac')
    const v = (k: string) => (b[k] as string | null | undefined) ?? null
    return {
      tenNhaCungCap: b.tenNhaCungCap as string,
      soDienThoai: v('soDienThoai'),
      email: v('email'),
      diaChi: v('diaChi'),
      maSoThue: v('maSoThue'),
      dangHopTac: b.dangHopTac as boolean,
      ghiChu: v('ghiChu'),
    }
  })
}

export function parseNccSanPhamBody(b: Obj): Parsed<NccSanPhamBody> {
  return guard(() => {
    need(str(b.maSKU), 'maSKU')
    need(str(b.maDonViNhap), 'maDonViNhap')
    need(intOrNull(b.giaNhapGanNhat), 'giaNhapGanNhat')
    need(strOrNull(b.moq), 'moq')
    need(strOrNull(b.quyCachDongGoi), 'quyCachDongGoi')
    need(intOrNull(b.leadTimeNgay), 'leadTimeNgay')
    need(['CONTRACTED', 'ESTIMATED', 'UNKNOWN'].includes(b.nguonLeadTime as string), 'nguonLeadTime')
    need(intArrOrNull(b.lichGiao), 'lichGiao')
    need(bool(b.laNhaCungCapChinh), 'laNhaCungCapChinh')
    const d = b as unknown as NccSanPhamBody
    return {
      maSKU: d.maSKU,
      maDonViNhap: d.maDonViNhap,
      giaNhapGanNhat: d.giaNhapGanNhat,
      moq: d.moq,
      quyCachDongGoi: d.quyCachDongGoi,
      leadTimeNgay: d.leadTimeNgay,
      nguonLeadTime: d.nguonLeadTime,
      lichGiao: d.lichGiao,
      laNhaCungCapChinh: d.laNhaCungCapChinh,
    }
  })
}

export function parseThanhToanNcc(b: Obj): Parsed<ThanhToanNccBody> {
  return guard(() => {
    need(int(b.soTien), 'soTien')
    need(['TIEN_MAT', 'CHUYEN_KHOAN'].includes(b.phuongThuc as string), 'phuongThuc')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    return {
      soTien: b.soTien as number,
      phuongThuc: b.phuongThuc as ThanhToanNccBody['phuongThuc'],
      ghiChu: (b.ghiChu as string | null | undefined) ?? null,
    }
  })
}

export function parseKhachHangBody(b: Obj): Parsed<KhachHangBody> {
  return guard(() => {
    need(str(b.tenKhachHang), 'tenKhachHang')
    for (const k of ['soDienThoai', 'maNhom', 'ngaySinh', 'diaChi', 'email', 'ghiChu'])
      need(b[k] === undefined || strOrNull(b[k]), k)
    need(
      b.gioiTinh === undefined || b.gioiTinh === null || ['NAM', 'NU', 'KHAC'].includes(b.gioiTinh as string),
      'gioiTinh',
    )
    need(b.dangHoatDong === undefined || bool(b.dangHoatDong), 'dangHoatDong')
    const v = (k: string) => (b[k] as string | null | undefined) ?? null
    return {
      tenKhachHang: b.tenKhachHang as string,
      soDienThoai: v('soDienThoai'),
      maNhom: v('maNhom'),
      gioiTinh: (b.gioiTinh as KhachHangBody['gioiTinh'] | undefined) ?? null,
      ngaySinh: v('ngaySinh'),
      diaChi: v('diaChi'),
      email: v('email'),
      ghiChu: v('ghiChu'),
      dangHoatDong: (b.dangHoatDong as boolean | undefined) ?? true,
    }
  })
}

export function parseNhomKhachHangBody(b: Obj): Parsed<NhomKhachHangBody> {
  return guard(() => {
    need(str(b.tenNhom), 'tenNhom')
    need(b.moTa === undefined || strOrNull(b.moTa), 'moTa')
    return { tenNhom: b.tenNhom as string, moTa: (b.moTa as string | null | undefined) ?? null }
  })
}

export function parseDatHangNhapBody(b: Obj): Parsed<DatHangNhapBody> {
  return guard(() => {
    need(str(b.maNhaCungCap), 'maNhaCungCap')
    need(dateOrNull(b.ngayDuKienGiao), 'ngayDuKienGiao')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries())
      need(
        isObj(c) && str(c.maSKU) && str(c.maDonVi) && str(c.soLuong) && int(c.donGiaDuKien),
        `chiTiet.${i}`,
      )
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(['NHAP', 'DA_GUI'].includes(b.trangThai as string), 'trangThai')
    const d = b as unknown as DatHangNhapBody
    return {
      maNhaCungCap: d.maNhaCungCap,
      ngayDuKienGiao: d.ngayDuKienGiao,
      chiTiet: d.chiTiet.map((c) => ({
        maSKU: c.maSKU,
        maDonVi: c.maDonVi,
        soLuong: c.soLuong,
        donGiaDuKien: c.donGiaDuKien,
      })),
      ghiChu: d.ghiChu ?? null,
      trangThai: d.trangThai,
    }
  })
}

export function parsePhieuNhapBody(b: Obj): Parsed<PhieuNhapBody> {
  return guard(() => {
    need(str(b.maNhaCungCap), 'maNhaCungCap')
    need(b.maDatHangNhap === undefined || strOrNull(b.maDatHangNhap), 'maDatHangNhap')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries()) {
      need(
        isObj(c) &&
          str(c.maSKU) &&
          str(c.maDonVi) &&
          str(c.soLuong) &&
          int(c.donGia) &&
          int(c.giamGia) &&
          dateOrNull(c.ngaySanXuat) &&
          dateOrNull(c.hanSuDung) &&
          (c.soLoNhaSanXuat === undefined || strOrNull(c.soLoNhaSanXuat)),
        `chiTiet.${i}`,
      )
    }
    need(int(b.giamGiaPhieu), 'giamGiaPhieu')
    need(int(b.chiPhiNhap), 'chiPhiNhap')
    need(int(b.daTra), 'daTra')
    need(['TIEN_MAT', 'CHUYEN_KHOAN'].includes(b.phuongThucTra as string), 'phuongThucTra')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    need(bool(b.hoanThanh), 'hoanThanh')
    const d = b as unknown as PhieuNhapBody
    return {
      maNhaCungCap: d.maNhaCungCap,
      maDatHangNhap: d.maDatHangNhap ?? null,
      chiTiet: d.chiTiet.map((c) => ({
        maSKU: c.maSKU,
        maDonVi: c.maDonVi,
        soLuong: c.soLuong,
        donGia: c.donGia,
        giamGia: c.giamGia,
        ngaySanXuat: c.ngaySanXuat,
        hanSuDung: c.hanSuDung,
        soLoNhaSanXuat: c.soLoNhaSanXuat ?? null,
      })),
      giamGiaPhieu: d.giamGiaPhieu,
      chiPhiNhap: d.chiPhiNhap,
      daTra: d.daTra,
      phuongThucTra: d.phuongThucTra,
      ghiChu: d.ghiChu ?? null,
      hoanThanh: d.hoanThanh,
    }
  })
}

export function parseTraHangNhapBody(b: Obj): Parsed<TraHangNhapBody> {
  return guard(() => {
    need(str(b.maNhaCungCap), 'maNhaCungCap')
    need(b.maPhieuNhapGoc === undefined || strOrNull(b.maPhieuNhapGoc), 'maPhieuNhapGoc')
    need(Array.isArray(b.chiTiet), 'chiTiet')
    for (const [i, c] of (b.chiTiet as unknown[]).entries())
      need(isObj(c) && str(c.maLoHang) && str(c.soLuongQuyDoi) && int(c.donGiaTra), `chiTiet.${i}`)
    need(int(b.nccDaHoanTien), 'nccDaHoanTien')
    need(['TIEN_MAT', 'CHUYEN_KHOAN'].includes(b.phuongThucHoan as string), 'phuongThucHoan')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    const d = b as unknown as TraHangNhapBody
    return {
      maNhaCungCap: d.maNhaCungCap,
      maPhieuNhapGoc: d.maPhieuNhapGoc ?? null,
      chiTiet: d.chiTiet.map((c) => ({
        maLoHang: c.maLoHang,
        soLuongQuyDoi: c.soLuongQuyDoi,
        donGiaTra: c.donGiaTra,
      })),
      nccDaHoanTien: d.nccDaHoanTien,
      phuongThucHoan: d.phuongThucHoan,
      ghiChu: d.ghiChu ?? null,
    }
  })
}

const HINH_THUC = [
  'GIAM_GIA_HANG',
  'GIAM_GIA_HOA_DON',
  'MUA_HANG_TANG_HANG',
  'GIA_THEO_SO_LUONG',
  'TANG_DIEM',
]

/** Body khuyến mại (dùng cho cả xem trước — `kichHoat` không bắt buộc ở đó). */
export function parseKhuyenMaiBody(b: Obj, requireKichHoat = true): Parsed<KhuyenMaiBody> {
  return guard(() => {
    need(str(b.tenKhuyenMai), 'tenKhuyenMai')
    need(b.moTa === undefined || strOrNull(b.moTa), 'moTa')
    need(HINH_THUC.includes(b.hinhThuc as string), 'hinhThuc')
    const a = b.apDungCho
    need(
      isObj(a) &&
        ['TAT_CA', 'DANH_MUC', 'SAN_PHAM'].includes(a.loai as string) &&
        strArr(a.maDanhMuc) &&
        bool(a.baoGomDanhMucCon) &&
        strArr(a.maDanhMucLoaiTru) &&
        strArr(a.maSKU),
      'apDungCho',
    )
    const dk = b.dieuKien
    need(isObj(dk) && strOrNull(dk.soLuongToiThieuMoiDong) && intOrNull(dk.giaTriDonToiThieu), 'dieuKien')
    const u = b.uuDai
    need(
      isObj(u) &&
        strOrNull(u.phanTramGiam) &&
        intOrNull(u.soTienGiam) &&
        intOrNull(u.giamToiDaMoiDong) &&
        intOrNull(u.giamToiDaHoaDon) &&
        (u.hangTang === null ||
          (Array.isArray(u.hangTang) && u.hangTang.every((g) => isObj(g) && str(g.maSKU) && str(g.soLuong)))),
      'uuDai',
    )
    need(str(b.tuNgay), 'tuNgay')
    need(str(b.denNgay), 'denNgay')
    const l = b.lichApDung
    need(
      isObj(l) &&
        intArrOrNull(l.thuTrongTuan) &&
        (l.khungGio === null ||
          (Array.isArray(l.khungGio) && l.khungGio.every((k) => isObj(k) && str(k.tu) && str(k.den)))),
      'lichApDung',
    )
    need(b.nhomKhachHangApDung === null || strArr(b.nhomKhachHangApDung), 'nhomKhachHangApDung')
    need(bool(b.choPhepCongDon), 'choPhepCongDon')
    need(int(b.uuTien), 'uuTien')
    need(intOrNull(b.gioiHanLuotMoiKhach), 'gioiHanLuotMoiKhach')
    need(intOrNull(b.tongLuotToiDa), 'tongLuotToiDa')
    need(requireKichHoat ? bool(b.kichHoat) : b.kichHoat === undefined || bool(b.kichHoat), 'kichHoat')
    const d = b as unknown as KhuyenMaiBody
    return {
      tenKhuyenMai: d.tenKhuyenMai,
      moTa: d.moTa ?? null,
      hinhThuc: d.hinhThuc,
      apDungCho: {
        loai: d.apDungCho.loai,
        maDanhMuc: d.apDungCho.maDanhMuc,
        baoGomDanhMucCon: d.apDungCho.baoGomDanhMucCon,
        maDanhMucLoaiTru: d.apDungCho.maDanhMucLoaiTru,
        maSKU: d.apDungCho.maSKU,
      },
      dieuKien: {
        soLuongToiThieuMoiDong: d.dieuKien.soLuongToiThieuMoiDong,
        giaTriDonToiThieu: d.dieuKien.giaTriDonToiThieu,
      },
      uuDai: {
        phanTramGiam: d.uuDai.phanTramGiam,
        soTienGiam: d.uuDai.soTienGiam,
        giamToiDaMoiDong: d.uuDai.giamToiDaMoiDong,
        giamToiDaHoaDon: d.uuDai.giamToiDaHoaDon,
        hangTang: d.uuDai.hangTang
          ? d.uuDai.hangTang.map((g) => ({ maSKU: g.maSKU, soLuong: g.soLuong }))
          : null,
      },
      tuNgay: d.tuNgay,
      denNgay: d.denNgay,
      lichApDung: {
        thuTrongTuan: d.lichApDung.thuTrongTuan,
        khungGio: d.lichApDung.khungGio ? d.lichApDung.khungGio.map((k) => ({ tu: k.tu, den: k.den })) : null,
      },
      nhomKhachHangApDung: d.nhomKhachHangApDung,
      choPhepCongDon: d.choPhepCongDon,
      uuTien: d.uuTien,
      gioiHanLuotMoiKhach: d.gioiHanLuotMoiKhach,
      tongLuotToiDa: d.tongLuotToiDa,
      kichHoat: d.kichHoat ?? false,
    }
  })
}

export function parsePhieuThuChiBody(b: Obj): Parsed<PhieuThuChiBody> {
  return guard(() => {
    need(['THU', 'CHI'].includes(b.loaiPhieu as string), 'loaiPhieu')
    need(str(b.nhomThuChi), 'nhomThuChi')
    need(PT.includes(b.phuongThuc as string), 'phuongThuc')
    need(int(b.soTien), 'soTien')
    const dt = b.doiTac
    need(
      dt === null ||
        dt === undefined ||
        (isObj(dt) &&
          ['KHACH_HANG', 'NHA_CUNG_CAP', 'NHAN_VIEN', 'KHAC'].includes(dt.loai as string) &&
          strOrNull(dt.ma ?? null) &&
          strOrNull(dt.ten ?? null)),
      'doiTac',
    )
    need(bool(b.hachToanKetQuaKinhDoanh), 'hachToanKetQuaKinhDoanh')
    need(b.ghiChu === undefined || strOrNull(b.ghiChu), 'ghiChu')
    const d = b as unknown as PhieuThuChiBody
    return {
      loaiPhieu: d.loaiPhieu,
      nhomThuChi: d.nhomThuChi,
      phuongThuc: d.phuongThuc,
      soTien: d.soTien,
      doiTac: d.doiTac ? { loai: d.doiTac.loai, ma: d.doiTac.ma ?? null, ten: d.doiTac.ten ?? null } : null,
      hachToanKetQuaKinhDoanh: d.hachToanKetQuaKinhDoanh,
      ghiChu: d.ghiChu ?? null,
    }
  })
}
