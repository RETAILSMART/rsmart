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

/** Chữ cái đầu của các từ trong tên (không dấu): "Sữa tươi tiệt trùng Vinamilk" → "stttv". */
export function initialsOf(name: string): string {
  return normalizeVi(name)
    .split(' ')
    .map((w) => w.match(/[a-z0-9]/)?.[0] ?? '')
    .join('')
}

/**
 * Mức khớp của một mặt hàng với ô tìm (dùng chung máy chủ và POS khi mất mạng): 2 = mọi từ khớp tên / mã / mã vạch;
 * 1 = gõ TẮT chữ cái đầu ("sttt" → "Sữa tươi tiệt trùng", ≥ 2 chữ, một từ, không có số); 0 = không khớp.
 * Không có máy quét mã vạch → thu ngân tìm hàng bằng tên rút gọn (chủ dự án chốt 19/11/2026).
 */
export function sanPhamMatch(sp: Parameters<typeof sanPhamSearchText>[0], q: string): 0 | 1 | 2 {
  if (matchesQuery(sanPhamSearchText(sp), q)) return 2
  const t = normalizeVi(q)
  if (t.length >= 2 && /^[a-z]+$/.test(t) && initialsOf(sp.tenSanPham).includes(t)) return 1
  return 0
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
