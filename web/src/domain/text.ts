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

/**
 * Chuỗi tìm kiếm của một mặt hàng: tên, mã, mã cũ, mã vạch (cả mã vạch đơn vị quy đổi), mã PLU — dùng chung cho máy
 * chủ (GET /san-pham?q=) và ô tìm hàng của POS khi mất mạng (tìm trên danh mục đã tải về máy) → kết quả giống nhau.
 */
export function sanPhamSearchText(sp: {
  tenSanPham: string
  maSKU: string
  maVach: string
  maSKUCu: readonly string[]
  maVachPhu: readonly string[]
  maPLU: string | null
  donViQuyDoi: ReadonlyArray<{ maVach: string }>
}): string {
  return [
    sp.tenSanPham,
    sp.maSKU,
    sp.maVach,
    ...sp.maSKUCu,
    ...sp.maVachPhu,
    ...(sp.maPLU ? [sp.maPLU] : []),
    ...sp.donViQuyDoi.map((d) => d.maVach),
  ].join(' ')
}
