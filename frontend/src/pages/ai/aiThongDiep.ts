/**
 * Diễn giải cảnh báo của lớp AI thành câu dễ hiểu cho chủ cửa hàng / nhân viên (chủ dự án yêu cầu 20/11/2026).
 * Cảnh báo gốc của envelope (viết cho người kỹ thuật: P50/P90, conformal, mã F-xx…) vẫn giữ ở "Chi tiết kỹ thuật".
 * Mỗi thông điệp: một câu nói chuyện gì + việc nên làm (nếu có). Không khớp mẫu nào → không hiện (không đoán).
 */
import type { AiEnvelopeMeta } from '../../api/types.ts'
import { formatLocalDate } from '../../domain/date.ts'

export interface ThongDiepAi {
  loai: 'info' | 'warning'
  noiDung: string
  viec?: { nhan: string; den: string }
}

const so = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : null)
const has = (ws: readonly string[], re: RegExp) => ws.find((w) => re.test(w))

/**
 * Vì sao AI tạm chưa đề xuất: số bán mới nhất đã cũ quá 2 ngày (luật độ mới dữ liệu, chủ dự án chốt 15/11/2026).
 * `dataAsOf` = ngày có hóa đơn cuối cùng lúc AI chạy → từ sau ngày đó chưa có hóa đơn bán. null nếu không phải trường hợp này.
 */
export function lyDoTamDung(meta: AiEnvelopeMeta): string | null {
  if (!meta.dataAsOf || !has(meta.warnings, /Dữ liệu bán hàng dừng ở|dữ liệu bán.*cũ|F-04/i)) return null
  return `Từ sau ngày ${formatLocalDate(meta.dataAsOf)} chưa có hóa đơn bán nào — AI cần số bán của 2 ngày gần nhất nên tạm chưa đề xuất.`
}

export function thongDiepAi(meta: AiEnvelopeMeta): ThongDiepAi[] {
  const w = meta.warnings
  const s = meta.summary
  const out: ThongDiepAi[] = []

  // Số bán cũ → các đề xuất tạm dừng (luật độ mới dữ liệu)
  const tamDung = lyDoTamDung(meta)
  if (tamDung) out.push({ loai: 'warning', noiDung: tamDung })

  if (meta.moduleId === 'AI-01') {
    const sh = (s.salesHistory ?? {}) as {
      source?: string
      realDays?: number
      warmStart?: { realDays?: number }
    }
    if (String(sh.source ?? '').startsWith('MO_PHONG_KHOI_DONG')) {
      const n = sh.warmStart?.realDays ?? sh.realDays ?? 0
      out.push({
        loai: 'info',
        noiDung:
          n > 0
            ? `Cửa hàng mới có ${n} ngày bán thật — những ngày còn lại AI tạm dùng số bán ước tính. Đủ 28 ngày bán thật, AI chỉ dùng số của cửa hàng.`
            : 'Cửa hàng chưa có ngày bán thật nào — AI tạm dùng số bán ước tính (dựa trên cửa hàng tiện lợi tương tự). Đủ 28 ngày bán thật, AI chỉ dùng số của cửa hàng.',
      })
    } else if (sh.source === 'RSMART_HOA_DON' && sh.realDays)
      out.push({ loai: 'info', noiDung: `Dự báo dựa trên ${so(sh.realDays)} ngày bán thật của cửa hàng.` })
    if (s.forecastMethod === 'BASELINE_MA14')
      out.push({ loai: 'info', noiDung: 'Cách dự báo: lấy trung bình bán mỗi ngày của 14 ngày gần nhất.' })
    const se = s.seasonality as { apDung?: boolean } | undefined
    if (se?.apDung)
      out.push({
        loai: 'info',
        noiDung: 'Dự báo đã tính thêm mùa (nóng / mưa / lạnh), lễ tết và thời tiết sắp tới.',
        viec: { nhan: 'Xem lịch mùa vụ', den: '/ai/lich-mua-vu' },
      })
    const thieu = s.insufficientHistoryCount
    if (typeof thieu === 'number' && thieu > 0)
      out.push({
        loai: 'info',
        noiDung: `${so(thieu)} mặt hàng mới bán chưa đủ 28 ngày nên AI chưa dự báo.`,
      })
    const cold = s.coldStartCount
    if (typeof cold === 'number' && cold > 0)
      out.push({ loai: 'info', noiDung: `${so(cold)} mặt hàng chưa bán lần nào nên AI chưa dự báo.` })
  }

  if (meta.moduleId === 'AI-02') {
    if (has(w, /XÁC SUẤT hết hàng/))
      out.push({
        loai: 'info',
        noiDung:
          '"Sắp hết hàng" nghĩa là nhiều khả năng hết trước khi kịp nhập thêm (theo dự báo bán và thời gian giao).',
      })
    if (has(w, /DEAD_STOCK/))
      out.push({ loai: 'info', noiDung: 'Chưa có số bán thật nên chưa xét được hàng tồn lâu không bán.' })
  }

  if (meta.moduleId === 'AI-03') {
    const m = has(w, /Trần giảm giá (\d+)%.*?biên gộp tối thiểu (\d+)%/)?.match(
      /Trần giảm giá (\d+)%.*?biên gộp tối thiểu (\d+)%/,
    )
    if (m)
      out.push({
        loai: 'info',
        noiDung: `AI không đề xuất giảm quá ${m[1]}% và luôn giữ lãi tối thiểu ${m[2]}% trên giá vốn — không bao giờ bán lỗ.`,
        viec: { nhan: 'Đổi mức này', den: '/thiet-lap/quy-tac-kinh-doanh' },
      })
    if (has(w, /độ co giãn|ELASTICITY_PRIOR/))
      out.push({
        loai: 'info',
        noiDung:
          'Mức "giảm bao nhiêu thì bán thêm bao nhiêu" đang dùng số tham khảo theo nhóm hàng; AI tự chỉnh khi cửa hàng có số bán thật.',
      })
  }

  if (meta.moduleId === 'AI-04') {
    if (has(w, /MOQ biết 0\/|quy cách biết 0\//))
      out.push({
        loai: 'warning',
        noiDung:
          'Chưa nhập điều kiện mua của nhà cung cấp (quy cách thùng, số lượng tối thiểu) — AI tạm đề xuất theo đơn vị lẻ.',
        viec: { nhan: 'Nhập điều kiện mua', den: '/doi-tac/nha-cung-cap' },
      })
    if (has(w, /Lead time theo nguồn: ESTIMATED/))
      out.push({
        loai: 'info',
        noiDung:
          'Số ngày giao hàng đang là ước tính theo nhóm hàng. Sau 3 lần nhập theo đơn đặt hàng, AI tự đo số ngày thật.',
      })
    if (has(w, /Không giới hạn ngân sách/))
      out.push({
        loai: 'info',
        noiDung: 'Danh sách xếp theo mức cần nhập; nếu muốn tiết kiệm tiền, bỏ bớt dòng khi duyệt.',
      })
  }

  if (meta.moduleId === 'AI-05') {
    if (has(w, /Chưa có hóa đơn thật/))
      out.push({
        loai: 'info',
        noiDung:
          'Chưa có số bán thật nên chưa đánh giá được khuyến mại. Cần ít nhất 14 ngày bán trước khi khuyến mại bắt đầu.',
      })
    else if (has(w, /chưa kết luận được|INCONCLUSIVE/))
      out.push({
        loai: 'info',
        noiDung:
          'AI chỉ kết luận "hiệu quả / không hiệu quả" khi chắc chắn; chưa đủ chắc thì ghi "chưa kết luận được".',
      })
  }
  return out
}
