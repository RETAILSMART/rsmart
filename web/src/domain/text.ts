/** Chuẩn hóa tiếng Việt để tìm kiếm không dấu: "Sữa Tươi ĐÀ LẠT" → "sua tuoi da lat". */
export function normalizeVi(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Mọi từ trong `query` đều xuất hiện trong `haystack` (không phân biệt dấu, hoa/thường). */
export function matchesQuery(haystack: string, query: string): boolean {
  const tokens = normalizeVi(query).split(' ').filter(Boolean)
  if (tokens.length === 0) return true
  const text = normalizeVi(haystack)
  return tokens.every((t) => text.includes(t))
}
