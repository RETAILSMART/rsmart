import { HttpResponse, delay } from 'msw'
import type { ApiErrorBody, ListParams } from '../../api/types.ts'
import { MAX_PAGE_SIZE } from '../../api/types.ts'
import { ENV } from '../../config/env.ts'

export const apiPath = (path: string) => `*/api/v1${path}`

export const simulateLatency = () => delay(ENV.mockDelayMs)

export function errorResponse(status: number, code: string, message: string) {
  return HttpResponse.json<ApiErrorBody>({ error: { code, message } }, { status })
}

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
