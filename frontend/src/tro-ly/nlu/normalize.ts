/**
 * Trợ lý RSMart — chuẩn hóa câu hỏi tiếng Việt (chạy trên trình duyệt, không gửi dữ liệu ra ngoài).
 * Bỏ dấu, viết thường, tách từ, mở rộng cách viết tắt quen dùng khi nhắn tin ("dt" → "doanh thu", "ko" → "khong"),
 * gộp chữ lặp ("nhieuuu" → "nhieu"), và so khớp gần đúng để chịu gõ sai ("doanh thuu", "ton khoo").
 */

/** "Sữa Tươi ĐÀ LẠT!" → "sua tuoi da lat" — giữ chữ, số và "/" (ngày 15/11). */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .replace(/(^|\s)\/+|\/+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Cách viết tắt / không dấu thường gặp khi nhắn tin → dạng đầy đủ (đã bỏ dấu). Chỉ áp cho NGUYÊN một từ.
 * Không đưa "k" (vừa là "không" vừa là "nghìn"), "kg" (ki-lô-gam), "c" / "a" (xưng hô) vào đây.
 */
export const VIET_TAT: Readonly<Record<string, string>> = {
  // thời gian
  hn: 'hom nay',
  hnay: 'hom nay',
  homnay: 'hom nay',
  hq: 'hom qua',
  hqua: 'hom qua',
  homqua: 'hom qua',
  // nghiệp vụ
  dt: 'doanh thu',
  ds: 'doanh so',
  doanhthu: 'doanh thu',
  ln: 'loi nhuan',
  sp: 'san pham',
  hh: 'hang hoa',
  hanghoa: 'hang hoa',
  ncc: 'nha cung cap',
  km: 'khuyen mai',
  kmai: 'khuyen mai',
  ctkm: 'chuong trinh khuyen mai',
  hsd: 'han su dung',
  nsx: 'ngay san xuat',
  sl: 'so luong',
  hd: 'hoa don',
  hdon: 'hoa don',
  pn: 'phieu nhap',
  kh: 'khach hang',
  nv: 'nhan vien',
  bc: 'bao cao',
  tt: 'thanh toan',
  ck: 'chuyen khoan',
  tm: 'tien mat',
  gv: 'gia von',
  gb: 'gia ban',
  mk: 'mat khau',
  tk: 'tai khoan',
  pos: 'ban hang',
  // hỏi đáp ("hong" KHÔNG đổi thành "không" — dễ nhầm "hàng hỏng")
  ko: 'khong',
  hok: 'khong',
  hem: 'khong',
  khg: 'khong',
  bn: 'bao nhieu',
  bnhieu: 'bao nhieu',
  bnhiu: 'bao nhieu',
  baonhieu: 'bao nhieu',
  nhiu: 'nhieu',
  j: 'gi',
  ntn: 'nhu the nao',
  lm: 'lam',
  dc: 'duoc',
  vs: 'voi',
  mik: 'minh',
  mh: 'minh',
  mn: 'moi nguoi',
  oke: 'ok',
  okie: 'ok',
  thanks: 'cam on',
  thank: 'cam on',
  tks: 'cam on',
  thx: 'cam on',
  hi: 'chao',
  hello: 'chao',
  helo: 'chao',
  alo: 'chao',
}

/** Gộp chữ lặp ≥ 3 lần ("nhieuuu" → "nhieu", "okkk" → "ok"). Tiếng Việt không có chữ lặp 3 lần. */
const squeeze = (w: string) => w.replace(/([a-z])\1{2,}/g, '$1')

/** Câu hỏi → danh sách từ đã bỏ dấu, đã mở rộng viết tắt. */
export function tokenize(text: string): string[] {
  const out: string[] = []
  for (const raw of fold(text).split(' ')) {
    if (!raw) continue
    const w = squeeze(raw)
    const full = VIET_TAT[w]
    if (full) out.push(...full.split(' '))
    else out.push(w)
  }
  return out
}

/** Khoảng cách Damerau–Levenshtein (đổi chỗ 2 chữ cạnh nhau tính 1), dừng sớm khi vượt `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const rows: number[][] = []
  for (let i = 0; i <= a.length; i++) rows.push([i])
  const first = rows[0] as number[]
  for (let j = 1; j <= b.length; j++) first[j] = j
  for (let i = 1; i <= a.length; i++) {
    const row = rows[i] as number[]
    const prev = rows[i - 1] as number[]
    let best = Infinity
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, ((rows[i - 2] as number[])[j - 2] as number) + 1)
      row[j] = v
      if (v < best) best = v
    }
    if (best > max) return max + 1
  }
  return (rows[a.length] as number[])[b.length] as number
}

/**
 * Hai từ (đã bỏ dấu) coi là một: giống hệt; hoặc cùng chữ đầu, dài ≥ 4 và sai ≤ 1 chữ (≥ 7 chữ: ≤ 2).
 * Từ ngắn (≤ 3 chữ) phải giống hệt — tiếng Việt bỏ dấu có rất nhiều từ ngắn gần nhau (gia / gio / giu).
 */
export function fuzzyEq(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 4 || b.length < 4 || a[0] !== b[0]) return false
  const max = Math.min(a.length, b.length) >= 7 ? 2 : 1
  return editDistance(a, b, max) <= max
}
