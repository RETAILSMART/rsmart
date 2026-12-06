/**
 * SePay — tự xác nhận tiền chuyển khoản (chủ dự án chốt 06/12/2026: cả hỏi định kỳ lẫn webhook; POS báo xanh, thu ngân
 * bấm Enter). Máy chủ giữ giao dịch tiền VÀO 3 ngày gần nhất của ĐÚNG tài khoản nhận tiền (Thiết lập › Cửa hàng):
 *
 * - Hỏi định kỳ (khóa API `SEPAY_API_TOKEN`): POS đang hiện QR hỏi `tienVe` → máy chủ gọi SePay tối đa 1 lần / 3 giây
 *   (dùng chung cho mọi máy POS, SePay cho 2 lần / giây); nền mỗi `RSMART_SEPAY_CHU_KY_GIAY` (mặc định 120) giây.
 * - Webhook (khóa `SEPAY_WEBHOOK_KEY`, chỉ khi máy chủ có HTTPS — VPS): SePay POST ngay khi có tiền.
 * - Đối soát tự động: giao dịch có mã "RSM xxxxxxxx" + đúng số tiền của phiếu thu chuyển khoản → Doi_soat_chuyen_khoan
 *   (KHOP, nguoiTao null, nguon SEPAY — DMC-30). Tiền về TRƯỚC khi hóa đơn được lưu → thử lại ở các lượt sau (≤ 3 ngày).
 *   Giao dịch không khớp chắc chắn để người dùng xử lý ở Sổ quỹ › Đối soát chuyển khoản (nút "Lấy từ SePay").
 *
 * Không ghi khóa / URL có khóa vào log (INV-14). Giao dịch chỉ nằm trong bộ nhớ (khởi động lại → tải lại 3 ngày).
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import type { DongSaoKeBody, TienVeSePay, TrangThaiSePay } from '../../../frontend/src/api/types.ts'
import { type LocalDate, addDays, businessDate } from '../../../frontend/src/domain/date.ts'
import { khoaDongSaoKe, maRsmTrongNoiDung } from '../../../frontend/src/domain/saoKe.ts'
import { collection, transaction } from '../../../frontend/src/nghiep-vu/db.ts'
import { serverNow } from '../../../frontend/src/nghiep-vu/handlers/http.ts'
import { HE_THONG, type ServiceContext } from '../../../frontend/src/nghiep-vu/services/core.ts'
import {
  doiSoatTuDong,
  khoangNgay,
  phamViDoiSoat,
} from '../../../frontend/src/nghiep-vu/services/doiSoatChuyenKhoan.ts'
import { BACKEND_DIR, readEnvFile } from '../config.ts'
import {
  type GiaoDichSePay,
  LoiSePay,
  SEPAY_API_MAC_DINH,
  type SePayApi,
  taoSePayApi,
  thoiDiemSePay,
  tuWebhook,
} from './client.ts'

/** Giữ giao dịch trong bộ nhớ bao lâu (ngày) — cũng là cửa sổ thử đối soát lại. */
export const SO_NGAY_GIU = 3
/** Khoảng tối thiểu giữa 2 lần gọi SePay (ms) — mọi máy POS dùng chung một kết quả. */
export const KHOANG_GOI_TOI_THIEU_MS = 3000
/** POS báo đủ tiền → đối soát lại sau chừng này (ms), đủ để thu ngân lưu hóa đơn. */
export const TRE_DOI_SOAT_SAU_TIEN_VE_MS = 30_000
/** Màn "Lấy từ SePay": tối đa 31 ngày một lần. */
export const SO_NGAY_TOI_DA_LAY = 31

export interface SePayConfig {
  apiToken: string | null
  webhookKey: string | null
  /** RSMART_SEPAY=off → tắt hẳn dù có khóa. */
  tat: boolean
  baseUrl: string
  /** Chu kỳ đồng bộ + đối soát nền (giây); 0 = không chạy nền. */
  chuKyGiay: number
}

export function loadSePayConfig(env: NodeJS.ProcessEnv = process.env): SePayConfig {
  const local = readEnvFile(path.join(BACKEND_DIR, '.env.local'))
  const lay = (k: string) => env[k] ?? local[k]
  const chuKy = Number(lay('RSMART_SEPAY_CHU_KY_GIAY') ?? 120)
  return {
    apiToken: lay('SEPAY_API_TOKEN')?.trim() || null,
    webhookKey: lay('SEPAY_WEBHOOK_KEY')?.trim() || null,
    tat: lay('RSMART_SEPAY') === 'off',
    baseUrl: lay('SEPAY_API_URL')?.trim() || SEPAY_API_MAC_DINH,
    chuKyGiay: Number.isFinite(chuKy) && chuKy >= 0 ? chuKy : 120,
  }
}

export type KetQuaWebhook = { status: number; body: { success: boolean; message?: string } }

export interface SePay {
  readonly bat: boolean
  readonly hoiDinhKy: boolean
  readonly webhook: boolean
  trangThai(): Promise<TrangThaiSePay>
  /** POS: tiền mang mã RSM `ma` (8 ký tự in hoa) đã về chưa, so với `soTien`. */
  tienVe(ma: string, soTien: number): Promise<TienVeSePay>
  /** Gọi SePay lấy giao dịch mới (bỏ qua nếu vừa gọi < 3 giây, trừ khi `batBuoc`). */
  dongBo(o?: { batBuoc?: boolean }): Promise<{ giaoDichMoi: number }>
  /** Đối soát tự động các giao dịch chưa xong. */
  doiSoat(): Promise<number>
  /** Màn Đối soát: giao dịch tiền vào trong khoảng ngày → dòng sao kê (cho luồng xem trước có sẵn). */
  dongTrongKhoang(tu: LocalDate, den: LocalDate): Promise<DongSaoKeBody[]>
  nhanWebhook(authorization: string | null, body: unknown): Promise<KetQuaWebhook>
  batDau(): void
  dung(): void
}

export interface SePayDeps {
  api?: SePayApi | null
  now?: () => Date
  log?: (m: string) => void
  /** Số tài khoản nhận tiền đang khai (mặc định: Cua_hang.taiKhoanNhanTien). */
  docSoTaiKhoan?: () => Promise<string | null>
  /** Ghi đối soát tự động (mặc định: giao dịch Mongo với người thực hiện HE_THONG). */
  ghiDoiSoat?: (dong: DongSaoKeBody[]) => Promise<{ soKhop: number; khoaXong: string[] }>
}

const bam = (s: string) => createHash('sha256').update(s).digest()

/** So khóa webhook thời gian hằng ("Apikey <khóa>", không phân biệt hoa thường chữ Apikey). */
export function khoaWebhookDung(authorization: string | null, khoa: string): boolean {
  const m = /^\s*apikey\s+(\S+)\s*$/i.exec(authorization ?? '')
  return m ? timingSafeEqual(bam(m[1] as string), bam(khoa)) : false
}

/** Giao dịch SePay → dòng sao kê (khóa = ngày | số tiền | REF:tham chiếu ngân hàng, hoặc SEPAY-<id>). */
export const dongTuGiaoDich = (g: GiaoDichSePay, hang: number): DongSaoKeBody => ({
  hang,
  ngay: g.ngay,
  thoiDiem: g.thoiDiem,
  soTien: g.soTien,
  noiDung: g.noiDung,
  maThamChieu: g.maThamChieu ?? `SEPAY-${g.id}`,
})

const thongBaoLoi = (e: unknown) =>
  e instanceof LoiSePay ? e.message : 'Lỗi khi đọc giao dịch SePay — xem nhật ký máy chủ.'

async function soTaiKhoanMacDinh(): Promise<string | null> {
  const [ch] = await collection('Cua_hang')
  return ch?.taiKhoanNhanTien?.soTaiKhoan ?? null
}

async function ghiDoiSoatMacDinh(dong: DongSaoKeBody[]) {
  const { tu, den } = khoangNgay(dong)
  const [ch] = await collection('Cua_hang')
  const now = serverNow()
  const ctx: ServiceContext = {
    maCuaHang: ch?.maCuaHang ?? 'CH001',
    maNguoiDung: HE_THONG,
    can: () => true,
    now,
    today: businessDate(now),
    diaChiIP: null,
  }
  return transaction(phamViDoiSoat(tu, den, dong.map(khoaDongSaoKe)), (tx) =>
    doiSoatTuDong(tx, ctx, dong, 'SEPAY'),
  )
}

export function taoSePay(cfg: SePayConfig, deps: SePayDeps = {}): SePay {
  const now = deps.now ?? (() => new Date())
  const log = deps.log ?? (() => {})
  const api =
    deps.api !== undefined
      ? deps.api
      : cfg.apiToken
        ? taoSePayApi({ token: cfg.apiToken, baseUrl: cfg.baseUrl })
        : null
  const hoiDinhKy = !cfg.tat && api !== null
  const webhook = !cfg.tat && cfg.webhookKey !== null
  const bat = hoiDinhKy || webhook
  const docSoTaiKhoan = deps.docSoTaiKhoan ?? soTaiKhoanMacDinh
  const ghiDoiSoat = deps.ghiDoiSoat ?? ghiDoiSoatMacDinh

  const giaoDich = new Map<string, GiaoDichSePay>()
  const khoaXong = new Set<string>()
  let soTaiKhoanDangTheoDoi: string | null = null
  let lanGoiCuoi = 0
  let lanDongBoCuoi: string | null = null
  let lanWebhookCuoi: string | null = null
  let loiCuoi: string | null = null
  let tamDungDen = 0
  let dangDongBo: Promise<{ giaoDichMoi: number }> | null = null
  let dangDoiSoat: Promise<number> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let hen: ReturnType<typeof setTimeout> | null = null

  const khoa = (g: GiaoDichSePay) => khoaDongSaoKe(dongTuGiaoDich(g, 0))

  const donDep = () => {
    const moc = now().getTime() - SO_NGAY_GIU * 86_400_000
    for (const [id, g] of giaoDich)
      if (Date.parse(g.thoiDiem) < moc) {
        giaoDich.delete(id)
        khoaXong.delete(khoa(g))
      }
  }

  /** Thêm giao dịch đúng tài khoản; trả số giao dịch mới. */
  const them = (ds: readonly GiaoDichSePay[], soTaiKhoan: string) => {
    let moi = 0
    for (const g of ds)
      if (g.soTaiKhoan === soTaiKhoan && !giaoDich.has(g.id)) {
        giaoDich.set(g.id, g)
        moi++
      }
    donDep()
    return moi
  }

  /** Đổi tài khoản nhận tiền → bỏ dữ liệu cũ. */
  const doiTaiKhoan = (tk: string | null) => {
    if (tk !== soTaiKhoanDangTheoDoi) {
      giaoDich.clear()
      khoaXong.clear()
      soTaiKhoanDangTheoDoi = tk
    }
  }

  const maxId = (): string | undefined => {
    let max: number | null = null
    for (const id of giaoDich.keys()) {
      const n = Number(id)
      if (Number.isSafeInteger(n) && (max === null || n > max)) max = n
    }
    return max === null ? undefined : String(max)
  }

  async function goiDongBo(): Promise<{ giaoDichMoi: number }> {
    if (!api) return { giaoDichMoi: 0 }
    const tk = await docSoTaiKhoan()
    doiTaiKhoan(tk)
    if (!tk) {
      loiCuoi = 'Chưa khai tài khoản nhận tiền (Thiết lập › Cửa hàng) — chưa đọc giao dịch SePay.'
      return { giaoDichMoi: 0 }
    }
    lanGoiCuoi = now().getTime()
    try {
      const sinceId = maxId()
      const ds = await api.danhSach(
        sinceId
          ? { soTaiKhoan: tk, sinceId }
          : { soTaiKhoan: tk, tuThoiDiem: thoiDiemSePay(new Date(lanGoiCuoi - SO_NGAY_GIU * 86_400_000)) },
      )
      const moi = them(ds, tk)
      lanDongBoCuoi = now().toISOString()
      loiCuoi = null
      return { giaoDichMoi: moi }
    } catch (e) {
      if (e instanceof LoiSePay && e.retryAfterSec) tamDungDen = now().getTime() + e.retryAfterSec * 1000
      loiCuoi = thongBaoLoi(e)
      log(`SePay: ${loiCuoi}`)
      throw e
    }
  }

  const dongBo: SePay['dongBo'] = async (o = {}) => {
    if (!hoiDinhKy) return { giaoDichMoi: 0 }
    if (dangDongBo) return dangDongBo
    const t = now().getTime()
    if (t < tamDungDen) return { giaoDichMoi: 0 }
    if (!o.batBuoc && t - lanGoiCuoi < KHOANG_GOI_TOI_THIEU_MS) return { giaoDichMoi: 0 }
    dangDongBo = goiDongBo().finally(() => {
      dangDongBo = null
    })
    return dangDongBo
  }

  const doiSoat: SePay['doiSoat'] = async () => {
    if (!bat) return 0
    if (dangDoiSoat) return dangDoiSoat
    const cho = [...giaoDich.values()]
      .filter((g) => !khoaXong.has(khoa(g)))
      .sort((a, b) => a.thoiDiem.localeCompare(b.thoiDiem))
    if (!cho.length) return 0
    dangDoiSoat = (async () => {
      try {
        const r = await ghiDoiSoat(cho.map((g, i) => dongTuGiaoDich(g, i + 1)))
        for (const k of r.khoaXong) khoaXong.add(k)
        if (r.soKhop) log(`SePay: tự đối soát ${r.soKhop} phiếu thu chuyển khoản.`)
        return r.soKhop
      } catch (e) {
        log(`SePay: đối soát tự động lỗi — ${e instanceof Error ? e.message : String(e)}`)
        return 0
      } finally {
        dangDoiSoat = null
      }
    })()
    return dangDoiSoat
  }

  const henDoiSoat = (sauMs: number) => {
    if (hen) return
    hen = setTimeout(() => {
      hen = null
      void doiSoat()
    }, sauMs)
    hen.unref?.()
  }

  return {
    bat,
    hoiDinhKy,
    webhook,

    async trangThai() {
      const tk = bat ? await docSoTaiKhoan() : null
      let moiNhat: string | null = null
      for (const g of giaoDich.values()) if (!moiNhat || g.thoiDiem > moiNhat) moiNhat = g.thoiDiem
      return {
        bat,
        hoiDinhKy,
        webhook,
        soTaiKhoan: tk,
        lanDongBoCuoi,
        lanWebhookCuoi,
        giaoDichMoiNhat: moiNhat,
        loiCuoi: bat && !tk ? 'Chưa khai tài khoản nhận tiền (Thiết lập › Cửa hàng).' : loiCuoi,
        soGiaoDich: giaoDich.size,
      }
    },

    async tienVe(ma, soTien) {
      const kiemLuc = now().toISOString()
      if (!bat) return { trangThai: 'TAT', soTienDaNhan: 0, thoiDiem: null, nganHang: null, kiemLuc }
      try {
        await dongBo()
      } catch {
        // Lỗi SePay → trả theo dữ liệu đang có (loiCuoi hiện ở trạng thái)
      }
      const khop = [...giaoDich.values()].filter((g) => maRsmTrongNoiDung(g.noiDung) === ma)
      const daNhan = khop.reduce((s, g) => s + g.soTien, 0)
      const cuoi = khop.sort((a, b) => b.thoiDiem.localeCompare(a.thoiDiem))[0]
      const trangThai =
        daNhan === 0 ? 'CHUA_THAY' : daNhan === soTien ? 'DU' : daNhan > soTien ? 'THUA' : 'THIEU'
      if (trangThai === 'DU' || trangThai === 'THUA') henDoiSoat(TRE_DOI_SOAT_SAU_TIEN_VE_MS)
      return {
        trangThai,
        soTienDaNhan: daNhan,
        thoiDiem: cuoi?.thoiDiem ?? null,
        nganHang: cuoi?.nganHang ?? null,
        kiemLuc,
      }
    },

    dongBo,
    doiSoat,

    async dongTrongKhoang(tu, den) {
      const tk = await docSoTaiKhoan()
      doiTaiKhoan(tk)
      if (!tk) return []
      let ds: GiaoDichSePay[]
      if (api && hoiDinhKy) {
        ds = await api.danhSach({
          soTaiKhoan: tk,
          tuThoiDiem: `${tu} 00:00:00`,
          denThoiDiem: `${den} 23:59:59`,
        })
        them(ds, tk)
        lanGoiCuoi = now().getTime()
      } else ds = [...giaoDich.values()]
      return ds
        .filter((g) => g.soTaiKhoan === tk && g.ngay >= tu && g.ngay <= den)
        .sort((a, b) => a.thoiDiem.localeCompare(b.thoiDiem))
        .map((g, i) => dongTuGiaoDich(g, i + 1))
    },

    async nhanWebhook(authorization, body) {
      if (!webhook || !cfg.webhookKey) return { status: 404, body: { success: false } }
      if (!khoaWebhookDung(authorization, cfg.webhookKey))
        return { status: 401, body: { success: false, message: 'Sai khóa webhook' } }
      lanWebhookCuoi = now().toISOString()
      const g = tuWebhook(body)
      // Tiền ra / sai dạng: trả thành công để SePay không gửi lại (không có gì cần ghi)
      if (!g) return { status: 200, body: { success: true } }
      const tk = await docSoTaiKhoan()
      doiTaiKhoan(tk)
      if (!tk || g.soTaiKhoan !== tk) return { status: 200, body: { success: true } }
      if (them([g], tk)) henDoiSoat(0)
      return { status: 200, body: { success: true } }
    },

    batDau() {
      if (!bat || timer || cfg.chuKyGiay <= 0) return
      const chay = async () => {
        try {
          await dongBo({ batBuoc: true })
        } catch {
          // đã ghi loiCuoi + log
        }
        await doiSoat()
      }
      timer = setInterval(() => void chay(), cfg.chuKyGiay * 1000)
      timer.unref?.()
      setTimeout(() => void chay(), 2000).unref?.()
      log(
        `SePay: bật (${[hoiDinhKy ? 'hỏi định kỳ' : null, webhook ? 'webhook' : null].filter(Boolean).join(' + ')}).`,
      )
    },

    dung() {
      if (timer) clearInterval(timer)
      if (hen) clearTimeout(hen)
      timer = null
      hen = null
    },
  }
}

/** Ngày hợp lệ cho "Lấy từ SePay" (≤ 31 ngày, không quá hôm nay + 1). */
export function khoangLayHopLe(tu: LocalDate, den: LocalDate, homNay: LocalDate): string | null {
  if (den < tu) return 'denNgay trước tuNgay'
  if (addDays(tu, SO_NGAY_TOI_DA_LAY - 1) < den) return `Tối đa ${SO_NGAY_TOI_DA_LAY} ngày mỗi lần`
  if (den > addDays(homNay, 1)) return 'denNgay ở tương lai'
  return null
}
