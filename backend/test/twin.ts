/**
 * "Song sinh": cùng một request chạy qua BẢN DEMO (bộ nhớ, vai trò demo) và qua BACKEND (MongoDB thật, cookie đăng nhập)
 * — để đối chiếu từng phản hồi, kể cả chuỗi thao tác GHI xuất phát từ cùng database/seed.
 *
 * Giá trị sinh lúc chạy khác nhau giữa hai bên (thời điểm, _id mới) được thay bằng nhãn trước khi so sánh; mã chứng từ
 * (XH000001, LH202611_0001…) cấp từ Bo_dem nên phải trùng khớp.
 */
import { expect } from 'vitest'
import { businessNow } from '../../frontend/src/domain/date.ts'
import { setDataDriver } from '../../frontend/src/nghiep-vu/db.ts'
import { handlers } from '../../frontend/src/nghiep-vu/handlers/index.ts'
import { DEMO_AUTH, setAuthConfig } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import { getResponse } from '../../frontend/src/nghiep-vu/handlers/runtime.ts'
import { memoryDriver } from '../../frontend/src/nghiep-vu/memoryDriver.ts'
import { installBackend } from '../src/install.ts'
import { type TestBackend, login } from './harness.ts'

export const USER_OF_ROLE: Record<string, string> = {
  CHU_CUA_HANG: 'chu_cua_hang',
  QUAN_LY: 'quan_ly',
  THU_NGAN: 'thu_ngan_1',
  THU_KHO: 'thu_kho',
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export interface Reply {
  status: number
  body: unknown
}

export class Twin {
  private readonly cookies: Record<string, string> = {}
  /** Thời điểm nghiệp vụ lúc bắt đầu (đã dời theo VITE_DEMO_TODAY như serverNow) — mọi giá trị ≥ mốc này là "mới". */
  private readonly start = businessNow(new Date(), process.env.VITE_DEMO_TODAY)
  private readonly startHex = Math.floor(Date.parse(this.start) / 1000)
    .toString(16)
    .padStart(8, '0')

  private readonly be: TestBackend
  /** Nhật ký "STATUS METHOD path" của mọi lời gọi `same` — để test khẳng định kịch bản đi đúng nhánh. */
  readonly history: string[] = []

  constructor(be: TestBackend) {
    this.be = be
  }

  async init(): Promise<this> {
    for (const [role, user] of Object.entries(USER_OF_ROLE))
      this.cookies[role] = await login(this.be.app, user)
    return this
  }

  /** Bản demo quay về dữ liệu gốc (database/seed) — backend thì mỗi file test đã có database mới từ seed. */
  resetDemo(): void {
    memoryDriver.reset?.()
  }

  async demo(method: Method, path: string, role: string, body?: unknown): Promise<Reply> {
    setDataDriver(memoryDriver)
    setAuthConfig(DEMO_AUTH)
    try {
      const res = await getResponse(
        handlers,
        new Request(`http://localhost/api/v1${path}`, {
          method,
          headers: { 'X-Demo-Vai-Tro': role, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      )
      if (!res) throw new Error(`Bản demo không có API ${method} ${path}`)
      return { status: res.status, body: (await res.json()) as unknown }
    } finally {
      installBackend(this.be.client, this.be.db, this.be.cfg)
    }
  }

  async backend(method: Method, path: string, role: string, body?: unknown): Promise<Reply> {
    const res = await this.be.app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { cookie: this.cookies[role] as string },
      ...(body === undefined ? {} : { payload: body as object }),
    })
    return { status: res.statusCode, body: res.json() as unknown }
  }

  /** Chạy ở cả hai bên, so sánh (đã chuẩn hóa), trả phản hồi của backend. */
  async same(method: Method, path: string, role: string, body?: unknown): Promise<Reply> {
    const d = await this.demo(method, path, role, body)
    const b = await this.backend(method, path, role, body)
    const label = `${role} ${method} ${path}`
    this.history.push(`${b.status} ${method} ${path}`)
    expect(b.status, `${label} — HTTP status`).toBe(d.status)
    // Danh sách người dùng: harness kích hoạt 4 tài khoản seed (CHO_KICH_HOAT → HOAT_DONG) để đăng nhập được
    const drop = path.startsWith('/nguoi-dung') ? ['trangThai'] : []
    expect(this.normalize(b.body, drop), label).toEqual(this.normalize(d.body, drop))
    return b
  }

  /** Thay thời điểm / _id sinh lúc chạy bằng nhãn; bỏ lanDangNhapCuoi (backend ghi khi đăng nhập) và field `drop`. */
  normalize(v: unknown, drop: readonly string[] = []): unknown {
    if (Array.isArray(v)) return v.map((x) => this.normalize(x, drop))
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => k !== 'lanDangNhapCuoi' && !drop.includes(k))
          .map(([k, x]) => [k, this.normalize(x, drop)]),
      )
    if (typeof v === 'string') {
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && v >= this.start) return '<thời điểm mới>'
      if (/^[0-9a-f]{24}$/.test(v) && v.slice(0, 8) >= this.startHex) return '<_id mới>'
    }
    return v
  }

  /** Chạy hàm kiểm trên dữ liệu của bản demo (bộ nhớ) rồi trả lại MongoDB. */
  async onDemoData<T>(fn: () => Promise<T>): Promise<T> {
    setDataDriver(memoryDriver)
    try {
      return await fn()
    } finally {
      installBackend(this.be.client, this.be.db, this.be.cfg)
    }
  }
}
