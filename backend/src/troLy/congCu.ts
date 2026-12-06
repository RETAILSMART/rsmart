/**
 * Trợ lý RSMart · C3 — công cụ CHỈ ĐỌC cho Claude. Mỗi công cụ là một API GET đã có, gọi bằng CHÍNH phiên đăng nhập của
 * người hỏi (cookie) qua cùng bộ handler với giao diện → máy chủ tự kiểm quyền và tự ẩn giá vốn / lãi gộp khi thiếu
 * quyền. Không có công cụ ghi, không có công cụ đọc khách hàng. Kết quả đi qua `lamSach` (bỏ thông tin cá nhân, rút gọn)
 * trước khi gửi cho Claude.
 *
 * Chỉ đưa cho Claude các công cụ người hỏi có quyền (giảm gọi thừa); máy chủ vẫn kiểm quyền lần nữa ở từng API.
 */
import type Anthropic from '@anthropic-ai/sdk'
import type { Quyen } from '../../../frontend/src/api/types.ts'
import { lamSach } from './anDanh.ts'

/** Gọi một API GET của RSMart bằng phiên người hỏi. */
export type GoiApi = (
  duongDan: string,
  query?: Record<string, string | number | boolean | null | undefined>,
) => Promise<{ status: number; body: unknown }>

export interface ManHinh {
  nhan: string
  duongDan: string
}

export interface CongCu {
  ten: string
  moTa: string
  /** Thuộc tính của input (mọi thuộc tính đều bắt buộc — strict; tùy chọn = cho phép null). */
  thamSo: Record<string, Record<string, unknown>>
  /** Cần đủ các quyền này mới đưa công cụ cho Claude. */
  quyen: Quyen[]
  manHinh: ManHinh
  chay: (input: Record<string, unknown>, goi: GoiApi) => Promise<unknown>
}

const NGAY = { type: 'string', description: 'Ngày YYYY-MM-DD (giờ Việt Nam).' }
const chuoiHoacNull = (moTa: string) => ({ anyOf: [{ type: 'string' }, { type: 'null' }], description: moTa })
const loaiHoacNull = (vals: string[], moTa: string) => ({
  anyOf: [{ type: 'string', enum: vals }, { type: 'null' }],
  description: moTa,
})

/** Lỗi API → kết quả công cụ có `is_error` (Claude đọc được lý do, không lộ chi tiết kỹ thuật). */
export class LoiCongCu extends Error {}

function laySo(r: { status: number; body: unknown }): unknown {
  if (r.status === 200) return r.body
  const code = (r.body as { error?: { code?: string; message?: string } } | null)?.error
  if (r.status === 403)
    throw new LoiCongCu(
      'Người hỏi KHÔNG CÓ QUYỀN xem dữ liệu này — hãy nói rõ là vai trò của họ chưa có quyền.',
    )
  if (code?.code === 'CHUA_CO_DAU_RA_AI') throw new LoiCongCu('AI chưa có kết quả (chưa chạy lần nào).')
  throw new LoiCongCu(`Không lấy được số liệu (${r.status}${code?.message ? `: ${code.message}` : ''}).`)
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

export const CONG_CU: readonly CongCu[] = [
  {
    ten: 'tim_hang_hoa',
    moTa: 'Tìm mặt hàng theo tên (không dấu cũng được) / mã; trả giá bán, tồn có thể bán, đơn vị. Lọc được hàng hết, dưới định mức, sắp hết hạn.',
    thamSo: {
      tuKhoa: chuoiHoacNull('Tên hoặc mã hàng; null = không lọc theo tên.'),
      tonKho: loaiHoacNull(['CON_HANG', 'HET_HANG', 'DUOI_DINH_MUC'], 'Lọc theo tồn kho.'),
      hanDung: loaiHoacNull(['SAP_HET_HAN', 'CO_LO_HET_HAN'], 'Lọc theo hạn dùng.'),
    },
    quyen: ['HANG_HOA_XEM'],
    manHinh: { nhan: 'Hàng hóa', duongDan: '/hang-hoa' },
    chay: async (i, goi) =>
      laySo(
        await goi('/san-pham', {
          q: str(i.tuKhoa),
          tonKho: str(i.tonKho),
          hanDung: str(i.hanDung),
          dangKinhDoanh: true,
          pageSize: 10,
        }),
      ),
  },
  {
    ten: 'chi_tiet_hang_hoa',
    moTa: 'Chi tiết một mặt hàng theo mã SKU (lấy mã từ tim_hang_hoa): giá theo đơn vị, tồn, định mức, giá vốn (nếu có quyền).',
    thamSo: { maSKU: { type: 'string', description: 'Mã hàng, ví dụ SP000201.' } },
    quyen: ['HANG_HOA_XEM'],
    manHinh: { nhan: 'Hàng hóa', duongDan: '/hang-hoa' },
    chay: async (i, goi) => laySo(await goi(`/san-pham/${encodeURIComponent(String(i.maSKU ?? ''))}`)),
  },
  {
    ten: 'lo_hang',
    moTa: 'Các lô còn tồn (số lượng, hạn sử dụng) — theo mặt hàng hoặc theo tình trạng hạn.',
    thamSo: {
      maSKU: chuoiHoacNull('Mã hàng; null = mọi mặt hàng.'),
      hanDung: loaiHoacNull(['HET_HAN', 'SAP_HET_HAN', 'CON_HAN'], 'Lọc theo hạn.'),
    },
    quyen: ['HANG_HOA_XEM'],
    manHinh: { nhan: 'Hàng hóa', duongDan: '/hang-hoa' },
    chay: async (i, goi) =>
      laySo(
        await goi('/lo-hang', { maSKU: str(i.maSKU), hanDung: str(i.hanDung), conTon: true, pageSize: 20 }),
      ),
  },
  {
    ten: 'khuyen_mai_dang_ap_dung',
    moTa: 'Các chương trình khuyến mại đang áp dụng lúc này.',
    thamSo: {},
    quyen: ['BAN_HANG'],
    manHinh: { nhan: 'Khuyến mại', duongDan: '/khuyen-mai' },
    chay: async (_i, goi) => laySo(await goi('/khuyen-mai/dang-ap-dung')),
  },
  {
    ten: 'bao_cao_ban_hang',
    moTa: 'Doanh thu, trả hàng, doanh thu thuần, số hóa đơn (và lãi gộp nếu có quyền) theo từng ngày trong khoảng ngày.',
    thamSo: { tuNgay: NGAY, denNgay: NGAY },
    quyen: ['BAO_CAO_XEM'],
    manHinh: { nhan: 'Báo cáo bán hàng', duongDan: '/bao-cao/ban-hang' },
    chay: async (i, goi) =>
      laySo(await goi('/bao-cao/ban-hang', { tuNgay: str(i.tuNgay), denNgay: str(i.denNgay), nhom: 'ngay' })),
  },
  {
    ten: 'bao_cao_hang_hoa',
    moTa: 'Bán hàng theo mặt hàng trong khoảng ngày (số lượng, doanh thu, lãi gộp nếu có quyền). phan=DAU: bán nhiều nhất; phan=CUOI: bán ít nhất (bán chậm).',
    thamSo: {
      tuNgay: NGAY,
      denNgay: NGAY,
      sapXep: { type: 'string', enum: ['doanhThu', 'soLuong', 'laiGop'], description: 'Tiêu chí xếp hạng.' },
      phan: { type: 'string', enum: ['DAU', 'CUOI'], description: 'Đầu bảng (nhiều nhất) hay cuối bảng.' },
      tuKhoa: chuoiHoacNull('Lọc theo tên / mã hàng; null = mọi mặt hàng.'),
    },
    quyen: ['BAO_CAO_XEM'],
    manHinh: { nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' },
    chay: async (i, goi) => {
      const q = {
        tuNgay: str(i.tuNgay),
        denNgay: str(i.denNgay),
        orderBy: str(i.sapXep) ?? 'doanhThu',
        q: str(i.tuKhoa),
        pageSize: 15,
      }
      const dau = laySo(await goi('/bao-cao/hang-hoa', q)) as { meta?: { total?: number } }
      const tong = dau.meta?.total ?? 0
      if (i.phan !== 'CUOI' || tong <= 15) return dau
      return laySo(await goi('/bao-cao/hang-hoa', { ...q, currentItem: Math.max(0, tong - 15) }))
    },
  },
  {
    ten: 'bao_cao_cuoi_ngay',
    moTa: 'Báo cáo cuối ngày của một ngày: số hóa đơn, doanh thu, thu chi, theo phương thức thanh toán.',
    thamSo: { ngay: NGAY },
    quyen: ['BAO_CAO_XEM'],
    manHinh: { nhan: 'Báo cáo cuối ngày', duongDan: '/bao-cao/cuoi-ngay' },
    chay: async (i, goi) => laySo(await goi('/bao-cao/cuoi-ngay', { ngay: str(i.ngay) })),
  },
  {
    ten: 'khach_hoi_het_hang',
    moTa: 'Số lần khách hỏi mua mà cửa hàng hết hàng / không bán, trong khoảng ngày.',
    thamSo: { tuNgay: NGAY, denNgay: NGAY },
    quyen: ['BAO_CAO_XEM'],
    manHinh: { nhan: 'Khách hỏi mà hết hàng', duongDan: '/bao-cao/khach-hoi-het-hang' },
    chay: async (i, goi) =>
      laySo(await goi('/bao-cao/khach-hoi-het-hang', { tuNgay: str(i.tuNgay), denNgay: str(i.denNgay) })),
  },
  {
    ten: 'cong_no_nha_cung_cap',
    moTa: 'Nhà cung cấp còn nợ (cửa hàng còn phải trả) và tổng công nợ.',
    thamSo: {},
    quyen: ['NHA_CUNG_CAP_QUAN_LY'],
    manHinh: { nhan: 'Nhà cung cấp', duongDan: '/doi-tac/nha-cung-cap' },
    chay: async (_i, goi) => laySo(await goi('/nha-cung-cap', { conNo: true, pageSize: 20 })),
  },
  {
    ten: 'so_quy',
    moTa: 'Sổ quỹ trong khoảng ngày: quỹ đầu kỳ, tổng thu, tổng chi, tồn cuối kỳ, các phiếu gần nhất. loaiQuy: TIEN_MAT hoặc NGAN_HANG, null = mọi quỹ.',
    thamSo: {
      tuNgay: NGAY,
      denNgay: NGAY,
      loaiQuy: loaiHoacNull(['TIEN_MAT', 'NGAN_HANG'], 'Quỹ.'),
    },
    quyen: ['SO_QUY_XEM'],
    manHinh: { nhan: 'Sổ quỹ', duongDan: '/so-quy' },
    chay: async (i, goi) =>
      laySo(
        await goi('/so-quy', {
          tuNgay: str(i.tuNgay),
          denNgay: str(i.denNgay),
          loaiQuy: str(i.loaiQuy),
          trangThai: 'HOAN_THANH',
          pageSize: 10,
        }),
      ),
  },
  {
    ten: 'ca_lam_viec_hien_tai',
    moTa: 'Ca làm việc đang mở của chính người hỏi (tiền đầu ca, thu trong ca, số hóa đơn); null = chưa mở ca.',
    thamSo: {},
    quyen: ['KET_CA'],
    manHinh: { nhan: 'Kết ca', duongDan: '/ban-hang/ket-ca' },
    chay: async (_i, goi) => laySo(await goi('/ca-lam-viec/hien-tai')),
  },
  {
    ten: 'don_dat_hang_cua_khach',
    moTa: 'Đơn khách đặt giữ hàng: số đơn đang giữ, quá hẹn, đến hạn hôm nay (không gồm thông tin khách).',
    thamSo: {},
    quyen: ['BAN_HANG'],
    manHinh: { nhan: 'Đặt hàng (khách)', duongDan: '/giao-dich/dat-hang' },
    chay: async (_i, goi) => laySo(await goi('/dat-hang/nhac-viec')),
  },
  {
    ten: 'ai_de_xuat',
    moTa: 'Kết quả AI của RSMart (chỉ đề xuất, người quản lý duyệt): NHAP_HANG (đề xuất nhập), GIAM_GIA (đề xuất giảm giá), CANH_BAO_TON (cảnh báo tồn kho), HIEU_QUA_KM (hiệu quả khuyến mại), TONG_QUAN, VAN_HANH (lần chạy, độ chính xác). Kèm generatedAt, dataAsOf, isSynthetic.',
    thamSo: {
      loai: {
        type: 'string',
        enum: ['NHAP_HANG', 'GIAM_GIA', 'CANH_BAO_TON', 'HIEU_QUA_KM', 'TONG_QUAN', 'VAN_HANH'],
        description: 'Loại kết quả AI.',
      },
    },
    quyen: ['AI_XEM'],
    manHinh: { nhan: 'AI', duongDan: '/ai/de-xuat-nhap-hang' },
    chay: async (i, goi) => {
      const duong: Record<string, [string, Record<string, string>?]> = {
        NHAP_HANG: ['/ai/de-xuat-nhap-hang', { cheDo: 'can-nhap' }],
        GIAM_GIA: ['/ai/de-xuat-giam-gia'],
        CANH_BAO_TON: ['/ai/canh-bao-ton-kho', { pageSize: '15' }],
        HIEU_QUA_KM: ['/ai/hieu-qua-khuyen-mai'],
        TONG_QUAN: ['/ai/tong-quan'],
        VAN_HANH: ['/ai/van-hanh'],
      }
      const d = duong[String(i.loai)] ?? duong.TONG_QUAN
      return laySo(await goi(d![0], d![1]))
    },
  },
  {
    ten: 'ai_du_bao',
    moTa: 'Dự báo nhu cầu của AI cho các ngày tới (P50 / P90). maSKU = một mặt hàng (lấy mã từ tim_hang_hoa); null = tổng quan.',
    thamSo: { maSKU: chuoiHoacNull('Mã hàng hoặc null.') },
    quyen: ['AI_XEM'],
    manHinh: { nhan: 'Dự báo nhu cầu', duongDan: '/ai/du-bao' },
    chay: async (i, goi) => laySo(await goi('/ai/du-bao', { maSKU: str(i.maSKU) })),
  },
]

const THEO_TEN = new Map(CONG_CU.map((c) => [c.ten, c]))
export const congCuTheoTen = (ten: string) => THEO_TEN.get(ten)

/** Công cụ người hỏi được dùng (thứ tự cố định → phần đầu prompt ổn định, dùng được bộ nhớ đệm). */
export const congCuDuocDung = (quyen: ReadonlySet<string>) =>
  CONG_CU.filter((c) => c.quyen.every((q) => quyen.has(q)))

/** Định nghĩa công cụ cho Messages API (strict: input luôn đúng lược đồ). */
export function dinhNghia(c: CongCu): Anthropic.Tool {
  return {
    name: c.ten,
    description: c.moTa,
    strict: true,
    input_schema: {
      type: 'object',
      properties: c.thamSo,
      required: Object.keys(c.thamSo),
      additionalProperties: false,
    },
  }
}

/** Chạy một công cụ → chuỗi JSON đã làm sạch (tối đa ~8.000 ký tự). */
export async function chayCongCu(
  c: CongCu,
  input: unknown,
  goi: GoiApi,
): Promise<{ noiDung: string; loi: boolean }> {
  try {
    const raw = await c.chay((input ?? {}) as Record<string, unknown>, goi)
    let s = JSON.stringify(lamSach(raw))
    if (s.length > 8000) s = JSON.stringify(lamSach(raw, 5))
    if (s.length > 8000) s = `${s.slice(0, 8000)}… (đã cắt bớt)`
    return { noiDung: s, loi: false }
  } catch (e) {
    return { noiDung: e instanceof LoiCongCu ? e.message : 'Lỗi khi lấy số liệu.', loi: true }
  }
}
