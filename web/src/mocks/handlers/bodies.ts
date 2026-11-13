/**
 * Kiểm tra KIỂU của body ở biên API (CLAUDE.md §4: validate input ở biên API) trước khi tới lớp dịch vụ.
 * Sai kiểu → 400 THAM_SO_KHONG_HOP_LE. Quy tắc nghiệp vụ (giá, biên, mã vạch…) do lớp dịch vụ kiểm.
 */
import type {
  CapNhatGiaBody,
  PhieuKiemKhoBody,
  PhieuXuatHuyBody,
  SanPhamInput,
  SanPhamUpdateBody,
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
      need(isObj(c) && str(c.maSKU) && str(c.maLoHang) && str(c.tonThucTe), `chiTiet.${i}`)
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
