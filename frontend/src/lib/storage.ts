/**
 * localStorage an toàn: chế độ ẩn danh / bị chặn lưu trữ → trả giá trị mặc định, không ném lỗi.
 * Chỉ dùng cho tiện ích của riêng người xem (cột hiển thị, panel thu gọn), KHÔNG cho dữ liệu nghiệp vụ.
 */
export function readJson<T>(key: string, fallback: T, isValid: (v: unknown) => v is T): T {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return fallback
    const parsed: unknown = JSON.parse(raw)
    return isValid(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // bỏ qua — chỉ là tiện ích hiển thị
  }
}
