/**
 * Vận hành lớp AI — Phase 6 · S6 (CLAUDE.md §14 S6). Chủ dự án chốt 18/11/2026:
 * - Đề xuất AI-02/03/04 chạy NGẦM (AI vẫn tính, lưu lịch sử để so với thực tế) tới khi quản lý bật "hiện" từng module.
 *   Chưa ai chọn: NGẦM khi AI đã chạy trên hóa đơn thật, HIỆN khi còn dữ liệu mô phỏng (bản demo) — DMC-23.
 * - Tỷ lệ chấp nhận đo từ AI_phan_hoi; mô hình huấn luyện lại chỉ bật được khi lớp AI báo tốt hơn ≥ 8 tuần.
 * - Cảnh báo vận hành (lượt chạy lỗi, đầu ra cũ, lệch dữ liệu, sai số tăng vọt) lên chuông trong ứng dụng.
 */
import {
  AI_MODULE_DE_XUAT,
  type AiCanhBaoVanHanh,
  type AiChapNhan,
  type AiCheDo,
  type AiCheDoModule,
  type AiEnvelopeMeta,
  type AiModuleDeXuat,
} from '../../api/types.ts'
import type { Tx } from '../db.ts'
import type { RawEnvelope } from '../extraData.ts'
import type { AiPhanHoiRecord, CauHinhRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid } from './core.ts'

const KEY: Record<AiModuleDeXuat, 'ai02' | 'ai03' | 'ai04'> = {
  'AI-02': 'ai02',
  'AI-03': 'ai03',
  'AI-04': 'ai04',
}

/** AI đã chạy trên hóa đơn thật? (AI-01 dựng lịch sử bán từ Hoa_don — Phase 6 · S2). */
export const aiOnRealData = (e1: RawEnvelope | null) => {
  const sh = e1?.summary?.salesHistory as { source?: string } | undefined
  return sh?.source === 'RSMART_HOA_DON'
}

/** S8 (19/11/2026): AI-01 đang chạy trên lịch sử KHỞI ĐỘNG (mô phỏng gần đây + hóa đơn thật khi < 28 ngày bán). */
export const aiKhoiDong = (e1: RawEnvelope | null) => {
  const sh = e1?.summary?.salesHistory as { source?: string } | undefined
  return (sh?.source ?? '').startsWith('MO_PHONG_KHOI_DONG')
}

export function cheDoHieuLuc(
  cfg: CauHinhRecord | undefined,
  e1: RawEnvelope | null,
): Record<AiModuleDeXuat, AiCheDoModule> {
  const set = cfg?.ai.cheDoHienThi ?? {}
  // Chưa ai chọn: NGẦM khi AI chạy trên hóa đơn thật HOẶC đang khởi động (chủ dự án chốt 19/11/2026), HIỆN khi demo
  const macDinh: AiCheDo = aiOnRealData(e1) || aiKhoiDong(e1) ? 'NGAM' : 'HIEN'
  return Object.fromEntries(
    AI_MODULE_DE_XUAT.map((m) => {
      const v = set[KEY[m]]
      return [m, v ? { cheDo: v, macDinh: false } : { cheDo: macDinh, macDinh: true }]
    }),
  ) as Record<AiModuleDeXuat, AiCheDoModule>
}

export function assertHien(cheDo: Record<AiModuleDeXuat, AiCheDoModule>, m: AiModuleDeXuat) {
  if (cheDo[m].cheDo === 'NGAM')
    throw new BusinessError(
      409,
      'AI_DANG_CHAY_NGAM',
      `${m} đang chạy ngầm — bật "hiện đề xuất" ở AI › Vận hành AI trước khi duyệt / từ chối`,
    )
}

export function doiCheDoAi(tx: Tx, ctx: ServiceContext, m: AiModuleDeXuat, cheDo: AiCheDo): CauHinhRecord {
  if (!AI_MODULE_DE_XUAT.includes(m)) throw invalid('Module phải là AI-02, AI-03 hoặc AI-04')
  if (cheDo !== 'NGAM' && cheDo !== 'HIEN') throw invalid('Chế độ phải là NGAM hoặc HIEN')
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  const truoc = cur.ai.cheDoHienThi?.[KEY[m]] ?? null
  const doc: CauHinhRecord = {
    ...cur,
    ai: { ...cur.ai, cheDoHienThi: { ...cur.ai.cheDoHienThi, [KEY[m]]: cheDo } },
    ngayCapNhat: ctx.now,
  }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'DOI_CHE_DO_AI',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { module: m, cheDo: truoc },
    sau: { module: m, cheDo },
  })
  return doc
}

/** Bật / tắt mô hình huấn luyện lại (null = mô hình mặc định). Chỉ bật được ứng viên lớp AI báo "đạt" (≥ 8 tuần). */
export function doiMoHinhDuBao(
  tx: Tx,
  ctx: ServiceContext,
  moHinh: string | null,
  theoDoi: Record<string, unknown> | null,
): CauHinhRecord {
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  if (moHinh !== null) {
    const cand = ((theoDoi?.retrain as Record<string, unknown> | undefined)?.candidate ?? null) as {
      file?: string
      eligible?: boolean
    } | null
    if (!cand || cand.file !== moHinh || !cand.eligible)
      throw new BusinessError(
        409,
        'MO_HINH_CHUA_DAT_DIEU_KIEN',
        'Mô hình này chưa đạt điều kiện (cần tốt hơn mô hình đang dùng trên ≥ 8 tuần hóa đơn sau khi huấn luyện, lệch ≤ 5%)',
      )
  }
  const truoc = cur.ai.moHinhDuBao ?? null
  if (truoc === moHinh) return cur
  const doc: CauHinhRecord = { ...cur, ai: { ...cur.ai, moHinhDuBao: moHinh }, ngayCapNhat: ctx.now }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'DOI_MO_HINH_DU_BAO',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { moHinhDuBao: truoc },
    sau: { moHinhDuBao: moHinh },
  })
  return doc
}

const DAY_MS = 86_400_000

export function chapNhan(phanHoi: readonly AiPhanHoiRecord[], now: string): AiChapNhan[] {
  const since = new Date(now).getTime() - 28 * DAY_MS
  return AI_MODULE_DE_XUAT.filter((m) => m !== 'AI-02').map((m) => {
    const rows = phanHoi.filter((p) => p.moduleId === m)
    const recent = rows.filter((p) => new Date(p.thoiDiem).getTime() >= since)
    const rate = (xs: readonly AiPhanHoiRecord[]) =>
      xs.length
        ? Math.round((xs.filter((p) => p.hanhDong !== 'TU_CHOI').length / xs.length) * 1000) / 1000
        : null
    const reasons = new Map<string, number>()
    for (const p of rows)
      if (p.hanhDong === 'TU_CHOI' && p.lyDo) reasons.set(p.lyDo, (reasons.get(p.lyDo) ?? 0) + 1)
    return {
      moduleId: m,
      tongPhanHoi: rows.length,
      duyet: rows.filter((p) => p.hanhDong === 'DUYET').length,
      sua: rows.filter((p) => p.hanhDong === 'SUA').length,
      tuChoi: rows.filter((p) => p.hanhDong === 'TU_CHOI').length,
      tyLeChapNhan28: rate(recent),
      tyLeChapNhan: rate(rows),
      lyDoTuChoi: [...reasons]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([lyDo, soLan]) => ({ lyDo, soLan })),
    }
  })
}

const TEN_MODULE: Record<string, string> = {
  'AI-01': 'dự báo',
  'AI-02': 'cảnh báo tồn kho',
  'AI-03': 'giảm giá',
  'AI-04': 'nhập hàng',
  'AI-05': 'hiệu quả KM',
}
const tenModule = (ids: string[]) => ids.map((m) => TEN_MODULE[m] ?? m).join(', ')

/** Cảnh báo vận hành cho chuông: lượt chạy lỗi, đầu ra cũ, cảnh báo của lớp theo dõi (lệch dữ liệu, sai số, gợi ý bật). */
export function canhBaoVanHanh(
  status: Record<string, unknown> | null,
  metas: Array<{ moduleId: string; meta: AiEnvelopeMeta | null }>,
  theoDoi: Record<string, unknown> | null,
): AiCanhBaoVanHanh[] {
  const out: AiCanhBaoVanHanh[] = []
  if (status && status.ok === false) {
    const mods = (status.modules ?? {}) as Record<string, { ok?: boolean }>
    const failed = Object.entries(mods)
      .filter(([, v]) => v.ok === false)
      .map(([k]) => k)
    out.push({
      ma: 'AI_RUN_FAILED',
      mucDo: 'CAO',
      noiDung: `Lần chạy AI gần nhất bị lỗi${failed.length ? ` (${tenModule(failed)})` : ''} — đề xuất đang là kết quả cũ.`,
      link: '/ai/van-hanh',
    })
  }
  const stale = metas.filter((m) => m.meta?.stale).map((m) => m.moduleId)
  if (stale.length)
    out.push({
      ma: 'AI_OUTPUT_STALE',
      mucDo: 'TRUNG_BINH',
      noiDung: `Kết quả AI đã cũ (${tenModule(stale)}) — AI chưa chạy lại lúc 2 giờ sáng.`,
      link: '/ai/van-hanh',
    })
  for (const a of (theoDoi?.alerts ?? []) as Array<{ code: string; level: string; message: string }>) {
    out.push({
      ma: a.code,
      mucDo: a.level === 'CAO' ? 'CAO' : a.level === 'THONG_TIN' ? 'THONG_TIN' : 'TRUNG_BINH',
      noiDung: a.message,
      link: '/ai/van-hanh',
    })
  }
  return out
}
