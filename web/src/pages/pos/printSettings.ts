import { useSyncExternalStore } from 'react'
import { readJson, writeJson } from '../../lib/storage.ts'

/**
 * Mẫu in hóa đơn — tạm lưu ở trình duyệt của máy bán hàng (mỗi máy in một khổ giấy).
 * DB chưa có nơi lưu mẫu in dùng chung → đề xuất DMC-18 (docs/data-model-changes.md), quyết định ở Phase 3.
 */
export interface MauIn {
  khoGiay: '58' | '80'
  hienDiaChi: boolean
  hienSoDienThoai: boolean
  hienMaSoThue: boolean
  loiCamOn: string
  ghiChuCuoi: string
}

export const MAU_IN_MAC_DINH: MauIn = {
  khoGiay: '80',
  hienDiaChi: true,
  hienSoDienThoai: true,
  hienMaSoThue: false,
  loiCamOn: 'Cảm ơn quý khách — hẹn gặp lại!',
  ghiChuCuoi: 'Giá đã gồm thuế. Hàng đã mua đổi/trả kèm hóa đơn.',
}

const KEY = 'rsmart.mauIn.v1'

function isMauIn(v: unknown): v is MauIn {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    (o.khoGiay === '58' || o.khoGiay === '80') &&
    typeof o.hienDiaChi === 'boolean' &&
    typeof o.hienSoDienThoai === 'boolean' &&
    typeof o.hienMaSoThue === 'boolean' &&
    typeof o.loiCamOn === 'string' &&
    o.loiCamOn.length <= 120 &&
    typeof o.ghiChuCuoi === 'string' &&
    o.ghiChuCuoi.length <= 200
  )
}

const listeners = new Set<() => void>()
let cache: MauIn | null = null

export function readMauIn(): MauIn {
  cache ??= readJson(KEY, MAU_IN_MAC_DINH, isMauIn)
  return cache
}

export function saveMauIn(v: MauIn): void {
  cache = v
  writeJson(KEY, v)
  for (const l of listeners) l()
}

export function useMauIn(): MauIn {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    readMauIn,
    readMauIn,
  )
}
