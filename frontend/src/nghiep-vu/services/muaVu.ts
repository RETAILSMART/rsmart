/**
 * Lịch mùa vụ & bảng hệ số (Phase 6 · S9 — chủ dự án chốt 19/11/2026): AI-01 gửi kèm bảng mặc định + lịch 60 ngày
 * (summary.seasonality); chủ cửa hàng sửa từng mục (Cau_hinh.ai.muaVu — DMC-29, có nhật ký), lớp AI đọc ở lượt chạy sau.
 */
import type {
  AiLichMuaVu,
  GiaiDoanMuaVu,
  HeSoNhom,
  LoaiMucMuaVu,
  MucMuaVu,
  MucMuaVuDaSua,
  NgayMuaVu,
  SuaMucMuaVuBody,
} from '../../api/types.ts'
import type { Tx } from '../db.ts'
import type { RawEnvelope } from '../extraData.ts'
import type { CauHinhRecord, DanhMucRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid } from './core.ts'

type PctMap = Record<string, number>
interface RawMua {
  ma: string
  ten: string
  moTa?: string
  thang: number[]
  heSo: PctMap
}
interface RawSuKien {
  ma: string
  ten: string
  lich: 'DUONG' | 'AM' | 'AM_HANG_THANG'
  thang?: number
  ngay?: number
  ngayAm?: number[]
  giaiDoan: Array<{ tu: number; den: number; ten?: string; heSo: PctMap }>
}
interface RawQuyTac {
  ma: string
  ten: string
  heSo: PctMap
  nhietCaoTrenTrungBinh?: number
  vaNhietCaoTu?: number
  hoacNhietCaoTu?: number
  luongMuaTu?: number
  nhietCaoDuoiTrungBinh?: number
}
interface RawTable {
  mua: RawMua[]
  suKien: RawSuKien[]
  thoiTiet: { quyTac: RawQuyTac[] }
}
interface RawSeasonality {
  apDung?: boolean
  lyDo?: string | null
  macDinh?: RawTable
  lich?: Array<Omit<NgayMuaVu, 'nhom'> & { nhom: PctMap }>
  thoiTiet?: AiLichMuaVu['thoiTiet']
}

export const seasonalityOf = (env: RawEnvelope | null) =>
  (env?.summary?.seasonality as RawSeasonality | null | undefined) ?? null

const toRows = (m: PctMap): HeSoNhom[] =>
  Object.entries(m).map(([maDanhMuc, phanTram]) => ({ maDanhMuc, phanTram }))

function thangText(t: number[]): string {
  // dãy tháng liên tiếp (kể cả vắt qua năm: 12, 1, 2) → "Tháng 12–2"
  const ok = t.every((m, i) => i === 0 || m === (t[i - 1]! % 12) + 1)
  return ok && t.length > 1 ? `Tháng ${t[0]}–${t.at(-1)}` : `Tháng ${t.join(', ')}`
}

function suKienText(s: RawSuKien): string {
  if (s.lich === 'DUONG') return `Ngày ${s.ngay}/${s.thang}`
  if (s.lich === 'AM') return `${s.ngay}/${s.thang} âm lịch`
  return `Mùng ${(s.ngayAm ?? []).join(' & ')} âm lịch hằng tháng`
}

function quyTacText(q: RawQuyTac): string {
  const parts: string[] = []
  if (q.nhietCaoTrenTrungBinh !== undefined)
    parts.push(
      `nhiệt độ cao ≥ trung bình tháng + ${q.nhietCaoTrenTrungBinh}°C` +
        (q.vaNhietCaoTu !== undefined ? ` và ≥ ${q.vaNhietCaoTu}°C` : ''),
    )
  if (q.hoacNhietCaoTu !== undefined) parts.push(`nhiệt độ cao ≥ ${q.hoacNhietCaoTu}°C`)
  if (q.luongMuaTu !== undefined) parts.push(`mưa ≥ ${q.luongMuaTu} mm/ngày`)
  if (q.nhietCaoDuoiTrungBinh !== undefined)
    parts.push(`nhiệt độ cao ≤ trung bình tháng − ${q.nhietCaoDuoiTrungBinh}°C`)
  const s = parts.join(', hoặc ')
  return s.charAt(0).toUpperCase() + s.slice(1) + ' (theo dự báo)'
}

const phasesOut = (g: RawSuKien['giaiDoan']): GiaiDoanMuaVu[] =>
  g.map((x) => ({ tu: x.tu, den: x.den, ten: x.ten ?? '', heSo: toRows(x.heSo) }))

/** Bảng hiệu lực = mặc định (từ lượt chạy AI) ghép phần đã sửa HIỆN TẠI trong Cau_hinh. */
export function bangHieuLuc(macDinh: RawTable, daSua: readonly MucMuaVuDaSua[]): MucMuaVu[] {
  const o = new Map(daSua.map((x) => [x.ma, x]))
  const out: MucMuaVu[] = []
  const push = (
    ma: string,
    ten: string,
    loai: LoaiMucMuaVu,
    khiNao: string,
    moTa: string | null,
    heSo: HeSoNhom[] | null,
    giaiDoan: GiaiDoanMuaVu[] | null,
  ) => {
    const s = o.get(ma)
    out.push({
      ma,
      ten,
      loai,
      khiNao,
      moTa,
      bat: s ? s.bat : true,
      daSua: !!s,
      ngaySua: s?.ngaySua ?? null,
      heSo: heSo && s?.heSo ? s.heSo : heSo,
      giaiDoan: giaiDoan && s?.giaiDoan ? s.giaiDoan : giaiDoan,
      macDinh: { heSo, giaiDoan },
    })
  }
  for (const m of macDinh.mua)
    push(m.ma, m.ten, 'MUA', thangText(m.thang), m.moTa ?? null, toRows(m.heSo), null)
  for (const s of macDinh.suKien)
    push(s.ma, s.ten, 'LE_TET', suKienText(s), null, null, phasesOut(s.giaiDoan))
  for (const q of macDinh.thoiTiet.quyTac)
    push(q.ma, q.ten, 'THOI_TIET', quyTacText(q), null, toRows(q.heSo), null)
  return out
}

export function lichMuaVu(
  env: RawEnvelope | null,
  cfg: CauHinhRecord | undefined,
  danhMuc: readonly DanhMucRecord[],
): Omit<AiLichMuaVu, 'meta'> {
  const se = seasonalityOf(env)
  const ten = new Map(danhMuc.map((d) => [d.maDanhMuc, d.tenDanhMuc]))
  const daSua = cfg?.ai.muaVu ?? []
  const gen = env?.generatedAt ? Date.parse(env.generatedAt) : 0
  return {
    apDung: se?.apDung ?? false,
    lyDo: se?.lyDo ?? (se ? null : 'Lượt chạy AI gần nhất chưa có lịch mùa vụ — chạy lại AI để có.'),
    thoiTiet: se?.thoiTiet ?? null,
    lich: (se?.lich ?? []).map((d) => ({
      ...d,
      nhom: Object.entries(d.nhom)
        .map(([maDanhMuc, phanTram]) => ({
          maDanhMuc,
          tenDanhMuc: ten.get(maDanhMuc) ?? maDanhMuc,
          phanTram,
        }))
        .sort(
          (a, b) => Math.abs(b.phanTram) - Math.abs(a.phanTram) || a.maDanhMuc.localeCompare(b.maDanhMuc),
        ),
    })),
    muc: se?.macDinh ? bangHieuLuc(se.macDinh, daSua) : [],
    choChayLai: daSua.some((x) => Date.parse(x.ngaySua) > gen),
    danhMuc: danhMuc
      .map((d) => ({ maDanhMuc: d.maDanhMuc, tenDanhMuc: d.tenDanhMuc, capDo: d.capDo }))
      .sort((a, b) => a.capDo - b.capDo || a.tenDanhMuc.localeCompare(b.tenDanhMuc, 'vi')),
  }
}

const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi

function checkHeSo(rows: unknown, codes: ReadonlySet<string>, where: string): HeSoNhom[] {
  if (!Array.isArray(rows)) throw invalid(`${where}: hệ số phải là danh sách`)
  if (rows.length > 80) throw invalid(`${where}: tối đa 80 nhóm hàng`)
  const seen = new Set<string>()
  return rows.map((r: unknown) => {
    const x = r as Partial<HeSoNhom> | null
    if (!x || typeof x.maDanhMuc !== 'string' || (x.maDanhMuc !== '*' && !codes.has(x.maDanhMuc)))
      throw invalid(`${where}: nhóm hàng "${String(x?.maDanhMuc)}" không có trong danh mục`)
    if (!isInt(x.phanTram, -90, 300)) throw invalid(`${where}: % phải là số nguyên từ −90 đến 300`)
    if (seen.has(x.maDanhMuc)) throw invalid(`${where}: nhóm hàng ${x.maDanhMuc} bị lặp`)
    seen.add(x.maDanhMuc)
    return { maDanhMuc: x.maDanhMuc, phanTram: x.phanTram }
  })
}

/** Sửa / bật tắt / khôi phục một mục. `macDinh` = bảng mặc định của lượt chạy AI gần nhất. */
export function suaMucMuaVu(
  tx: Tx,
  ctx: ServiceContext,
  body: SuaMucMuaVuBody,
  macDinh: RawTable | null,
): CauHinhRecord {
  if (!macDinh)
    throw new BusinessError(409, 'AI_CHUA_CO_LICH_MUA_VU', 'Chưa có lịch mùa vụ từ lớp AI — chạy AI trước')
  const loai: LoaiMucMuaVu | undefined = macDinh.mua.some((m) => m.ma === body.ma)
    ? 'MUA'
    : macDinh.suKien.some((s) => s.ma === body.ma)
      ? 'LE_TET'
      : macDinh.thoiTiet.quyTac.some((q) => q.ma === body.ma)
        ? 'THOI_TIET'
        : undefined
  if (!loai) throw invalid(`Không có mục "${body.ma}" trong bảng mùa vụ`)
  const cur = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cur) throw new Error('Thiếu Cau_hinh')
  const list = cur.ai.muaVu ?? []
  const truoc = list.find((x) => x.ma === body.ma) ?? null
  let next: MucMuaVuDaSua[]
  let sau: MucMuaVuDaSua | null
  if (body.khoiPhuc) {
    if (!truoc) return cur
    next = list.filter((x) => x.ma !== body.ma)
    sau = null
  } else {
    if (body.bat !== undefined && typeof body.bat !== 'boolean') throw invalid('bat phải là true / false')
    const codes = new Set(tx.all('Danh_muc').map((d) => d.maDanhMuc))
    const item: MucMuaVuDaSua = {
      ma: body.ma,
      bat: body.bat ?? truoc?.bat ?? true,
      ngaySua: ctx.now,
      nguoiSua: ctx.maNguoiDung,
    }
    if (loai === 'LE_TET') {
      if (body.heSo !== undefined) throw invalid('Lễ tết sửa theo giai đoạn (giaiDoan), không dùng heSo')
      const g = body.giaiDoan ?? truoc?.giaiDoan
      if (body.giaiDoan !== undefined) {
        if (!Array.isArray(body.giaiDoan) || !body.giaiDoan.length || body.giaiDoan.length > 8)
          throw invalid('Cần 1–8 giai đoạn')
        item.giaiDoan = body.giaiDoan.map((x, i) => {
          if (!isInt(x?.tu, -60, 60) || !isInt(x?.den, -60, 60) || x.tu > x.den)
            throw invalid(`Giai đoạn ${i + 1}: "từ" / "đến" là số ngày −60…60 quanh ngày lễ, từ ≤ đến`)
          if (typeof x.ten !== 'string' || x.ten.length > 60)
            throw invalid(`Giai đoạn ${i + 1}: tên tối đa 60 ký tự`)
          return {
            tu: x.tu,
            den: x.den,
            ten: x.ten.trim(),
            heSo: checkHeSo(x.heSo, codes, `Giai đoạn ${i + 1}`),
          }
        })
      } else if (g) item.giaiDoan = g
    } else {
      if (body.giaiDoan !== undefined) throw invalid('Mùa / thời tiết sửa bằng heSo, không có giai đoạn')
      if (body.heSo !== undefined) item.heSo = checkHeSo(body.heSo, codes, 'Hệ số')
      else if (truoc?.heSo) item.heSo = truoc.heSo
    }
    next = [...list.filter((x) => x.ma !== body.ma), item]
    sau = item
  }
  const doc: CauHinhRecord = {
    ...cur,
    ai: { ...cur.ai, muaVu: next },
    ngayCapNhat: ctx.now,
  }
  tx.put('Cau_hinh', doc)
  audit(tx, ctx, {
    hanhDong: 'SUA_HE_SO_MUA_VU',
    collection: 'Cau_hinh',
    ma: ctx.maCuaHang,
    truoc: { muc: truoc as unknown as Record<string, unknown> | null },
    sau: { muc: sau as unknown as Record<string, unknown> | null },
  })
  return doc
}
