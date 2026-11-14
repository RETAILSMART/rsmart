import { HttpResponse, delay } from 'msw'
import { DEMO_ERROR_HEADER, DEMO_ROLE_HEADER } from '../../api/client.ts'
import type { ApiErrorBody, ListParams, Quyen } from '../../api/types.ts'
import { MAX_PAGE_SIZE } from '../../api/types.ts'
import { ENV } from '../../config/env.ts'
import { type IsoInstant, type LocalDate, businessDate, businessNow, todayVN } from '../../domain/date.ts'
import { type Tx, collection, transaction } from '../db.ts'
import type { CollectionName, NguoiDungRecord, VaiTroRecord } from '../records.ts'
import { BusinessError, type ServiceContext } from '../services/core.ts'

export const apiPath = (path: string) => `*/api/v1${path}`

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
}

/**
 * "Middleware" xác thực & phân quyền của API giả lập — mô phỏng đúng việc backend thật phải làm (CLAUDE.md §9:
 * phân quyền kiểm ở service layer). Trả về phiên làm việc, hoặc Response lỗi để handler trả ngay.
 * - Giả lập lỗi máy chủ đang bật → 500 (trừ các API cần để tắt công tắc: tài khoản, vai trò).
 * - Không có / sai vai trò → 401. Thiếu quyền → 403.
 */
export async function authorize(
  request: Request,
  options: { quyen?: Quyen; boQuaGiaLapLoi?: boolean } = {},
): Promise<MockSession | Response> {
  if (!options.boQuaGiaLapLoi && request.headers.get(DEMO_ERROR_HEADER) === '1') {
    return errorResponse(
      500,
      'LOI_MAY_CHU_GIA_LAP',
      'Máy chủ gặp sự cố (đang giả lập lỗi để kiểm tra giao diện — tắt trong menu tài khoản).',
    )
  }
  const maVaiTro = request.headers.get(DEMO_ROLE_HEADER)
  const [vaiTroList, nguoiDungList] = await Promise.all([collection('Vai_tro'), collection('Nguoi_dung')])
  const vaiTro = vaiTroList.find((v) => v.maVaiTro === maVaiTro)
  // Phiên demo: người dùng đầu tiên của vai trò chưa bị khóa (Phase 5: tài khoản đăng nhập thật)
  const nguoiDung = nguoiDungList.find((u) => u.maVaiTro === maVaiTro && u.trangThai !== 'KHOA')
  if (!vaiTro || !nguoiDung) {
    return errorResponse(
      401,
      'CHUA_DANG_NHAP',
      'Phiên đăng nhập không hợp lệ, đã hết hạn hoặc tài khoản bị khóa.',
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
  return { nguoiDung, vaiTro, can: (q) => quyen.has(q) }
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
  collections: readonly CollectionName[],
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
  }
  try {
    return { session, result: await transaction(collections, (tx) => fn(tx, ctx)) }
  } catch (e) {
    return businessErrorResponse(e)
  }
}
