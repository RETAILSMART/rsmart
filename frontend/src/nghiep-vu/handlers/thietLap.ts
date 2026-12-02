import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import {
  type ApiErrorBody,
  type CauHinh,
  type CauHinhBody,
  type CuaHang,
  type CuaHangBody,
  type ItemResponse,
  type MauIn,
  type NguoiDung,
  type NguoiDungBody,
  PHUONG_PHAP_DU_BAO,
  type PhuongPhapDuBao,
  type ThuongHieu,
  type ThuongHieuBody,
  AI_MODULE_DE_XUAT,
  type AiCheDo,
  type AiModuleDeXuat,
  type SaoLuuTrangThai,
  type SuaMucMuaVuBody,
} from '../../api/types.ts'
import { passwordError } from '../../domain/password.ts'
import { collection } from '../db.ts'
import { currentBackup, loadAiFile, loadEnvelope } from '../extraData.ts'
import { doiCheDoAi, doiMoHinhDuBao } from '../services/aiVanHanh.ts'
import { seasonalityOf, suaMucMuaVu } from '../services/muaVu.ts'
import type { NguoiDungRecord } from '../records.ts'
import { invalid } from '../services/core.ts'
import { passwordHasher } from '../services/password.ts'
import {
  THIET_LAP_COLLECTIONS,
  doiPhuongPhapDuBao,
  saveNguoiDung,
  saveThuongHieu,
  setTemporaryPassword,
  updateCauHinh,
  updateCuaHang,
  updateMauIn,
} from '../services/thietLap.ts'
import {
  apiPath,
  authorize,
  badRequest,
  businessErrorResponse,
  errorResponse,
  readJsonBody,
  runWrite,
  simulateLatency,
} from './http.ts'

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const strOrNull = (v: unknown) => v === null || v === undefined || typeof v === 'string'
const int = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v)

async function userView(u: NguoiDungRecord): Promise<NguoiDung> {
  const roles = await collection('Vai_tro')
  return {
    maNguoiDung: u.maNguoiDung,
    tenDangNhap: u.tenDangNhap,
    hoTen: u.hoTen,
    maVaiTro: u.maVaiTro,
    tenVaiTro: roles.find((r) => r.maVaiTro === u.maVaiTro)?.tenVaiTro ?? u.maVaiTro,
    soDienThoai: u.soDienThoai,
    trangThai: u.trangThai,
    lanDangNhapCuoi: u.lanDangNhapCuoi,
    ngayTao: u.ngayTao,
  }
}

function parseUser(b: Record<string, unknown>): NguoiDungBody | null {
  if (typeof b.tenDangNhap !== 'string' || typeof b.hoTen !== 'string' || typeof b.maVaiTro !== 'string')
    return null
  if (!strOrNull(b.soDienThoai) || !['CHO_KICH_HOAT', 'HOAT_DONG', 'KHOA'].includes(b.trangThai as string))
    return null
  return {
    tenDangNhap: b.tenDangNhap,
    hoTen: b.hoTen,
    maVaiTro: b.maVaiTro,
    soDienThoai: (b.soDienThoai as string | null | undefined) ?? null,
    trangThai: b.trangThai as NguoiDungBody['trangThai'],
  }
}

export const thietLapHandlers = [
  http.put<PathParams, DefaultBodyType, ItemResponse<CuaHang> | ApiErrorBody>(
    apiPath('/cua-hang/hien-tai'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (
        !b ||
        typeof b.tenCuaHang !== 'string' ||
        typeof b.hoatDong24h !== 'boolean' ||
        !['diaChi', 'tinhThanh', 'soDienThoai', 'maSoThue', 'gioMoCua', 'gioDongCua'].every((k) =>
          strOrNull(b[k]),
        )
      )
        return badRequest('Body thông tin cửa hàng sai kiểu dữ liệu')
      const tk = b.taiKhoanNhanTien
      if (
        tk !== undefined &&
        tk !== null &&
        !(isObj(tk) && ['maNganHang', 'soTaiKhoan', 'tenChuTaiKhoan'].every((k) => typeof tk[k] === 'string'))
      )
        return badRequest('taiKhoanNhanTien cần maNganHang, soTaiKhoan, tenChuTaiKhoan (chuỗi) hoặc null')
      const input: CuaHangBody = {
        tenCuaHang: b.tenCuaHang,
        diaChi: (b.diaChi as string | null | undefined) ?? null,
        tinhThanh: (b.tinhThanh as string | null | undefined) ?? null,
        soDienThoai: (b.soDienThoai as string | null | undefined) ?? null,
        maSoThue: (b.maSoThue as string | null | undefined) ?? null,
        hoatDong24h: b.hoatDong24h,
        gioMoCua: (b.gioMoCua as string | null | undefined) ?? null,
        gioDongCua: (b.gioDongCua as string | null | undefined) ?? null,
        ...(tk !== undefined ? { taiKhoanNhanTien: tk as CuaHangBody['taiKhoanNhanTien'] } : {}),
      }
      const out = await runWrite(request, 'CAU_HINH_SUA', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        updateCuaHang(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CuaHang>>({ data: out.result })
    },
  ),
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      const q = b?.quyTacGiamGia
      const t = b?.tonKho
      const a = b?.ai
      if (
        !isObj(q) ||
        !int(q.tranGiamToiDaPhanTram) ||
        !int(q.nguongGiamGiaThuNganPhanTram) ||
        !int(q.bienLaiGopToiThieuPhanTram) ||
        !int(q.donViLamTronGia) ||
        !isObj(t) ||
        !int(t.soNgayCanhBaoHetHan) ||
        !int(t.soNgayNgungBanTruocHSD) ||
        !isObj(a) ||
        !int(a.soGioCanhBaoDuLieuCu)
      )
        return badRequest('Body quy tắc kinh doanh sai kiểu dữ liệu (số nguyên)')
      const input: CauHinhBody = {
        quyTacGiamGia: {
          tranGiamToiDaPhanTram: q.tranGiamToiDaPhanTram as number,
          bienLaiGopToiThieuPhanTram: q.bienLaiGopToiThieuPhanTram as number,
          donViLamTronGia: q.donViLamTronGia as 100 | 500 | 1000,
          nguongGiamGiaThuNganPhanTram: q.nguongGiamGiaThuNganPhanTram as number,
        },
        tonKho: {
          soNgayCanhBaoHetHan: t.soNgayCanhBaoHetHan as number,
          soNgayNgungBanTruocHSD: t.soNgayNgungBanTruocHSD as number,
        },
        ai: { soGioCanhBaoDuLieuCu: a.soGioCanhBaoDuLieuCu as number },
      }
      const out = await runWrite(request, 'CAU_HINH_SUA', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        updateCauHinh(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  /** Phương pháp dự báo chính AI-01 (DMC-22): quản lý / chủ cửa hàng bật khi bảng điểm báo đạt điều kiện. */
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/phuong-phap-du-bao'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (!isObj(b) || !PHUONG_PHAP_DU_BAO.includes(b.phuongPhapDuBao as PhuongPhapDuBao))
        return badRequest('phuongPhapDuBao phải là một trong ' + PHUONG_PHAP_DU_BAO.join(', '))
      const env = await loadEnvelope('AI-01')
      const board = env?.summary.methodScoreboard as
        { eligibleMethods?: PhuongPhapDuBao[] } | null | undefined
      const out = await runWrite(request, 'AI_DUYET', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        doiPhuongPhapDuBao(tx, ctx, b.phuongPhapDuBao as PhuongPhapDuBao, board?.eligibleMethods ?? []),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  /** Sao lưu MongoDB (§17): trạng thái + danh sách bản sao lưu (chỉ máy chủ backend; bản demo: null). */
  http.get<PathParams, DefaultBodyType, ItemResponse<SaoLuuTrangThai | null> | ApiErrorBody>(
    apiPath('/sao-luu'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'CAU_HINH_SUA' })
      if (session instanceof Response) return session
      const svc = await currentBackup()
      return HttpResponse.json<ItemResponse<SaoLuuTrangThai | null>>({
        data: svc ? await svc.status() : null,
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<{ batDau: boolean }> | ApiErrorBody>(
    apiPath('/sao-luu'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'CAU_HINH_SUA' })
      if (session instanceof Response) return session
      const svc = await currentBackup()
      if (!svc) return errorResponse(409, 'SAO_LUU_KHONG_KHA_DUNG', 'Máy chủ chưa bật sao lưu')
      const r = svc.start(session.nguoiDung.maNguoiDung)
      if (!r.batDau) return errorResponse(409, 'SAO_LUU_DANG_CHAY', r.lyDo ?? 'Đang sao lưu')
      return HttpResponse.json<ItemResponse<{ batDau: boolean }>>({ data: { batDau: true } }, { status: 202 })
    },
  ),
  /** Tải một bản sao lưu (file .rsmb đã mã hóa) về máy — giữ bản ngoài máy chủ khi máy chủ đặt trên mạng. */
  http.get<PathParams, DefaultBodyType, ArrayBuffer | ApiErrorBody>(
    apiPath('/sao-luu/tai-ve'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'CAU_HINH_SUA' })
      if (session instanceof Response) return session
      const file = new URL(request.url).searchParams.get('file') ?? ''
      const svc = await currentBackup()
      const bytes = svc?.readFile ? await svc.readFile(file) : null
      if (!bytes) return errorResponse(404, 'KHONG_TIM_THAY_SAO_LUU', 'Không có bản sao lưu này trên máy chủ')
      return new HttpResponse(new Uint8Array(bytes).buffer, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${file}"`,
        },
      })
    },
  ),
  /** S6 (DMC-23): bật / tắt "hiện đề xuất" của AI-02/03/04 (chạy ngầm ↔ hiện) — quyền duyệt AI, có nhật ký. */
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/che-do-ai'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (
        !isObj(b) ||
        !AI_MODULE_DE_XUAT.includes(b.module as AiModuleDeXuat) ||
        (b.cheDo !== 'NGAM' && b.cheDo !== 'HIEN')
      )
        return badRequest('Body cần module (AI-02 | AI-03 | AI-04) và cheDo (NGAM | HIEN)')
      const out = await runWrite(request, 'AI_DUYET', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        doiCheDoAi(tx, ctx, b.module as AiModuleDeXuat, b.cheDo as AiCheDo),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  /** S9 (DMC-29): sửa / bật tắt / khôi phục một mục hệ số mùa vụ — quyền duyệt AI, có nhật ký; AI đọc ở lượt sau. */
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/mua-vu'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (
        !isObj(b) ||
        typeof b.ma !== 'string' ||
        (b.khoiPhuc !== undefined && typeof b.khoiPhuc !== 'boolean')
      )
        return badRequest('Body cần ma (mã mục) và một trong: khoiPhuc, bat, heSo, giaiDoan')
      const macDinh = (seasonalityOf(await loadEnvelope('AI-01'))?.macDinh ?? null) as Parameters<
        typeof suaMucMuaVu
      >[3]
      const out = await runWrite(request, 'AI_DUYET', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        suaMucMuaVu(tx, ctx, b as unknown as SuaMucMuaVuBody, macDinh),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  /** S6 (DMC-23): dùng mô hình AI-01 huấn luyện lại (khi lớp AI báo đạt ≥ 8 tuần) hoặc quay về mô hình mặc định (null). */
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/mo-hinh-du-bao'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (!isObj(b) || !(b.moHinhDuBao === null || typeof b.moHinhDuBao === 'string'))
        return badRequest('Body cần moHinhDuBao (tên file mô hình hoặc null)')
      const theoDoi = await loadAiFile('ai_monitoring.json')
      const out = await runWrite(request, 'AI_DUYET', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        doiMoHinhDuBao(tx, ctx, b.moHinhDuBao as string | null, theoDoi),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  http.put<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh/mau-in'),
    async ({ request }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (
        !isObj(b) ||
        typeof b.khoGiay !== 'string' ||
        typeof b.hienDiaChi !== 'boolean' ||
        typeof b.hienSoDienThoai !== 'boolean' ||
        typeof b.hienMaSoThue !== 'boolean' ||
        typeof b.loiCamOn !== 'string' ||
        typeof b.ghiChuCuoi !== 'string'
      )
        return badRequest('Body mẫu in sai kiểu dữ liệu')
      const input: MauIn = {
        khoGiay: b.khoGiay as MauIn['khoGiay'],
        hienDiaChi: b.hienDiaChi,
        hienSoDienThoai: b.hienSoDienThoai,
        hienMaSoThue: b.hienMaSoThue,
        loiCamOn: b.loiCamOn,
        ghiChuCuoi: b.ghiChuCuoi,
      }
      const out = await runWrite(request, 'CAU_HINH_SUA', THIET_LAP_COLLECTIONS, (tx, ctx) =>
        updateMauIn(tx, ctx, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: out.result })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<NguoiDung[]> | ApiErrorBody>(
    apiPath('/nguoi-dung'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'NGUOI_DUNG_QUAN_LY' })
      if (session instanceof Response) return session
      const users = (await collection('Nguoi_dung'))
        .slice()
        .sort((x, y) => x.maNguoiDung.localeCompare(y.maNguoiDung))
      return HttpResponse.json<ItemResponse<NguoiDung[]>>({ data: await Promise.all(users.map(userView)) })
    },
  ),
  ...(['post', 'put'] as const).map((method) =>
    http[method]<{ ma?: string }, DefaultBodyType, ItemResponse<NguoiDung> | ApiErrorBody>(
      apiPath(method === 'post' ? '/nguoi-dung' : '/nguoi-dung/:ma'),
      async ({ request, params }) => {
        await simulateLatency()
        const b = await readJsonBody(request)
        const input = b ? parseUser(b) : null
        if (!input) return badRequest('Body người dùng sai kiểu dữ liệu')
        const out = await runWrite(request, 'NGUOI_DUNG_QUAN_LY', THIET_LAP_COLLECTIONS, (tx, ctx) =>
          saveNguoiDung(tx, ctx, params.ma ?? null, input),
        )
        if (out instanceof Response) return out
        return HttpResponse.json<ItemResponse<NguoiDung>>(
          { data: await userView(out.result) },
          { status: method === 'post' ? 201 : 200 },
        )
      },
    ),
  ),
  http.post<{ ma: string }, DefaultBodyType, ItemResponse<NguoiDung> | ApiErrorBody>(
    apiPath('/nguoi-dung/:ma/mat-khau-tam'),
    async ({ request, params }) => {
      await simulateLatency()
      const b = await readJsonBody(request)
      if (!b || typeof b.matKhauTam !== 'string') return badRequest('Body cần matKhauTam (chuỗi)')
      const session = await authorize(request, { quyen: 'NGUOI_DUNG_QUAN_LY' })
      if (session instanceof Response) return session
      const target = (await collection('Nguoi_dung')).find((u) => u.maNguoiDung === params.ma)
      const err = passwordError(b.matKhauTam, target?.tenDangNhap)
      if (err)
        return businessErrorResponse(invalid('Mật khẩu tạm chưa hợp lệ', { truongLoi: { matKhauTam: err } }))
      const hash = await passwordHasher().hash(b.matKhauTam) // băm NGOÀI giao dịch (hàm giao dịch phải đồng bộ)
      const out = await runWrite(
        request,
        'NGUOI_DUNG_QUAN_LY',
        ['Nguoi_dung', 'Vai_tro', 'Audit_log'],
        (tx, ctx) => setTemporaryPassword(tx, ctx, params.ma, hash),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<NguoiDung>>({ data: await userView(out.result) })
    },
  ),
  ...(['post', 'put'] as const).map((method) =>
    http[method]<{ ma?: string }, DefaultBodyType, ItemResponse<ThuongHieu> | ApiErrorBody>(
      apiPath(method === 'post' ? '/thuong-hieu' : '/thuong-hieu/:ma'),
      async ({ request, params }) => {
        await simulateLatency()
        const b = await readJsonBody(request)
        if (
          !b ||
          typeof b.tenThuongHieu !== 'string' ||
          typeof b.laNhanHangRieng !== 'boolean' ||
          (b.dangKinhDoanh !== undefined && typeof b.dangKinhDoanh !== 'boolean')
        )
          return badRequest('Body thương hiệu sai kiểu dữ liệu')
        const input: ThuongHieuBody & { dangKinhDoanh?: boolean } = {
          tenThuongHieu: b.tenThuongHieu,
          laNhanHangRieng: b.laNhanHangRieng,
          ...(typeof b.dangKinhDoanh === 'boolean' ? { dangKinhDoanh: b.dangKinhDoanh } : {}),
        }
        const out = await runWrite(request, 'HANG_HOA_SUA', THIET_LAP_COLLECTIONS, (tx, ctx) =>
          saveThuongHieu(tx, ctx, params.ma ?? null, input),
        )
        if (out instanceof Response) return out
        const count = (await collection('San_pham')).filter(
          (s) => s.maThuongHieu === out.result.maThuongHieu,
        ).length
        return HttpResponse.json<ItemResponse<ThuongHieu>>(
          {
            data: {
              maThuongHieu: out.result.maThuongHieu,
              tenThuongHieu: out.result.tenThuongHieu,
              laNhanHangRieng: out.result.laNhanHangRieng,
              dangKinhDoanh: out.result.dangKinhDoanh,
              soSanPham: count,
            },
          },
          { status: method === 'post' ? 201 : 200 },
        )
      },
    ),
  ),
]
