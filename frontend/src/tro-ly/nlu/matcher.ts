/**
 * Bộ hiểu câu của Trợ lý RSMart: câu hỏi → tập khái niệm (từ đồng nghĩa) + phần còn lại (thường là tên hàng) →
 * chấm điểm với câu mẫu của từng ý định bằng cosin có trọng số IDF (khái niệm hiếm như "xuất hủy" nặng hơn khái niệm
 * phổ biến như "làm sao"). Không cần câu hỏi đúng từng chữ: chỉ cần cùng ý.
 */
import { CUM, type KhaiNiem, TU_DEM } from './lexicon.ts'
import { fuzzyEq, tokenize } from './normalize.ts'

export interface PhanTich {
  /** Các từ đã bỏ dấu, đã mở rộng viết tắt. */
  tu: string[]
  /** Khái niệm tìm thấy, theo thứ tự xuất hiện, không trùng. */
  khaiNiem: KhaiNiem[]
  /** Từ không thuộc khái niệm nào và không phải từ đệm — thường là tên hàng / mã chứng từ. */
  conLai: string[]
}

/** Bỏ chữ lặp cuối từ ("thuu" → "thu", "khoo" → "kho") — tiếng Việt không có từ kết thúc bằng 2 chữ giống nhau. */
const boLapCuoi = (w: string) => w.replace(/([a-z])\1+$/, '$1')

/** Khớp đúng (kể cả gõ lặp chữ cuối). */
const khopDung = (a: string, b: string) => a === b || boLapCuoi(a) === boLapCuoi(b)

/**
 * Khớp gần đúng — chỉ với từ ≥ 6 chữ: từ ngắn bỏ dấu quá dễ trùng nhau ("tiet" / "tien": thời tiết ≠ thối tiền;
 * "trung" / "thung": tiệt trùng ≠ thùng).
 */
const khopGan = (a: string, b: string) => a.length >= 6 && b.length >= 6 && fuzzyEq(a, b)

function khopTu(a: string, b: string): boolean {
  return khopDung(a, b) || khopGan(a, b)
}

/** Khái niệm chỉ tính khi đứng đầu câu: "chào" bỏ dấu trùng "cháo" (giá cháo gà). */
const CHI_DAU_CAU: ReadonlySet<KhaiNiem> = new Set(['CHAO'])

/** Cụm chỉ thời gian ("tháng này", "hôm qua") — cụm dài chứa chúng ("lãi tháng này") vẫn mang khái niệm THOI_GIAN. */
const CUM_THOI_GIAN = CUM.filter((c) => c.khaiNiem === 'THOI_GIAN')
const chuaThoiGian = (tu: readonly string[]) =>
  CUM_THOI_GIAN.some((c) => tu.some((_, i) => c.tu.every((t, k) => tu[i + k] === t)))

/** Câu hỏi → khái niệm + phần còn lại. Khớp tham lam cụm dài nhất trước; mỗi từ thuộc tối đa một cụm. */
export function phanTich(cauHoi: string): PhanTich {
  const tu = tokenize(cauHoi)
  const khaiNiem: KhaiNiem[] = []
  const conLai: string[] = []
  let i = 0
  while (i < tu.length) {
    // Cụm khớp đúng ưu tiên hơn cụm khớp gần đúng (gõ sai)
    const hopLe = (c: (typeof CUM)[number]) =>
      i + c.tu.length <= tu.length && (i === 0 || !CHI_DAU_CAU.has(c.khaiNiem))
    const cum =
      CUM.find((c) => hopLe(c) && c.tu.every((t, k) => khopDung(tu[i + k] as string, t))) ??
      CUM.find((c) => hopLe(c) && c.tu.every((t, k) => khopTu(tu[i + k] as string, t)))
    if (cum) {
      if (!khaiNiem.includes(cum.khaiNiem)) khaiNiem.push(cum.khaiNiem)
      if (cum.khaiNiem !== 'THOI_GIAN' && !khaiNiem.includes('THOI_GIAN') && chuaThoiGian(cum.tu))
        khaiNiem.push('THOI_GIAN')
      i += cum.tu.length
      continue
    }
    const w = tu[i] as string
    if (!TU_DEM.has(w)) conLai.push(w)
    i += 1
  }
  return { tu, khaiNiem, conLai }
}

/** Câu mẫu có chỗ trống tên hàng: "giá {sp} bao nhiêu" — chỗ trống bị bỏ khi học. */
export const CHO_TRONG = '{sp}'

export interface YDinhHoc {
  id: string
  cauMau: readonly string[]
  /** Có ít nhất một khái niệm này thì mới chắc là ý định này (thiếu → điểm × 0,5). */
  khaiNiemChinh?: readonly KhaiNiem[]
  /** Câu hỏi có chỗ cho tên hàng → từ lạ trong câu không làm giảm điểm (đó là tên hàng). */
  coTenHang?: boolean
}

export interface DiemYDinh {
  id: string
  diem: number
}

interface Mau {
  khaiNiem: ReadonlySet<KhaiNiem>
  tu: readonly string[]
  chuan: number
}

/** Trọng số từ lạ (không có trong câu mẫu nào) khi tính độ dài vectơ câu hỏi. */
const TRONG_SO_TU_LA = 1

export class BoHieuCau {
  private readonly mau = new Map<string, Mau[]>()
  private readonly yDinh = new Map<string, YDinhHoc>()
  private readonly idf = new Map<string, number>()
  private readonly tuCuaYDinh = new Map<string, Set<string>>()

  constructor(danhSach: readonly YDinhHoc[]) {
    const df = new Map<string, number>()
    const dacTrung = new Map<string, Array<{ khaiNiem: Set<KhaiNiem>; tu: string[] }>>()
    for (const yd of danhSach) {
      this.yDinh.set(yd.id, yd)
      const tatCa = new Set<string>()
      const cac = yd.cauMau.map((c) => {
        const pt = phanTich(c.replaceAll(CHO_TRONG, ' '))
        for (const k of pt.khaiNiem) tatCa.add(`k:${k}`)
        for (const t of pt.conLai) tatCa.add(`t:${t}`)
        return { khaiNiem: new Set(pt.khaiNiem), tu: pt.conLai }
      })
      dacTrung.set(yd.id, cac)
      this.tuCuaYDinh.set(yd.id, new Set([...tatCa].filter((f) => f.startsWith('t:')).map((f) => f.slice(2))))
      for (const f of tatCa) df.set(f, (df.get(f) ?? 0) + 1)
    }
    const n = danhSach.length
    for (const [f, d] of df) this.idf.set(f, Math.log(1 + n / d))
    for (const [id, cac] of dacTrung)
      this.mau.set(
        id,
        cac.map((c) => ({
          khaiNiem: c.khaiNiem,
          tu: c.tu,
          chuan: Math.sqrt(
            [...c.khaiNiem].reduce((s, k) => s + this.w(`k:${k}`) ** 2, 0) +
              c.tu.reduce((s, t) => s + this.w(`t:${t}`) ** 2, 0),
          ),
        })),
      )
  }

  private w(f: string): number {
    return this.idf.get(f) ?? TRONG_SO_TU_LA
  }

  /** Trọng số của một từ trong câu hỏi: từ có trong câu mẫu → IDF của từ đó (khớp gần đúng), từ lạ → 1. */
  private wTu(t: string): number {
    const exact = this.idf.get(`t:${t}`)
    if (exact !== undefined) return exact
    for (const [f, v] of this.idf) if (f.startsWith('t:') && khopTu(f.slice(2), t)) return v
    return TRONG_SO_TU_LA
  }

  /** Điểm (0–1) của mọi ý định, cao trước. */
  xepHang(pt: PhanTich, chiXet?: ReadonlySet<string>): DiemYDinh[] {
    const out: DiemYDinh[] = []
    const kq = pt.khaiNiem.reduce((s, k) => s + this.w(`k:${k}`) ** 2, 0)
    for (const [id, cac] of this.mau) {
      if (chiXet && !chiXet.has(id)) continue
      const yd = this.yDinh.get(id) as YDinhHoc
      const tuBiet = this.tuCuaYDinh.get(id) as Set<string>
      // Ý định có tên hàng: từ lạ là tên hàng → không tính vào độ dài vectơ câu hỏi
      const tuXet = yd.coTenHang ? pt.conLai.filter((t) => [...tuBiet].some((b) => khopTu(b, t))) : pt.conLai
      const chuanQ = Math.sqrt(kq + tuXet.reduce((s, t) => s + this.wTu(t) ** 2, 0))
      if (chuanQ === 0) continue
      let best = 0
      for (const m of cac) {
        if (m.chuan === 0) continue
        let chung = 0
        for (const k of pt.khaiNiem) if (m.khaiNiem.has(k)) chung += this.w(`k:${k}`) ** 2
        for (const t of tuXet) {
          const b = m.tu.find((x) => khopTu(x, t))
          if (b) chung += this.w(`t:${b}`) ** 2
        }
        best = Math.max(best, chung / (chuanQ * m.chuan))
      }
      // Thiếu khái niệm chính → giảm điểm; ý định có tên hàng giảm mạnh hơn (từ lạ không bị phạt nên dễ khớp nhầm)
      if (yd.khaiNiemChinh?.length && !yd.khaiNiemChinh.some((k) => pt.khaiNiem.includes(k)))
        best *= yd.coTenHang ? 0.3 : 0.5
      if (best > 0) out.push({ id, diem: best })
    }
    return out.sort((a, b) => b.diem - a.diem)
  }
}
