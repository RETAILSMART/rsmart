import type { ApiErrorBody } from './types.ts'

export const API_BASE = '/api/v1'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type Query = Record<string, string | number | undefined | null>

export function buildApiUrl(path: string, query: Query = {}): URL {
  const url = new URL(`${API_BASE}${path}`, window.location.origin)
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  return url
}

/** GET JSON; lỗi HTTP → ApiError mang mã lỗi nghiệp vụ từ body { error: { code, message } }. */
export async function apiGet<T>(path: string, query?: Query, signal?: AbortSignal): Promise<T> {
  const response = await fetch(buildApiUrl(path, query), { headers: { Accept: 'application/json' }, signal })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const err = (body as ApiErrorBody | null)?.error
    throw new ApiError(
      response.status,
      err?.code ?? 'LOI_KHONG_XAC_DINH',
      err?.message ?? `Lỗi máy chủ (${response.status})`,
    )
  }
  return body as T
}
