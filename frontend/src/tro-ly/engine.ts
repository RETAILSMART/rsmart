/**
 * Bộ điều phối của Trợ lý RSMart: câu hỏi → ý định (bộ hiểu câu) → kiểm quyền → trả lời.
 * - Chắc chắn (điểm ≥ NGUONG_CHAC): trả lời luôn.
 * - Chỉ có tên hàng ("coca lon"): thẻ mặt hàng.
 * - Lưng chừng: "Ý bạn là…?" kèm 2–3 lựa chọn — không đoán bừa.
 * - Không hiểu: nói thật + câu gợi ý.
 * Hỏi tiếp theo ngữ cảnh: "còn pepsi?" (đổi mặt hàng, giữ ý), "nó còn hạn không" (giữ mặt hàng, đổi ý).
 * Quyền: thiếu quyền → từ chối, KHÔNG gọi API; máy chủ vẫn tự kiểm quyền lần nữa (403 → từ chối).
 * C3: máy chủ bật Claude → câu không hiểu (hoặc "Hỏi Claude: …") được hỏi Claude qua máy chủ (chỉ đọc, theo quyền).
 */
import { ApiError } from '../api/client.ts'
import type { Quyen } from '../api/types.ts'
import { QUYEN_NHOM } from '../app/labels.ts'
import { canOpen, findNavLeaf } from '../app/navigation.ts'
import type { LocalDate } from '../domain/date.ts'
import { isNetworkError } from '../pages/pos/offline.ts'
import type { TroLyApi } from './api.ts'
import { cauHoiClaude, type ClaudeApi, khoiTuClaude, tachTienToClaude, type TinLichSu } from './claude.ts'
import { BoHieuCau, phanTich, type PhanTich } from './nlu/matcher.ts'
import type { Khoi, NguCanh, TaiKhoanNho, TraLoi, TriNho, YDinh } from './types.ts'
import { traLoiTheSanPham, Y_DINH_HANG_HOA } from './yDinh/hangHoa.ts'
import { BAI_HUONG_DAN, yDinhHuongDan } from './yDinh/huongDan.ts'
import { Y_DINH_AI } from './yDinh/ai.ts'
import { Y_DINH_SO_LIEU } from './yDinh/soLieu.ts'
import { Y_DINH_TRO_CHUYEN } from './yDinh/troChuyen.ts'

/** Ngưỡng điểm — POC heuristic, chỉnh theo bộ câu kiểm thử `troLy.nlu.test.ts`. */
export const NGUONG_CHAC = 0.5
export const NGUONG_GOI_Y = 0.25

export const TAT_CA_Y_DINH: readonly YDinh[] = [
  ...Y_DINH_HANG_HOA,
  ...BAI_HUONG_DAN.map(yDinhHuongDan),
  ...Y_DINH_SO_LIEU,
  ...Y_DINH_AI,
  ...Y_DINH_TRO_CHUYEN,
]

const THEO_ID = new Map(TAT_CA_Y_DINH.map((y) => [y.id, y]))
export const yDinhTheoId = (id: string) => THEO_ID.get(id)

let boHieuCau: BoHieuCau | null = null
/** Bộ hiểu câu học từ câu mẫu của mọi ý định (dựng một lần, lần hỏi đầu tiên). */
export function layBoHieuCau(): BoHieuCau {
  boHieuCau ??= new BoHieuCau(TAT_CA_Y_DINH)
  return boHieuCau
}

const TEN_QUYEN = new Map(QUYEN_NHOM.flatMap((n) => n.quyen.map((q) => [q.ma, q.nhan] as const)))
export const tenQuyen = (q: Quyen) => TEN_QUYEN.get(q) ?? q

/** Đại từ chỉ mặt hàng vừa nói tới. */
const DAI_TU = [/\bno\b/, /\b(mon|cai|hang|mat hang|san pham|sp) (nay|do|kia|vua roi|tren)\b/]
const coDaiTu = (pt: PhanTich) => DAI_TU.some((r) => r.test(pt.tu.join(' ')))
/** "còn pepsi?", "thế còn sữa tươi thì sao", "vậy bia tiger thì sao" */
const HOI_TIEP = /^(the |vay |the thi |con nhu |)?con\b|\b(thi sao|the nao|nua)$/

export interface MoiTruong {
  can: (q: Quyen) => boolean
  taiKhoan: TaiKhoanNho
  api: TroLyApi
  homNay: LocalDate
  duongDan: string
  triNho: TriNho
  /** C3: có khi máy chủ bật Claude (dự phòng cho câu chưa hiểu). */
  claude?: ClaudeApi
  /** Vài tin gần nhất (chữ) — gửi kèm cho Claude hiểu câu hỏi tiếp. */
  lichSuGanDay?: TinLichSu[]
}

export interface KetQua {
  traLoi: TraLoi
  triNho: TriNho
  /** Ý định đã chọn (để kiểm thử); undefined = chưa hiểu / hỏi lại. */
  yDinh?: string
}

/** Ý định có cần quyền mà người hỏi thiếu không — trả danh sách quyền thiếu. */
export const quyenThieu = (yd: YDinh, can: (q: Quyen) => boolean) => (yd.quyen ?? []).filter((q) => !can(q))

export const duocHoi = (yd: YDinh, can: (q: Quyen) => boolean) => quyenThieu(yd, can).length === 0

function tuChoi(yd: YDinh, thieu: Quyen[], tk: TaiKhoanNho): TraLoi {
  return {
    khoi: [
      {
        loai: 'luu-y',
        tone: 'canh-bao',
        noiDung: `Câu này cần quyền **${thieu.map(tenQuyen).join('**, **')}**. Vai trò **${tk.tenVaiTro}** của bạn chưa có quyền này nên mình không trả lời được — nhờ chủ cửa hàng hoặc quản lý nếu cần.`,
      },
    ],
    yDinh: yd.id,
  }
}

/** Bỏ nút mở màn hình người hỏi không có quyền mở (menu là nguồn quyền hiển thị). */
function locLienKet(tl: TraLoi, can: (q: Quyen) => boolean): TraLoi {
  const khoi = tl.khoi
    .map((k): Khoi | null => {
      if (k.loai !== 'lien-ket') return k
      const muc = k.muc.filter((m) => {
        const leaf = findNavLeaf(m.duongDan.split('?')[0] as string)
        return !leaf || canOpen(leaf, can)
      })
      return muc.length ? { ...k, muc } : null
    })
    .filter((k): k is Khoi => k !== null)
  return { ...tl, khoi }
}

/** Câu gợi ý có thể hỏi (bỏ câu mà người hỏi không có quyền). */
function locGoiY(goiY: string[] | undefined, can: (q: Quyen) => boolean): string[] | undefined {
  if (!goiY?.length) return goiY
  const bo = layBoHieuCau()
  const out = goiY.filter((g) => {
    const top = bo.xepHang(phanTich(g))[0]
    const yd = top && top.diem >= NGUONG_CHAC ? THEO_ID.get(top.id) : undefined
    return !yd || duocHoi(yd, can)
  })
  return out.length ? out : undefined
}

function loiThanhCau(e: unknown): TraLoi {
  if (isNetworkError(e))
    return {
      khoi: [
        {
          loai: 'luu-y',
          tone: 'canh-bao',
          noiDung:
            'Đang mất mạng — mình chưa lấy được số liệu. Câu hỏi về cách dùng phần mềm vẫn trả lời được.',
        },
      ],
    }
  if (e instanceof ApiError && e.code === 'CHUA_CO_DAU_RA_AI')
    return {
      khoi: [
        {
          loai: 'luu-y',
          tone: 'canh-bao',
          noiDung: 'AI **chưa có kết quả** (chưa chạy lần nào trên máy chủ này). Xem AI › Vận hành AI.',
        },
      ],
    }
  if (e instanceof ApiError && (e.status === 401 || e.status === 403))
    return {
      khoi: [
        {
          loai: 'luu-y',
          tone: 'canh-bao',
          noiDung: 'Máy chủ không cho vai trò của bạn xem số liệu này.',
        },
      ],
    }
  return {
    khoi: [
      {
        loai: 'luu-y',
        tone: 'loi',
        noiDung: `Chưa lấy được số liệu: ${e instanceof Error ? e.message : String(e)}. Bạn thử lại sau nhé.`,
      },
    ],
  }
}

async function chay(yd: YDinh, ctx: NguCanh, env: MoiTruong): Promise<KetQua> {
  const thieu = quyenThieu(yd, env.can)
  if (thieu.length) return { traLoi: tuChoi(yd, thieu, env.taiKhoan), triNho: env.triNho, yDinh: yd.id }
  let tl: TraLoi
  try {
    tl = await yd.traLoi(ctx)
  } catch (e) {
    tl = loiThanhCau(e)
  }
  tl = locLienKet({ ...tl, yDinh: yd.id, goiY: locGoiY(tl.goiY, env.can) }, env.can)
  return {
    traLoi: tl,
    triNho: {
      yDinhTruoc: yd.id,
      sanPhamTruoc: tl.sanPham ?? env.triNho.sanPhamTruoc,
      tenHangTruoc: tl.tenHangHoi ?? (ctx.tenHang || env.triNho.tenHangTruoc),
    },
    yDinh: yd.id,
  }
}

function nguCanh(cauHoi: string, pt: PhanTich, tenHang: string, env: MoiTruong): NguCanh {
  return {
    cauHoi,
    pt,
    tenHang,
    daiTu: coDaiTu(pt),
    triNho: env.triNho,
    can: env.can,
    taiKhoan: env.taiKhoan,
    api: env.api,
    homNay: env.homNay,
    duongDan: env.duongDan,
  }
}

/** Hỏi Claude qua máy chủ. Lỗi → khối lưu ý (để nơi gọi ghép với câu "chưa hiểu"). */
async function hoiClaude(cau: string, env: MoiTruong): Promise<{ ketQua?: KetQua; loi?: Khoi }> {
  try {
    const kq = await (env.claude as ClaudeApi).hoi({
      cauHoi: cau,
      lichSu: env.lichSuGanDay ?? [],
      duongDan: env.duongDan,
    })
    const traLoi = locLienKet({ khoi: khoiTuClaude(kq), yDinh: 'claude' }, env.can)
    return { ketQua: { traLoi, triNho: { ...env.triNho, yDinhTruoc: undefined }, yDinh: 'claude' } }
  } catch (e) {
    const noiDung = isNetworkError(e)
      ? 'Đang mất mạng nên chưa hỏi được Claude.'
      : `Chưa hỏi được Claude: ${e instanceof Error ? e.message : String(e)}`
    return { loi: { loai: 'luu-y', tone: 'canh-bao', noiDung } }
  }
}

/** Tên hàng trong câu: phần còn lại (đại từ "nó / món này" → rỗng, dùng mặt hàng vừa nói). */
const tenHangTrongCau = (pt: PhanTich) => pt.conLai.filter((t) => t !== 'no').join(' ')

/** Trả lời một câu hỏi. */
export async function hoi(cauHoi: string, env: MoiTruong): Promise<KetQua> {
  // 0) "Hỏi Claude: …" — người dùng muốn hỏi thẳng Claude
  const tienTo = tachTienToClaude(cauHoi)
  if (tienTo !== null) {
    const loiNoi = (noiDung: string): KetQua => ({
      traLoi: { khoi: [{ loai: 'luu-y', tone: 'canh-bao', noiDung }] },
      triNho: env.triNho,
    })
    if (!env.claude) return loiNoi('Máy chủ chưa bật trả lời bằng Claude — hỏi trực tiếp câu của bạn nhé.')
    if (!tienTo)
      return loiNoi('Bạn muốn hỏi Claude điều gì? Gõ ví dụ: "Hỏi Claude: tuần này bán chạy nhất món gì".')
    const r = await hoiClaude(tienTo, env)
    return r.ketQua ?? { traLoi: { khoi: [r.loi as Khoi] }, triNho: env.triNho }
  }

  const pt = phanTich(cauHoi)
  const bo = layBoHieuCau()
  const xep = bo.xepHang(pt)
  const top = xep[0]
  const tenHang = tenHangTrongCau(pt)

  // 1) Hỏi tiếp: "còn pepsi?" → giữ ý định trước, đổi mặt hàng (nếu câu không tự rõ ý khác)
  const truoc = env.triNho.yDinhTruoc ? THEO_ID.get(env.triNho.yDinhTruoc) : undefined
  const laHoiTiep = HOI_TIEP.test(pt.tu.join(' ')) && pt.tu.length <= 8
  if (truoc?.coTenHang && laHoiTiep && tenHang) {
    const ytop = top ? THEO_ID.get(top.id) : undefined
    const yKhac =
      ytop &&
      ytop.id !== truoc.id &&
      top &&
      top.diem >= NGUONG_CHAC &&
      !ytop.khaiNiemChinh?.includes('TON_KHO')
    if (!yKhac) return chay(truoc, nguCanh(cauHoi, pt, tenHang, env), env)
  }

  // 2) Chắc chắn
  if (top && top.diem >= NGUONG_CHAC) {
    const yd = THEO_ID.get(top.id) as YDinh
    return chay(yd, nguCanh(cauHoi, pt, tenHang, env), env)
  }

  // 3) Chỉ có tên hàng (không rõ hỏi gì) → thẻ mặt hàng; không thấy hàng nào (kể cả gần đúng) → xuống bước 4–5
  let khongThayHang = false
  if (tenHang && env.can('HANG_HOA_XEM') && (!top || top.diem < NGUONG_CHAC)) {
    try {
      const tl = await traLoiTheSanPham(nguCanh(cauHoi, pt, tenHang, env))
      const timThay = tl.sanPham || tl.tenHangHoi
      khongThayHang = !timThay && !tl.goiY?.length
      if (timThay || (!khongThayHang && (!top || top.diem < NGUONG_GOI_Y))) {
        const sach = locLienKet({ ...tl, yDinh: 'sp-thong-tin' }, env.can)
        return {
          traLoi: sach,
          triNho: {
            yDinhTruoc: 'sp-thong-tin',
            sanPhamTruoc: tl.sanPham ?? env.triNho.sanPhamTruoc,
            tenHangTruoc: tl.tenHangHoi ?? tenHang,
          },
          yDinh: timThay ? 'sp-thong-tin' : undefined,
        }
      }
    } catch (e) {
      return { traLoi: loiThanhCau(e), triNho: env.triNho }
    }
  }

  // 4) Lưng chừng → "Ý bạn là…?"
  const luaChon = xep
    .filter((x) => x.diem >= NGUONG_GOI_Y * 0.8)
    .map((x) => THEO_ID.get(x.id) as YDinh)
    .filter((y) => y.nhom !== 'tro-chuyen' && duocHoi(y, env.can))
    .slice(0, 3)
  if (top && top.diem >= NGUONG_GOI_Y && luaChon.length)
    return {
      traLoi: {
        khoi: [{ loai: 'van-ban', noiDung: 'Mình chưa chắc ý bạn. Có phải bạn muốn hỏi:' }],
        goiY: [...luaChon.map((y) => y.tieuDe), ...(env.claude ? [cauHoiClaude(cauHoi)] : [])],
      },
      triNho: env.triNho,
    }

  // 5) Không hiểu → Claude (nếu máy chủ bật); lỗi thì nói chưa hiểu kèm lý do
  let loiClaude: Khoi | undefined
  if (env.claude) {
    const r = await hoiClaude(cauHoi, env)
    if (r.ketQua) return r.ketQua
    loiClaude = r.loi
  }

  return {
    traLoi: {
      khoi: [
        ...(loiClaude ? [loiClaude] : []),
        {
          loai: 'van-ban',
          noiDung:
            (khongThayHang
              ? `Xin lỗi, mình chưa hiểu câu này (cũng không thấy mặt hàng nào tên "${tenHang}"). `
              : 'Xin lỗi, mình chưa hiểu câu này. ') +
            'Mình trả lời về hàng hóa, số liệu bán hàng, đề xuất AI và cách dùng phần mềm. Bạn thử hỏi cách khác, hoặc chọn:',
        },
      ],
      goiY: [
        'Bạn giúp được gì?',
        ...(env.can('HANG_HOA_XEM') ? ['Hàng nào sắp hết hạn?'] : []),
        'Phím tắt khi bán hàng',
      ],
    },
    triNho: env.triNho,
  }
}
