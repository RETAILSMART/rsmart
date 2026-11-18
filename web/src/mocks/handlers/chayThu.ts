/** Theo dõi chạy thử (Phase 7, DMC-25) — GET báo cáo (quyền xem báo cáo), PUT mục tiêu (quyền sửa cấu hình, có nhật ký). */
import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, BaoCaoChayThu, CauHinh, ItemResponse, MucTieuChayThu } from '../../api/types.ts'
import { startOfBusinessDay } from '../../domain/date.ts'
import { collection, find } from '../db.ts'
import {
  PHAM_VI_MUC_TIEU_CHAY_THU,
  baoCaoChayThu,
  doiMucTieuChayThu,
  mucTieuChayThu,
  tuNgayChayThu,
} from '../services/chayThu.ts'
import {
  apiPath,
  authorize,
  badRequest,
  readJsonBody,
  runWrite,
  serverToday,
  simulateLatency,
} from './http.ts'

const KEYS: Array<keyof MucTieuChayThu> = [
  'giayBan5Mon',
  'lechTonToiDaPhanTram',
  'tyLeMatHangCoGiaoDichPhanTram',
  'soNgayBanThatToiThieu',
]

export const chayThuHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<BaoCaoChayThu> | ApiErrorBody>(
    apiPath('/bao-cao/chay-thu'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'BAO_CAO_XEM' })
      if (session instanceof Response) return session
      const today = serverToday()
      const cauHinh = (await collection('Cau_hinh'))[0]
      if (!cauHinh) throw new Error('Thiếu Cau_hinh')
      const range = { ngayNghiepVu: { gte: tuNgayChayThu(cauHinh, today), lte: today } }
      const [hoaDon, kiemKho, xuatHuy, khachHoi, phanHoiAi, sanPham, tonKho, danhMuc] = await Promise.all([
        find('Hoa_don', range),
        find('Phieu_kiem_kho', range),
        find('Phieu_xuat_huy', range),
        find('Nhu_cau_bi_mat', range),
        collection('AI_phan_hoi'),
        collection('San_pham'),
        collection('Ton_kho'),
        collection('Danh_muc'),
      ])
      const tu = range.ngayNghiepVu.gte
      return HttpResponse.json<ItemResponse<BaoCaoChayThu>>({
        data: baoCaoChayThu(
          {
            hoaDon,
            kiemKho,
            xuatHuy,
            khachHoi,
            // AI_phan_hoi nhỏ (một dòng mỗi lần duyệt) — lọc theo ngày VN của thời điểm phản hồi
            phanHoiAi: phanHoiAi.filter((p) => p.thoiDiem >= startOfBusinessDay(tu)),
            sanPham,
            tonKho,
            danhMuc,
          },
          today,
          mucTieuChayThu(cauHinh),
          session.can('GIA_VON_XEM'),
        ),
      })
    },
  ),
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/muc-tieu-chay-thu'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (!b || KEYS.some((k) => typeof b[k] !== 'number'))
        return badRequest(`Body cần ${KEYS.join(', ')} (số nguyên)`)
      const muc = Object.fromEntries(KEYS.map((k) => [k, b[k]])) as unknown as MucTieuChayThu
      const out = await runWrite(request, 'CAU_HINH_SUA', PHAM_VI_MUC_TIEU_CHAY_THU, (tx, ctx) =>
        doiMucTieuChayThu(tx, ctx, muc),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
]
