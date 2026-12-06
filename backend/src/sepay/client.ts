/**
 * SePay — đọc giao dịch tiền vào của tài khoản ngân hàng đã liên kết trên my.sepay.vn (tài liệu: docs.sepay.vn, đọc
 * 06/12/2026). Chỉ ĐỌC: API v1 `GET {base}/transactions/list` với `Authorization: Bearer <token>`; giới hạn 2 lần gọi /
 * giây / IP, quá → HTTP 429 + header `x-sepay-userapi-retry-after` (giây). Webhook: SePay POST JSON (chuyển đổi ở đây).
 *
 * Giả định (tài liệu không nói rõ, POC): `transaction_date` / `transactionDate` ("yyyy-mm-dd hh:mm:ss") là GIỜ VIỆT NAM;
 * số tiền là chuỗi thập phân "18067000.00" (API) hoặc số (webhook) — đổi sang VND nguyên, không dùng số thực để cộng.
 * Thông báo lỗi KHÔNG BAO GIỜ chứa khóa (INV-14).
 */
import { type IsoInstant, type LocalDate, businessDate } from '../../../frontend/src/domain/date.ts'

export const SEPAY_API_MAC_DINH = 'https://my.sepay.vn/userapi'

export interface GiaoDichSePay {
  /** Mã giao dịch của SePay (chống trùng giữa API và webhook). */
  id: string
  soTaiKhoan: string
  nganHang: string | null
  thoiDiem: IsoInstant
  ngay: LocalDate
  /** Tiền VÀO, VND nguyên > 0. */
  soTien: number
  noiDung: string
  /** Số tham chiếu của ngân hàng (nếu có). */
  maThamChieu: string | null
}

export type MaLoiSePay = 'KHOA_SAI' | 'QUA_TAN_SUAT' | 'MANG' | 'PHAN_HOI_LA'

export class LoiSePay extends Error {
  readonly code: MaLoiSePay
  readonly retryAfterSec: number
  constructor(code: MaLoiSePay, message: string, retryAfterSec = 0) {
    super(message)
    this.code = code
    this.retryAfterSec = retryAfterSec
  }
}

/** "18067000.00" / 18067000 → 18067000 (VND nguyên); phần lẻ ≠ 0 → làm tròn 0,5 lên; sai dạng / ≤ 0 → null. */
export function docSoTien(v: unknown): number | null {
  const s =
    typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(2) : '') : typeof v === 'string' ? v.trim() : ''
  const m = /^(\d{1,15})(?:\.(\d{1,4}))?$/.exec(s)
  if (!m) return null
  const nguyen = Number(m[1])
  const le = (m[2] ?? '0').padEnd(4, '0')
  const so = nguyen + (Number(le) >= 5000 ? 1 : 0)
  return so > 0 ? so : null
}

/** "2026-12-06 10:32:05" (giờ VN) → ISO UTC có mili giây; sai dạng → null. */
export function docThoiDiemVN(v: unknown): IsoInstant | null {
  if (typeof v !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim())
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const t = Date.UTC(y, mo - 1, d, h - 7, mi, s)
  if (Number.isNaN(t)) return null
  const iso = new Date(t).toISOString()
  // Ngày / giờ không tồn tại (31/02, 25:00…) → Date tự "tràn" sang ngày khác → từ chối
  return thoiDiemSePay(new Date(t)) === `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? '00'}` ? iso : null
}

/** Giờ VN dạng SePay ("yyyy-mm-dd hh:mm:ss") của một thời điểm. */
export function thoiDiemSePay(d: Date): string {
  const vn = new Date(d.getTime() + 7 * 3600_000)
  return vn.toISOString().slice(0, 19).replace('T', ' ')
}

const chuoi = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : null

function tao(
  id: unknown,
  soTaiKhoan: unknown,
  nganHang: unknown,
  thoiDiemRaw: unknown,
  soTienRaw: unknown,
  noiDung: unknown,
  maThamChieu: unknown,
): GiaoDichSePay | null {
  const ma = chuoi(id, 40)
  const tk = chuoi(soTaiKhoan, 30)
  const thoiDiem = docThoiDiemVN(thoiDiemRaw)
  const soTien = docSoTien(soTienRaw)
  if (!ma || !tk || !thoiDiem || !soTien) return null
  return {
    id: ma,
    soTaiKhoan: tk,
    nganHang: chuoi(nganHang, 60),
    thoiDiem,
    ngay: businessDate(thoiDiem),
    soTien,
    noiDung: chuoi(noiDung, 500) ?? '',
    maThamChieu: chuoi(maThamChieu, 100),
  }
}

/** Một phần tử `transactions[]` của API → giao dịch tiền vào (tiền ra / sai dạng → null). */
export function tuApi(raw: unknown): GiaoDichSePay | null {
  const o = raw as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  return tao(
    o.id,
    o.account_number,
    o.bank_brand_name,
    o.transaction_date,
    o.amount_in,
    o.transaction_content,
    o.reference_number,
  )
}

/** Body webhook của SePay → giao dịch tiền vào (`transferType` ≠ "in" / sai dạng → null). */
export function tuWebhook(raw: unknown): GiaoDichSePay | null {
  const o = raw as Record<string, unknown> | null
  if (!o || typeof o !== 'object' || o.transferType !== 'in') return null
  return tao(
    o.id,
    o.accountNumber,
    o.gateway,
    o.transactionDate,
    o.transferAmount,
    o.content,
    o.referenceCode,
  )
}

export interface TruyVanSePay {
  soTaiKhoan: string
  /** Lấy giao dịch có id ≥ sinceId (SePay: ">="). */
  sinceId?: string
  /** Giờ VN "yyyy-mm-dd hh:mm:ss". */
  tuThoiDiem?: string
  denThoiDiem?: string
  limit?: number
}

export interface SePayApi {
  danhSach(q: TruyVanSePay): Promise<GiaoDichSePay[]>
}

export function taoSePayApi(o: {
  token: string
  baseUrl?: string
  fetch?: typeof fetch
  timeoutMs?: number
}): SePayApi {
  const base = (o.baseUrl ?? SEPAY_API_MAC_DINH).replace(/\/+$/, '')
  const f = o.fetch ?? globalThis.fetch
  return {
    async danhSach(q) {
      const url = new URL(`${base}/transactions/list`)
      url.searchParams.set('account_number', q.soTaiKhoan)
      if (q.sinceId) url.searchParams.set('since_id', q.sinceId)
      if (q.tuThoiDiem) url.searchParams.set('transaction_date_min', q.tuThoiDiem)
      if (q.denThoiDiem) url.searchParams.set('transaction_date_max', q.denThoiDiem)
      url.searchParams.set('limit', String(Math.min(5000, Math.max(1, q.limit ?? 5000))))
      let res: Response
      try {
        res = await f(url, {
          headers: { authorization: `Bearer ${o.token}`, accept: 'application/json' },
          signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
        })
      } catch {
        throw new LoiSePay('MANG', 'Không kết nối được SePay (mạng / quá thời gian chờ).')
      }
      if (res.status === 401 || res.status === 403)
        throw new LoiSePay('KHOA_SAI', 'SePay từ chối khóa API — kiểm tra / tạo lại khóa trên my.sepay.vn.')
      if (res.status === 429) {
        const sau = Number(res.headers.get('x-sepay-userapi-retry-after') ?? res.headers.get('retry-after'))
        throw new LoiSePay('QUA_TAN_SUAT', 'SePay báo gọi quá nhanh — tạm dừng.', sau > 0 ? sau : 2)
      }
      let body: unknown
      try {
        body = await res.json()
      } catch {
        body = null
      }
      const ds = (body as { transactions?: unknown } | null)?.transactions
      if (!res.ok || !Array.isArray(ds))
        throw new LoiSePay('PHAN_HOI_LA', `SePay trả lỗi (HTTP ${res.status}).`)
      return ds.map(tuApi).filter((g): g is GiaoDichSePay => g !== null)
    },
  }
}
