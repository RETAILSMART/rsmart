import { useCallback, useState } from 'react'
import { readJson, writeJson } from '../../lib/storage.ts'

export interface ColumnOption {
  key: string
  title: string
  /** Ẩn mặc định. */
  defaultHidden?: boolean
  /** Không cho ẩn (ví dụ mã hàng, tên hàng). */
  required?: boolean
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** Cột nào đang ẩn — lưu theo từng danh sách trong localStorage của người xem. */
export function useColumnVisibility(storageKey: string, options: ColumnOption[]) {
  const defaults = options.filter((o) => o.defaultHidden && !o.required).map((o) => o.key)
  const [hidden, setHidden] = useState<string[]>(() =>
    readJson(`rsmart.cot.${storageKey}`, defaults, isStringArray).filter((k) =>
      options.some((o) => o.key === k && !o.required),
    ),
  )
  const save = useCallback(
    (next: string[]) => {
      setHidden(next)
      writeJson(`rsmart.cot.${storageKey}`, next)
    },
    [storageKey],
  )
  const toggle = (key: string, visible: boolean) =>
    save(visible ? hidden.filter((k) => k !== key) : [...new Set([...hidden, key])])
  const reset = () => save(defaults)
  const isVisible = (key: string) => !hidden.includes(key)
  return { isVisible, toggle, reset, options }
}
