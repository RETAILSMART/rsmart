import { HttpResponse, delay } from 'msw'
import { DEMO_ERROR_HEADER, DEMO_ROLE_HEADER } from '../../api/client.ts'
import type { ApiErrorBody, ListParams, Quyen } from '../../api/types.ts'
import { MAX_PAGE_SIZE } from '../../api/types.ts'
import { ENV } from '../../config/env.ts'
import { type IsoInstant, type LocalDate, businessDate, businessNow, todayVN } from '../../domain/date.ts'
import { type Tx, type TxCollections, collection, transaction } from '../db.ts'
import type { NguoiDungRecord, VaiTroRecord } from '../records.ts'
import { BusinessError, type ServiceContext } from '../services/core.ts'

export const apiPath = (path: string) => `*/api/v1${path}`

/**
 * Địa chỉ IP thật của client, do bộ chuyển HTTP của backend gắn sau khi xóa header cùng tên từ client (bản demo không
 * có → null). Ghi vào Audit_log.diaChiIP.
 */
export const CLIENT_IP_HEADER = 'x-rsmart-client-ip'
export const clientIp = (request: Request): string | null => request.headers.get(CLIENT_IP_HEADER)

export const simulateLatency = () => delay(ENV.mockDelayMs)

/** "Hôm nay" của máy chủ giả lập (giờ VN, hoặc VITE_DEMO_TODAY). */
export const serverToday = (): LocalDate => todayVN(new Date(), ENV.demoToday)

/**
 * "Bây giờ" của máy chủ giả lập: giờ thật; nếu đặt VITE_DEMO_TODAY thì dời sang ngày demo, giữ nguyên giờ trong ngày
 * → thời điểm chứng từ và ngày nghiệp vụ luôn khớp nhau.
 */
export function serverNow(): IsoInstant {
  return businessNow(new Date(), ENV.demoToday)
}

export function errorResponse(status: number, code: string, message: string) {
  return HttpResponse.json<ApiErrorBody>({ error: { code, message } }, { status })
}

export const badRequest = (message: string) => errorResponse(400, 'THAM_SO_KHONG_HOP_LE', message)

function parseNonNegativeInt(raw: string | null, fallback: number): number | null {
  if (raw === null || raw === '') return fallback
  return /^\d+$/.test(raw) ? Number(raw) : null
}

/** pageSize mặc định 20, tối đa 100; currentItem mặc định 0 (giống Public API KiotViet). Sai → lỗi 400, không tự sửa. */
export function parseListParams(search: URLSearchParams): ListParams | { error: string } {
  const pageSize = parseNonNegativeInt(search.get('pageSize'), 20)
  const currentItem = parseNonNegativeInt(search.get('currentItem'), 0)
  if (pageSize === null || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    return { error: `pageSize phải là số nguyên từ 1 đến ${MAX_PAGE_SIZE}` }
  }
  if (currentItem === null) return { error: 'currentItem phải là số nguyên ≥ 0' }
  return { pageSize, currentItem }
}

/** Tham số dạng liệt kê: vắng → undefined; sai giá trị → { error }. */
export function parseEnumParam<T extends string>(
  search: URLSearchParams,
  name: string,
  allowed: readonly T[],
): T | undefined | { error: string } {
  const raw = search.get(name)
  if (raw === null || raw === '') return undefined
  return (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : { error: `${name} phải là một trong: ${allowed.join(', ')}` }
}

export function isParamError(v: unknown): v is { error: string } {
  return typeof v === 'object' && v !== null && 'error' in v
}

export interface MockSession {
  nguoiDung: NguoiDungRecord
  vaiTro: VaiTroRecord
  can: (quyen: Quyen) => boolean
  /** Chế độ đăng nhập thật và người dùng còn dùng mật khẩu tạm → mọi API (trừ tài khoản) trả 403 CAN_DOI_MAT_KHAU. */
  canDoiMatKhau: boolean
}

/** Danh tính lấy từ request: bản demo — header vai trò; backend — cookie phiên đăng nhập (backend/src/auth). */
export interface SessionIdentity {
  maNguoiDung: string
  /** true ở chế độ đăng nhập thật: áp luật "đổi mật khẩu tạm ở lần đăng nhập đầu", chỉ chấp nhận tài khoản HOAT_DONG. */
  dangNhapThat?: boolean
}

export interface AuthConfig {
  resolve: (request: Request) => Promise<SessionIdentity | null>
  /** Chỉ bản demo: header giả lập lỗi máy chủ để kiểm tra trạng thái lỗi của giao diện. */
  allowDemoErrorHeader: boolean
  /**
   * Đăng nhập thật: người duyệt (kết ca lệch tiền…) phải nhập mật khẩu của chính họ tại quầy. Bản demo không có mật
   * khẩu → false.
   */
  xacThucNguoiDuyet?: boolean
}

/** Phiên demo: người dùng đầu tiên chưa bị khóa của vai trò đang đóng (header X-Demo-Vai-Tro). */
async function demoResolve(request: Request): Promise<SessionIdentity | null> {
  const maVaiTro = request.headers.get(DEMO_ROLE_HEADER)
  if (!maVaiTro) return null
  const user = (await collection('Nguoi_dung')).find((u) => u.maVaiTro === maVaiTro && u.trangThai !== 'KHOA')
  return user ? { maNguoiDung: user.maNguoiDung } : null
}

/** Cấu hình xác thực của bản demo (mặc định) — test đối chiếu của backend dùng để tính kết quả mong đợi. */
export const DEMO_AUTH: AuthConfig = { resolve: demoResolve, allowDemoErrorHeader: true }

let auth: AuthConfig = DEMO_AUTH

/** Backend gọi lúc khởi động để dùng phiên đăng nhập thật thay cho header demo. */
export function setAuthConfig(config: AuthConfig): void {
  auth = config
}

/** Có bắt người duyệt nhập mật khẩu không (backend: có; bản demo: không). */
export const requiresApproverPassword = (): boolean => auth.xacThucNguoiDuyet === true

/**
 * "Middleware" xác thực & phân quyền — chạy y hệt ở bản demo (MSW) và backend (CLAUDE.md §9: phân quyền kiểm ở
 * service layer). Trả về phiên làm việc, hoặc Response lỗi để handler trả ngay.
 * - Giả lập lỗi máy chủ đang bật (chỉ bản demo) → 500 (trừ các API cần để tắt công tắc: tài khoản, vai trò).
 * - Không có phiên / tài khoản bị khóa → 401. Còn mật khẩu tạm (đăng nhập thật) → 403 CAN_DOI_MAT_KHAU. Thiếu quyền → 403.
 */
export async function authorize(
  request: Request,
  options: { quyen?: Quyen; boQuaGiaLapLoi?: boolean; choPhepKhiCanDoiMatKhau?: boolean } = {},
): Promise<MockSession | Response> {
  if (
    auth.allowDemoErrorHeader &&
    !options.boQuaGiaLapLoi &&
    request.headers.get(DEMO_ERROR_HEADER) === '1'
  ) {
    return errorResponse(
      500,
      'LOI_MAY_CHU_GIA_LAP',
      'Máy chủ gặp sự cố (đang giả lập lỗi để kiểm tra giao diện — tắt trong menu tài khoản).',
    )
  }
  const identity = await auth.resolve(request)
  const [vaiTroList, nguoiDungList] = await Promise.all([collection('Vai_tro'), collection('Nguoi_dung')])
  const nguoiDung = identity ? nguoiDungList.find((u) => u.maNguoiDung === identity.maNguoiDung) : undefined
  const vaiTro = nguoiDung ? vaiTroList.find((v) => v.maVaiTro === nguoiDung.maVaiTro) : undefined
  const active =
    nguoiDung !== undefined &&
    (identity?.dangNhapThat ? nguoiDung.trangThai === 'HOAT_DONG' : nguoiDung.trangThai !== 'KHOA')
  if (!vaiTro || !nguoiDung || !active) {
    return errorResponse(
      401,
      'CHUA_DANG_NHAP',
      'Phiên đăng nhập không hợp lệ, đã hết hạn hoặc tài khoản bị khóa.',
    )
  }
  const canDoiMatKhau = Boolean(identity?.dangNhapThat && nguoiDung.batBuocDoiMatKhau)
  if (canDoiMatKhau && !options.choPhepKhiCanDoiMatKhau) {
    return errorResponse(
      403,
      'CAN_DOI_MAT_KHAU',
      'Bạn đang dùng mật khẩu tạm — đổi mật khẩu trước khi tiếp tục.',
    )
  }
  const quyen = new Set(vaiTro.quyen)
  if (options.quyen && !quyen.has(options.quyen)) {
    return errorResponse(
      403,
      'KHONG_CO_QUYEN',
      `Vai trò ${vaiTro.tenVaiTro} không có quyền ${options.quyen}.`,
    )
  }
  return { nguoiDung, vaiTro, can: (q) => quyen.has(q), canDoiMatKhau }
}

/** Đọc body JSON (object); sai → null. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function businessErrorResponse(e: unknown) {
  if (e instanceof BusinessError) {
    return HttpResponse.json<ApiErrorBody>(
      {
        error: {
          code: e.code,
          message: e.message,
          ...(e.details === undefined ? {} : { details: e.details }),
        },
      },
      { status: e.status },
    )
  }
  throw e
}

/**
 * Chạy một thao tác ghi: xác thực + kiểm quyền → giao dịch → lỗi nghiệp vụ thành phản hồi HTTP.
 * Trả `{ session, result }` hoặc Response lỗi.
 */
export async function runWrite<T>(
  request: Request,
  quyen: Quyen,
  collections: TxCollections,
  fn: (tx: Tx, ctx: ServiceContext) => T,
): Promise<{ session: MockSession; result: T } | Response> {
  const session = await authorize(request, { quyen })
  if (session instanceof Response) return session
  const [store] = await collection('Cua_hang')
  const now = serverNow()
  const ctx: ServiceContext = {
    maCuaHang: store?.maCuaHang ?? 'CH001',
    maNguoiDung: session.nguoiDung.maNguoiDung,
    can: session.can,
    now,
    today: businessDate(now),
    diaChiIP: clientIp(request),
  }
  try {
    return { session, result: await transaction(collections, (tx) => fn(tx, ctx)) }
  } catch (e) {
    return businessErrorResponse(e)
  }
}
