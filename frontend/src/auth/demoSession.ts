/**
 * Phiên làm việc DEMO (chỉ khi chạy API giả lập): vai trò đang đóng và công tắc "giả lập lỗi máy chủ".
 * Chưa có đăng nhập thật (Phase 5). Lưu trong localStorage để tải lại trang vẫn giữ, đọc/ghi luôn bọc try/catch
 * (chế độ ẩn danh hoặc trình duyệt chặn lưu trữ → vẫn chạy với giá trị mặc định).
 * Quyền THẬT không nằm ở đây: client chỉ gửi mã vai trò, API (giả lập hoặc backend) mới quyết định trả dữ liệu gì.
 */
import { useSyncExternalStore } from 'react'

export const VAI_TRO_MAC_DINH = 'CHU_CUA_HANG'
const KEY_VAI_TRO = 'rsmart.demo.vaiTro'
const KEY_GIA_LAP_LOI = 'rsmart.demo.giaLapLoiMayChu'

export interface DemoSessionState {
  maVaiTro: string
  giaLapLoiMayChu: boolean
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Không lưu được thì chỉ giữ trong bộ nhớ — không ảnh hưởng chức năng
  }
}

let state: DemoSessionState = {
  maVaiTro: read(KEY_VAI_TRO) ?? VAI_TRO_MAC_DINH,
  giaLapLoiMayChu: read(KEY_GIA_LAP_LOI) === '1',
}
const listeners = new Set<() => void>()

function update(next: DemoSessionState): void {
  state = next
  for (const l of listeners) l()
}

export function getDemoSession(): DemoSessionState {
  return state
}

export function setDemoVaiTro(maVaiTro: string): void {
  if (maVaiTro === state.maVaiTro) return
  write(KEY_VAI_TRO, maVaiTro)
  update({ ...state, maVaiTro })
}

export function setGiaLapLoiMayChu(on: boolean): void {
  if (on === state.giaLapLoiMayChu) return
  write(KEY_GIA_LAP_LOI, on ? '1' : null)
  update({ ...state, giaLapLoiMayChu: on })
}

/** Về mặc định (dùng trong test). */
export function resetDemoSession(): void {
  write(KEY_VAI_TRO, null)
  write(KEY_GIA_LAP_LOI, null)
  update({ maVaiTro: VAI_TRO_MAC_DINH, giaLapLoiMayChu: false })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDemoSession(): DemoSessionState {
  return useSyncExternalStore(subscribe, getDemoSession, getDemoSession)
}
