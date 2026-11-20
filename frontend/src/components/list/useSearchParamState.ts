import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

export type ParamPatch = Record<string, string | number | boolean | null | undefined>

/**
 * Trạng thái danh sách lưu trên URL (bộ lọc, trang, sắp xếp) → tải lại trang / gửi link vẫn giữ nguyên.
 * `patch` bỏ tham số rỗng; mặc định đổi bộ lọc thì về trang 1.
 */
export function useSearchParamState() {
  const [params, setParams] = useSearchParams()
  const patch = useCallback(
    (changes: ParamPatch, options: { resetPage?: boolean } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(changes)) {
            if (v === undefined || v === null || v === '') next.delete(k)
            else next.set(k, String(v))
          }
          if (options.resetPage ?? !('page' in changes)) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return [params, patch] as const
}

/** Số nguyên dương từ URL; sai/thiếu → mặc định (URL là dữ liệu người dùng gõ được, không tin). */
export function intParam(
  params: URLSearchParams,
  name: string,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
) {
  const raw = params.get(name)
  if (!raw || !/^\d+$/.test(raw)) return fallback
  const n = Number(raw)
  return n >= 1 && n <= max ? n : fallback
}

/** Giá trị liệt kê từ URL; ngoài danh sách → undefined. */
export function enumParam<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly T[],
): T | undefined {
  const raw = params.get(name)
  return raw !== null && (allowed as readonly string[]).includes(raw) ? (raw as T) : undefined
}
