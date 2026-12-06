/**
 * Trợ lý RSMart · C3 — hỏi Claude (qua máy chủ) khi bộ hiểu câu trên trình duyệt chưa hiểu, hoặc khi người dùng gõ
 * "Hỏi Claude: …". Máy chủ chỉ cho Claude công cụ ĐỌC theo quyền người hỏi, bỏ thông tin cá nhân, giới hạn lượt / ngày
 * (backend/src/troLy). Bản kiểm thử trong bộ nhớ không có API này → coi như chưa bật.
 */
import { apiGet, apiSend } from '../api/client.ts'
import type { ItemResponse } from '../api/types.ts'
import type { Khoi, TraLoi } from './types.ts'

export interface TrangThaiClaude {
  bat: boolean
  model: string | null
  gioiHanNgay: number
  conLaiHomNay: number
}

export interface TinLichSu {
  vai: 'nguoi' | 'tro-ly'
  noiDung: string
}

export interface CauHoiClaude {
  cauHoi: string
  lichSu: TinLichSu[]
  duongDan: string
}

export interface TraLoiClaude {
  traLoi: string
  manHinh: Array<{ nhan: string; duongDan: string }>
  congCu: string[]
  conLaiHomNay: number
}

export interface ClaudeApi {
  hoi(c: CauHoiClaude): Promise<TraLoiClaude>
}

export const claudeApi: ClaudeApi = {
  hoi: async (c) => (await apiSend<ItemResponse<TraLoiClaude>>('POST', '/tro-ly/hoi', c)).data,
}

/** Trạng thái (máy chủ không có API này / lỗi → chưa bật). */
export async function docTrangThaiClaude(): Promise<TrangThaiClaude> {
  try {
    return (await apiGet<ItemResponse<{ claude: TrangThaiClaude }>>('/tro-ly/trang-thai')).data.claude
  } catch {
    return { bat: false, model: null, gioiHanNgay: 0, conLaiHomNay: 0 }
  }
}

/** "Hỏi Claude: …" / "hoi claude …" → phần câu hỏi; không có tiền tố → null. */
export function tachTienToClaude(cau: string): string | null {
  const m = /^\s*h[oỏ]i\s+claude\s*[:,\-–]?\s*(.*)$/isu.exec(cau)
  return m ? (m[1] ?? '').trim() : null
}

export const cauHoiClaude = (cau: string) => `Hỏi Claude: ${cau}`

/** Câu trả lời của Claude → các khối hiển thị (đoạn văn, nút mở màn hình, nhãn nguồn). */
export function khoiTuClaude(tl: TraLoiClaude): Khoi[] {
  const doan = tl.traLoi
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)
  return [
    ...doan.map((noiDung): Khoi => ({ loai: 'van-ban', noiDung })),
    ...(tl.manHinh.length
      ? [
          {
            loai: 'lien-ket',
            muc: tl.manHinh.map((m) => ({ nhan: `Mở ${m.nhan}`, duongDan: m.duongDan })),
          } as Khoi,
        ]
      : []),
    {
      loai: 'nhan',
      tone: 'trung-tinh',
      noiDung:
        'Claude (AI ngoài) trả lời — nên kiểm tra lại trên màn hình' +
        (tl.conLaiHomNay <= 20 ? ` · còn ${tl.conLaiHomNay} lượt hôm nay` : ''),
    },
  ]
}

/** Một câu trả lời của trợ lý → chữ thường (gửi làm lịch sử cho Claude hiểu câu hỏi tiếp). */
export function vanBanTraLoi(tl: TraLoi): string {
  const dong: string[] = []
  for (const k of tl.khoi) {
    switch (k.loai) {
      case 'van-ban':
      case 'luu-y':
        dong.push(k.noiDung)
        break
      case 'buoc':
        dong.push(...k.buoc.map((b, i) => `${i + 1}. ${b}`))
        break
      case 'thong-so':
        dong.push(...k.muc.map((m) => `${m.nhan}: ${m.giaTri}`))
        break
      case 'bang':
        dong.push(k.cot.map((c) => c.ten).join(' | '), ...k.dong.slice(0, 5).map((d) => d.join(' | ')))
        break
      default:
        break
    }
  }
  return dong.join('\n').replace(/\*\*/g, '').slice(0, 800)
}
