/**
 * BÁN KHI MẤT MẠNG (Phase 5 · B6 — chủ dự án chốt 17/11/2026): 1 máy POS, tối đa 1 ca; tiền mặt + thẻ/chuyển khoản (thu
 * ngân tự xác nhận đã nhận tiền); máy chủ kiểm giá & khuyến mại TẠI LÚC BÁN; thiếu tồn khi gửi → máy chủ tự kiểm kê thừa.
 *
 * - Hàng đợi hóa đơn của từng người dùng lưu trên máy (localStorage — tải lại trang khi CÓ mạng không mất hóa đơn chưa
 *   gửi). Mỗi hóa đơn mang mã tạm (TAM0001…) để in cho khách; mã HD chính thức do máy chủ cấp khi đồng bộ.
 * - Gửi lại an toàn: idempotencyKey của tab → máy chủ không ghi trùng kể cả khi lần đầu đã tới máy chủ nhưng mất phản hồi.
 * - Lỗi nghiệp vụ khi gửi (giá không khớp lúc bán, không còn lô nào để kiểm kê…) → "Cần xử lý" để quản lý quyết định.
 * - Danh mục hàng tải về máy khi có mạng → ô tìm hàng / quét mã vạch vẫn chạy khi mất mạng.
 */
import { ApiError } from '../../api/client.ts'
import type { HoaDon, HoaDonBody, SanPhamListItem } from '../../api/types.ts'
import { type IsoInstant, businessDate } from '../../domain/date.ts'
import { mulDecimal } from '../../domain/decimal.ts'
import { normalizeVi, sanPhamMatch } from '../../domain/text.ts'
import type { PosTab, TabPricing } from './posStore.ts'

/** Cảnh báo khi hóa đơn chưa gửi cũ hơn số giờ này (máy chủ chỉ nhận trong 24 giờ) hoặc nhiều hơn số hóa đơn này. */
export const CANH_BAO_SO_GIO = 8
export const CANH_BAO_SO_HOA_DON = 300
/** Số hóa đơn "vừa gửi" giữ lại để thu ngân đối chiếu mã tạm ↔ mã chính thức. */
const GIU_DA_GUI = 30

/** Lỗi do mạng (không tới được máy chủ) — khác lỗi nghiệp vụ máy chủ trả về. */
export function isNetworkError(e: unknown): boolean {
  // Cổng / proxy không nối được máy chủ: 502–504 không kèm body lỗi của RSMart
  if (e instanceof ApiError) return e.code === 'LOI_KHONG_XAC_DINH' && e.status >= 502 && e.status <= 504
  return e instanceof TypeError // fetch: "Failed to fetch" / "NetworkError when attempting to fetch resource"
}

/** Phiên đăng nhập hết hạn / phải đổi mật khẩu → dừng gửi, giữ nguyên hàng đợi (đăng nhập lại rồi tự gửi tiếp). */
const isAuthError = (e: unknown) =>
  e instanceof ApiError && (e.status === 401 || (e.status === 403 && e.code === 'CAN_DOI_MAT_KHAU'))

export interface HoaDonOffline {
  maTam: string
  body: HoaDonBody
  thoiDiemBan: IsoInstant
  tongThanhToan: number
  trangThai: 'CHO_GUI' | 'CAN_XU_LY'
  loi: { code: string; message: string } | null
  soLanGui: number
}

export interface HoaDonDaGui {
  maTam: string
  maHoaDon: string
  tongThanhToan: number
  canhBao: string[]
  guiLuc: IsoInstant
}

export interface OfflineSnapshot {
  hangDoi: readonly HoaDonOffline[]
  daGui: readonly HoaDonDaGui[]
  /** false = vừa gặp lỗi mạng → bán offline ngay, không chờ request thất bại. */
  mangOn: boolean
  /** Không lưu được hàng đợi xuống máy (bộ nhớ trình duyệt đầy / bị chặn) → không được tải lại trang. */
  luuLoi: boolean
  dangGui: boolean
}

interface Persisted {
  v: 1
  hangDoi: HoaDonOffline[]
  daGui: HoaDonDaGui[]
  demTam: number
}

const isPersisted = (v: unknown): v is Persisted =>
  typeof v === 'object' &&
  v !== null &&
  (v as Persisted).v === 1 &&
  Array.isArray((v as Persisted).hangDoi) &&
  Array.isArray((v as Persisted).daGui) &&
  typeof (v as Persisted).demTam === 'number'

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function readPersisted(key: string): Persisted | null {
  try {
    const raw = storage()?.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return isPersisted(parsed) ? parsed : null
  } catch {
    return null
  }
}

export class OfflineQueue {
  private state: OfflineSnapshot
  private demTam = 0
  private readonly listeners = new Set<() => void>()
  private readonly key: string

  constructor(userKey: string) {
    this.key = `rsmart.pos.offline.v1.${userKey}`
    const saved = readPersisted(this.key)
    this.demTam = saved?.demTam ?? 0
    this.state = {
      hangDoi: saved?.hangDoi ?? [],
      daGui: saved?.daGui ?? [],
      mangOn: typeof navigator === 'undefined' || navigator.onLine !== false,
      luuLoi: false,
      dangGui: false,
    }
  }

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  readonly getSnapshot = () => this.state

  private commit(patch: Partial<OfflineSnapshot>, persist = true) {
    this.state = { ...this.state, ...patch }
    if (persist) {
      const data: Persisted = {
        v: 1,
        hangDoi: [...this.state.hangDoi],
        daGui: [...this.state.daGui],
        demTam: this.demTam,
      }
      try {
        const s = storage()
        if (!s) throw new Error('Không có bộ nhớ trình duyệt')
        s.setItem(this.key, JSON.stringify(data))
        if (this.state.luuLoi) this.state = { ...this.state, luuLoi: false }
      } catch {
        this.state = { ...this.state, luuLoi: true }
      }
    }
    for (const fn of this.listeners) fn()
  }

  /** Ghi hóa đơn bán lúc mất mạng vào hàng đợi — trả bản ghi kèm mã tạm để in cho khách. */
  enqueue(body: HoaDonBody, tongThanhToan: number, thoiDiemBan: IsoInstant): HoaDonOffline {
    const same = this.state.hangDoi.find((h) => h.body.idempotencyKey === body.idempotencyKey)
    if (same) return same
    this.demTam += 1
    const item: HoaDonOffline = {
      maTam: `TAM${String(this.demTam).padStart(4, '0')}`,
      body: { ...body, banOffline: true, thoiDiemBan },
      thoiDiemBan,
      tongThanhToan,
      trangThai: 'CHO_GUI',
      loi: null,
      soLanGui: 0,
    }
    this.commit({ hangDoi: [...this.state.hangDoi, item], mangOn: false })
    return item
  }

  private markSent(maTam: string, hd: HoaDon, guiLuc: IsoInstant): HoaDonDaGui {
    const done: HoaDonDaGui = {
      maTam,
      maHoaDon: hd.maHoaDon,
      tongThanhToan: hd.tongThanhToan,
      canhBao: hd.canhBao ?? [],
      guiLuc,
    }
    this.commit({
      hangDoi: this.state.hangDoi.filter((h) => h.maTam !== maTam),
      daGui: [done, ...this.state.daGui].slice(0, GIU_DA_GUI),
    })
    return done
  }

  private markFailed(maTam: string, e: unknown) {
    const loi =
      e instanceof ApiError
        ? { code: e.code, message: e.message }
        : { code: 'LOI_KHONG_XAC_DINH', message: e instanceof Error ? e.message : String(e) }
    this.commit({
      hangDoi: this.state.hangDoi.map((h) =>
        h.maTam === maTam ? { ...h, trangThai: 'CAN_XU_LY', loi, soLanGui: h.soLanGui + 1 } : h,
      ),
    })
  }

  /** Quản lý đã xử lý nguyên nhân (nhập hàng, kiểm kho…) → đưa hóa đơn về hàng chờ gửi. */
  retry(maTam: string) {
    this.commit({
      hangDoi: this.state.hangDoi.map((h) =>
        h.maTam === maTam ? { ...h, trangThai: 'CHO_GUI', loi: null } : h,
      ),
    })
  }

  /** Bỏ hẳn hóa đơn (không ghi vào hệ thống) — chỉ với hóa đơn cần xử lý. */
  discard(maTam: string) {
    this.commit({
      hangDoi: this.state.hangDoi.filter((h) => !(h.maTam === maTam && h.trangThai === 'CAN_XU_LY')),
    })
  }

  setMangOn(mangOn: boolean) {
    if (this.state.mangOn !== mangOn) this.commit({ mangOn }, false)
  }

  /**
   * Gửi lần lượt các hóa đơn chờ gửi (đúng thứ tự bán). Lỗi mạng → dừng, giữ hàng đợi; lỗi nghiệp vụ → "Cần xử lý" rồi
   * gửi tiếp hóa đơn sau. Chỉ một lượt gửi chạy tại một thời điểm.
   */
  async sync(send: (body: HoaDonBody) => Promise<HoaDon>, now: () => IsoInstant): Promise<HoaDonDaGui[]> {
    if (this.state.dangGui) return []
    this.commit({ dangGui: true }, false)
    const sent: HoaDonDaGui[] = []
    try {
      for (const item of this.state.hangDoi.filter((h) => h.trangThai === 'CHO_GUI')) {
        try {
          const hd = await send(item.body)
          sent.push(this.markSent(item.maTam, hd, now()))
          this.setMangOn(true)
        } catch (e) {
          if (isNetworkError(e)) {
            this.setMangOn(false)
            break
          }
          if (isAuthError(e)) break
          this.setMangOn(true)
          this.markFailed(item.maTam, e)
        }
      }
    } finally {
      this.commit({ dangGui: false }, false)
    }
    return sent
  }
}

const queues = new Map<string, OfflineQueue>()

/** Hàng đợi của người dùng (một bản cho cả ứng dụng). */
export function offlineQueue(userKey: string): OfflineQueue {
  let q = queues.get(userKey)
  if (!q) {
    q = new OfflineQueue(userKey)
    queues.set(userKey, q)
  }
  return q
}

/** Chỉ cho test: quên các hàng đợi đã nạp (đọc lại từ localStorage). */
export function resetOfflineQueues(): void {
  queues.clear()
}

export interface OfflineWarning {
  type: 'warning' | 'error'
  message: string
}

/** Cảnh báo phạm vi bán offline (1 ca): hóa đơn chưa gửi quá cũ / quá nhiều, không lưu được xuống máy. */
export function offlineWarnings(s: OfflineSnapshot, now: IsoInstant): OfflineWarning[] {
  const out: OfflineWarning[] = []
  if (s.luuLoi)
    out.push({
      type: 'error',
      message: 'Không lưu được hóa đơn offline xuống máy — KHÔNG tải lại trang cho tới khi gửi xong.',
    })
  const oldest = s.hangDoi[0]
  if (oldest) {
    const gio = (Date.parse(now) - Date.parse(oldest.thoiDiemBan)) / 3_600_000
    if (gio >= CANH_BAO_SO_GIO)
      out.push({
        type: 'warning',
        message: `Hóa đơn offline cũ nhất đã ${Math.floor(gio)} giờ chưa gửi — máy chủ chỉ nhận trong 24 giờ, cần có mạng sớm.`,
      })
  }
  if (s.hangDoi.length > CANH_BAO_SO_HOA_DON)
    out.push({
      type: 'warning',
      message: `${s.hangDoi.length} hóa đơn chưa gửi — vượt ${CANH_BAO_SO_HOA_DON} hóa đơn khuyến nghị cho một ca bán offline.`,
    })
  return out
}

// ---------------------------------------------------------------- Danh mục hàng trên máy (tìm hàng khi mất mạng)

/** Tìm như máy chủ (tên không dấu, mã, mã vạch…), tối đa `limit` kết quả, theo mã hàng. */
export function searchCatalog(items: readonly SanPhamListItem[], q: string, limit = 10): SanPhamListItem[] {
  if (!normalizeVi(q)) return []
  const ranked = items.map((sp) => ({ sp, r: sanPhamMatch(sp, q) })).filter((x) => x.r > 0)
  // sort ổn định: khớp đủ từ trước, gõ tắt sau — cùng thứ tự với máy chủ
  return ranked
    .sort((a, b) => b.r - a.r)
    .map((x) => x.sp)
    .slice(0, limit)
}

// ---------------------------------------------------------------- Hóa đơn tạm (in cho khách khi mất mạng)

/** Hóa đơn tạm để in ngay — số tiền theo POS (cùng engine với máy chủ); mã chính thức cấp khi gửi được. */
export function hoaDonTam(o: {
  item: HoaDonOffline
  tab: PosTab
  pricing: TabPricing
  nguoiBan: { maNguoiDung: string; hoTen: string }
}): HoaDon {
  const { item, tab, pricing } = o
  const totals = pricing.totals
  if (!totals) throw new Error('Hóa đơn chưa tính được tiền')
  const heSo = (l: PosTab['lines'][number]) =>
    l.donViList.find((u) => u.maDonVi === l.maDonVi)?.heSoQuyDoi ?? '1'
  const lines: HoaDon['chiTiet'] = tab.lines.map((l, i) => ({
    dong: i + 1,
    maSKU: l.maSKU,
    tenSanPham: l.tenSanPham,
    maDonVi: l.maDonVi,
    tenDonVi: l.donViList.find((u) => u.maDonVi === l.maDonVi)?.tenDonVi ?? l.maDonVi,
    heSoQuyDoi: heSo(l),
    soLuong: l.soLuong,
    soLuongQuyDoi: mulDecimal(l.soLuong, heSo(l)),
    donGia: l.donGia,
    giamGiaDong: l.giamGiaDong,
    khuyenMai: (pricing.khuyenMaiDong[i] ?? []).map((k) => ({
      maKhuyenMai: k.maKhuyenMai,
      tenKhuyenMai: k.tenKhuyenMai,
      soTienGiam: k.soTienGiam,
    })),
    laHangTang: false,
    giamGiaHoaDonPhanBo: totals.dong[i]?.giamGiaHoaDonPhanBo ?? 0,
    thanhTien: totals.dong[i]?.thanhTien ?? 0,
    lo: [],
    soLuongDaTra: '0',
    daHoan: 0,
  }))
  const gifts: HoaDon['chiTiet'] = pricing.quaTang.map((g, j) => ({
    dong: tab.lines.length + j + 1,
    maSKU: g.maSKU,
    tenSanPham: g.tenSanPham,
    maDonVi: '',
    tenDonVi: g.tenDonVi,
    heSoQuyDoi: '1',
    soLuong: g.soLuong,
    soLuongQuyDoi: g.soLuong,
    donGia: g.donGia,
    giamGiaDong: 0,
    khuyenMai: [],
    laHangTang: true,
    giamGiaHoaDonPhanBo: 0,
    thanhTien: 0,
    lo: [],
    soLuongDaTra: '0',
    daHoan: 0,
  }))
  const tienMat = item.body.thanhToan.find((t) => t.phuongThuc === 'TIEN_MAT')?.soTien ?? 0
  return {
    maHoaDon: item.maTam,
    thoiDiemBan: item.thoiDiemBan,
    ngayNghiepVu: businessDate(item.thoiDiemBan),
    maCa: null,
    maNguoiBan: o.nguoiBan.maNguoiDung,
    tenNguoiBan: o.nguoiBan.hoTen,
    maKhachHang: tab.khachHang?.maKhachHang ?? null,
    tenKhachHang: tab.khachHang?.tenKhachHang ?? 'Khách lẻ',
    soDong: lines.length + gifts.length,
    tongTienHang: totals.tongTienHang,
    giamGiaHoaDon: totals.giamGiaHoaDon,
    tongThanhToan: totals.tongThanhToan,
    phuongThuc: item.body.thanhToan.map((t) => t.phuongThuc),
    trangThai: 'HOAN_THANH',
    coTraHang: false,
    banOffline: true,
    maDatHang: null,
    tienCocTru: 0,
    chiTiet: [...lines, ...gifts],
    khuyenMaiHoaDon: pricing.khuyenMaiHoaDon.map((k) => ({
      maKhuyenMai: k.maKhuyenMai,
      tenKhuyenMai: k.tenKhuyenMai,
      soTienGiam: k.soTienGiam,
    })),
    thanhToan: item.body.thanhToan,
    tienKhachDua: item.body.tienKhachDua,
    tienThua: item.body.tienKhachDua === null ? null : item.body.tienKhachDua - tienMat,
    lyDoHuy: null,
    ghiChu: item.body.ghiChu,
    traHang: [],
  }
}
