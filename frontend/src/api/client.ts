import { getDemoSession } from '../auth/demoSession.ts'
import { ENV } from '../config/env.ts'
import type { ApiErrorBody } from './types.ts'

export const API_BASE = '/api/v1'

/**
 * Header CHỈ dùng với API giả lập (chưa có đăng nhập thật — Phase 5 thay bằng token):
 * vai trò demo đang đóng, và cờ giả lập lỗi máy chủ để kiểm tra trạng thái lỗi của giao diện.
 */
export const DEMO_ROLE_HEADER = 'X-Demo-Vai-Tro'
export const DEMO_ERROR_HEADER = 'X-Demo-Gia-Lap-Loi'

function requestHeaders(): HeadersInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (ENV.useMock) {
    const session = getDemoSession()
    headers[DEMO_ROLE_HEADER] = session.maVaiTro
    if (session.giaLapLoiMayChu) headers[DEMO_ERROR_HEADER] = '1'
  }
  return headers
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  /** Lỗi theo field (400 DU_LIEU_KHONG_HOP_LE) — để hiện ngay dưới ô nhập. */
  get fieldErrors(): Record<string, string> {
    const d = this.details as { truongLoi?: unknown } | undefined
    return d && typeof d.truongLoi === 'object' && d.truongLoi !== null
      ? (d.truongLoi as Record<string, string>)
      : {}
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

export function buildApiUrl(path: string, query: Query = {}): URL {
  const url = new URL(`${API_BASE}${path}`, window.location.origin)
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  return url
}

async function parse<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const err = (body as ApiErrorBody | null)?.error
    throw new ApiError(
      response.status,
      err?.code ?? 'LOI_KHONG_XAC_DINH',
      err?.message ?? `Lỗi máy chủ (${response.status})`,
      err?.details,
    )
  }
  return body as T
}

/** GET JSON; lỗi HTTP → ApiError mang mã lỗi nghiệp vụ từ body { error: { code, message, details } }. */
export async function apiGet<T>(path: string, query?: Query, signal?: AbortSignal): Promise<T> {
  return parse<T>(await fetch(buildApiUrl(path, query), { headers: requestHeaders(), signal }))
}

/** POST/PUT/PATCH JSON. */
export async function apiSend<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const headers = { ...(requestHeaders() as Record<string, string>), 'Content-Type': 'application/json' }
  return parse<T>(
    await fetch(buildApiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )
}
