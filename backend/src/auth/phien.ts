/**
 * Đăng nhập thật (Phase 5 · B1) — viết theo cùng kiểu handler với tầng nghiệp vụ dùng chung để dùng chung bộ định tuyến,
 * xác thực, sổ nhật ký và bộ sinh hợp đồng API. Chỉ có ở backend (cần cookie HttpOnly); bản demo dùng vai trò demo.
 *
 * - POST /phien: tên đăng nhập + mật khẩu → cookie phiên. Sai → thông báo chung (không lộ tài khoản có tồn tại không).
 *   Sai quá 5 lần / 15 phút theo (tên đăng nhập, IP) → tạm khóa đăng nhập 15 phút (chống dò mật khẩu).
 * - DELETE /phien: xóa cookie.
 * - POST /tai-khoan/doi-mat-khau: đổi mật khẩu (bắt buộc ở lần đầu với mật khẩu tạm) → cấp lại cookie.
 */
import {
  type DefaultBodyType,
  HttpResponse,
  type PathParams,
  http,
} from '../../../frontend/src/nghiep-vu/handlers/runtime.ts'
import type { ApiErrorBody, ItemResponse, TaiKhoanHienTai, VaiTro } from '../../../frontend/src/api/types.ts'
import { businessDate } from '../../../frontend/src/domain/date.ts'
import { passwordError } from '../../../frontend/src/domain/password.ts'
import { collection, transaction } from '../../../frontend/src/nghiep-vu/db.ts'
import {
  type SessionIdentity,
  apiPath,
  authorize,
  businessErrorResponse,
  clientIp,
  errorResponse,
  readJsonBody,
  serverNow,
} from '../../../frontend/src/nghiep-vu/handlers/http.ts'
import type { NguoiDungRecord, VaiTroRecord } from '../../../frontend/src/nghiep-vu/records.ts'
import { type ServiceContext, audit, invalid } from '../../../frontend/src/nghiep-vu/services/core.ts'
import { passwordHasher } from '../../../frontend/src/nghiep-vu/services/password.ts'
import {
  SESSION_COOKIE,
  clearSessionCookie,
  passwordVersion,
  readCookie,
  sessionCookie,
  signSession,
  verifySession,
} from './session.ts'

export interface AuthOptions {
  secret: string
  sessionHours: number
  cookieSecure: boolean
}

const MAX_FAILURES = 5
const LOCK_MS = 15 * 60_000
const failures = new Map<string, { count: number; first: number; lockedUntil: number }>()

export function resetLoginThrottleForTest(): void {
  failures.clear()
}

function throttleKey(tenDangNhap: string, request: Request) {
  return `${tenDangNhap}|${clientIp(request) ?? '?'}`
}

/** Đọc cookie phiên → danh tính (dùng làm bộ nhận diện phiên của authorize ở backend). */
export function createSessionResolver(opts: AuthOptions) {
  return async (request: Request): Promise<SessionIdentity | null> => {
    const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE)
    const payload = token ? verifySession(opts.secret, token) : null
    if (!payload) return null
    const user = (await collection('Nguoi_dung')).find((u) => u.maNguoiDung === payload.u)
    if (!user || passwordVersion(user.matKhauHash) !== payload.pv) return null
    return { maNguoiDung: user.maNguoiDung, dangNhapThat: true }
  }
}

function accountView(u: NguoiDungRecord, role: VaiTroRecord): TaiKhoanHienTai {
  const { _id, ...vaiTro } = role
  void _id
  return {
    nguoiDung: { maNguoiDung: u.maNguoiDung, hoTen: u.hoTen, tenDangNhap: u.tenDangNhap },
    vaiTro: vaiTro as VaiTro,
    batBuocDoiMatKhau: u.batBuocDoiMatKhau,
  }
}

function contextFor(u: NguoiDungRecord, request: Request): ServiceContext {
  const now = serverNow()
  return {
    maCuaHang: 'CH001',
    maNguoiDung: u.maNguoiDung,
    can: () => false,
    now,
    today: businessDate(now),
    diaChiIP: clientIp(request),
  }
}

function issue(opts: AuthOptions, u: NguoiDungRecord, matKhauHash: string | null): string {
  const exp = Math.floor(Date.now() / 1000) + opts.sessionHours * 3600
  const token = signSession(opts.secret, { u: u.maNguoiDung, exp, pv: passwordVersion(matKhauHash) })
  return sessionCookie(token, opts.sessionHours * 3600, opts.cookieSecure)
}

export function authHandlers(opts: AuthOptions) {
  return [
    http.post<PathParams, DefaultBodyType, ItemResponse<TaiKhoanHienTai> | ApiErrorBody>(
      apiPath('/phien'),
      async ({ request }) => {
        const b = await readJsonBody(request)
        if (!b || typeof b.tenDangNhap !== 'string' || typeof b.matKhau !== 'string')
          return errorResponse(400, 'THAM_SO_KHONG_HOP_LE', 'Body cần tenDangNhap và matKhau (chuỗi)')
        const tenDangNhap = b.tenDangNhap.trim().toLowerCase()
        const key = throttleKey(tenDangNhap, request)
        const now = Date.now()
        const f = failures.get(key)
        if (f && f.lockedUntil > now) {
          const phut = Math.ceil((f.lockedUntil - now) / 60_000)
          return errorResponse(
            429,
            'DANG_NHAP_TAM_KHOA',
            `Đăng nhập sai quá nhiều lần — thử lại sau ${phut} phút.`,
          )
        }
        const [users, roles] = await Promise.all([collection('Nguoi_dung'), collection('Vai_tro')])
        const user = users.find((u) => u.tenDangNhap === tenDangNhap)
        const ok = user?.matKhauHash != null && (await passwordHasher().verify(user.matKhauHash, b.matKhau))
        if (!user || !ok) {
          const cur = f && now - f.first < LOCK_MS ? f : { count: 0, first: now, lockedUntil: 0 }
          cur.count += 1
          failures.set(key, cur)
          if (cur.count >= MAX_FAILURES) {
            cur.lockedUntil = now + LOCK_MS
            // Ghi nhật ký khi tài khoản có thật bị dò mật khẩu (chỉ lúc khóa → không khuếch đại ghi DB)
            if (user)
              await transaction(['Audit_log'], (tx) =>
                audit(tx, contextFor(user, request), {
                  hanhDong: 'DANG_NHAP_TAM_KHOA',
                  collection: 'Nguoi_dung',
                  ma: user.maNguoiDung,
                  ghiChu: `Sai mật khẩu ${MAX_FAILURES} lần — tạm khóa đăng nhập 15 phút`,
                }),
              )
          }
          // Một thông báo chung cho sai mật khẩu và tài khoản không tồn tại (không lộ tài khoản nào có thật)
          return errorResponse(401, 'SAI_THONG_TIN_DANG_NHAP', 'Tên đăng nhập hoặc mật khẩu không đúng.')
        }
        failures.delete(key)
        if (user.trangThai !== 'HOAT_DONG')
          return errorResponse(
            403,
            'TAI_KHOAN_KHONG_HOAT_DONG',
            user.trangThai === 'KHOA'
              ? 'Tài khoản đã bị khóa — liên hệ chủ cửa hàng.'
              : 'Tài khoản chưa được kích hoạt — liên hệ chủ cửa hàng.',
          )
        const role = roles.find((r) => r.maVaiTro === user.maVaiTro)
        if (!role)
          return errorResponse(403, 'TAI_KHOAN_KHONG_HOAT_DONG', 'Tài khoản chưa được gán vai trò hợp lệ.')
        const ctx = contextFor(user, request)
        await transaction(['Nguoi_dung', 'Audit_log'], (tx) => {
          const cur = tx.all('Nguoi_dung').find((u) => u.maNguoiDung === user.maNguoiDung) as NguoiDungRecord
          tx.put('Nguoi_dung', { ...cur, lanDangNhapCuoi: ctx.now })
          audit(tx, ctx, { hanhDong: 'DANG_NHAP', collection: 'Nguoi_dung', ma: user.maNguoiDung })
        })
        return HttpResponse.json<ItemResponse<TaiKhoanHienTai>>(
          { data: accountView(user, role) },
          { headers: { 'Set-Cookie': issue(opts, user, user.matKhauHash) } },
        )
      },
    ),

    http.delete<PathParams, DefaultBodyType, ItemResponse<null> | ApiErrorBody>(apiPath('/phien'), () =>
      HttpResponse.json<ItemResponse<null>>(
        { data: null },
        { headers: { 'Set-Cookie': clearSessionCookie(opts.cookieSecure) } },
      ),
    ),

    http.post<PathParams, DefaultBodyType, ItemResponse<TaiKhoanHienTai> | ApiErrorBody>(
      apiPath('/tai-khoan/doi-mat-khau'),
      async ({ request }) => {
        const session = await authorize(request, { boQuaGiaLapLoi: true, choPhepKhiCanDoiMatKhau: true })
        if (session instanceof Response) return session
        const b = await readJsonBody(request)
        if (!b || typeof b.matKhauCu !== 'string' || typeof b.matKhauMoi !== 'string')
          return errorResponse(400, 'THAM_SO_KHONG_HOP_LE', 'Body cần matKhauCu và matKhauMoi (chuỗi)')
        const user = session.nguoiDung
        const oldOk =
          user.matKhauHash != null && (await passwordHasher().verify(user.matKhauHash, b.matKhauCu))
        const truongLoi: Record<string, string> = {}
        if (!oldOk) truongLoi.matKhauCu = 'Mật khẩu hiện tại không đúng'
        const err = passwordError(b.matKhauMoi, user.tenDangNhap)
        if (err) truongLoi.matKhauMoi = err
        else if (b.matKhauMoi === b.matKhauCu)
          truongLoi.matKhauMoi = 'Mật khẩu mới phải khác mật khẩu hiện tại'
        if (Object.keys(truongLoi).length)
          return businessErrorResponse(invalid('Chưa đổi được mật khẩu', { truongLoi }))
        const matKhauHash = await passwordHasher().hash(b.matKhauMoi)
        const ctx = contextFor(user, request)
        const updated = await transaction(['Nguoi_dung', 'Audit_log'], (tx) => {
          const cur = tx.all('Nguoi_dung').find((u) => u.maNguoiDung === user.maNguoiDung) as NguoiDungRecord
          const doc = { ...cur, matKhauHash, batBuocDoiMatKhau: false }
          tx.put('Nguoi_dung', doc)
          audit(tx, ctx, { hanhDong: 'DOI_MAT_KHAU', collection: 'Nguoi_dung', ma: user.maNguoiDung })
          return doc
        })
        return HttpResponse.json<ItemResponse<TaiKhoanHienTai>>(
          { data: accountView(updated, session.vaiTro) },
          { headers: { 'Set-Cookie': issue(opts, updated, matKhauHash) } },
        )
      },
    ),
  ]
}
