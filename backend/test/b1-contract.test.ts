/**
 * B1 — đối chiếu hợp đồng: cùng một request qua BẢN DEMO (bộ nhớ, dữ liệu demo từ database/seed, vai trò demo) và qua
 * BACKEND THẬT (MongoDB nạp cùng seed qua validator + index thật, đăng nhập thật) phải cho phản hồi GIỐNG HỆT.
 * Bản demo đã có 300+ test nghiệp vụ → khớp từng byte nghĩa là backend kế thừa đúng hợp đồng (docs/api-contract.md),
 * và lớp chuyển BSON ↔ JSON (Decimal128, Date, ObjectId, int/long) không làm sai dữ liệu.
 *
 * Yêu cầu: đã chạy `cd frontend && npm run fixtures` (dữ liệu demo của bản demo).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setDataDriver } from '../../frontend/src/nghiep-vu/db.ts'
import { handlers } from '../../frontend/src/nghiep-vu/handlers/index.ts'
import { DEMO_AUTH, setAuthConfig } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import { getResponse } from '../../frontend/src/nghiep-vu/handlers/runtime.ts'
import { memoryDriver } from '../../frontend/src/nghiep-vu/memoryDriver.ts'
import { installBackend } from '../src/install.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
const cookies: Record<string, string> = {}
const USER_OF_ROLE: Record<string, string> = {
  CHU_CUA_HANG: 'chu_cua_hang',
  QUAN_LY: 'quan_ly',
  THU_NGAN: 'thu_ngan_1',
  THU_KHO: 'thu_kho',
}

beforeAll(async () => {
  be = await startBackend('rsmart_test_b1')
  for (const [role, user] of Object.entries(USER_OF_ROLE)) cookies[role] = await login(be.app, user)
})
afterAll(async () => be?.close())

async function viaDemo(path: string, role: string) {
  setDataDriver(memoryDriver)
  setAuthConfig(DEMO_AUTH)
  try {
    const res = await getResponse(
      handlers,
      new Request(`http://localhost/api/v1${path}`, { headers: { 'X-Demo-Vai-Tro': role } }),
    )
    if (!res) throw new Error(`Bản demo không có API ${path}`)
    return { status: res.status, body: (await res.json()) as unknown }
  } finally {
    installBackend(be.client, be.db, be.cfg)
  }
}

async function viaBackend(path: string, role: string) {
  const res = await be.app.inject({
    method: 'GET',
    url: `/api/v1${path}`,
    headers: { cookie: cookies[role] },
  })
  return { status: res.statusCode, body: res.json() as unknown }
}

/**
 * Bỏ field do chính bộ test thay đổi: backend ghi lanDangNhapCuoi khi đăng nhập; harness kích hoạt 4 tài khoản seed
 * (CHO_KICH_HOAT → HOAT_DONG) để đăng nhập được, nên danh sách người dùng khác bản demo ở trangThai.
 */
function stripTestSetup(v: unknown, path: string): unknown {
  const drop = new Set(['lanDangNhapCuoi', ...(path.startsWith('/nguoi-dung') ? ['trangThai'] : [])])
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk)
    if (x && typeof x === 'object')
      return Object.fromEntries(
        Object.entries(x as Record<string, unknown>)
          .filter(([k]) => !drop.has(k))
          .map(([k, y]) => [k, walk(y)]),
      )
    return x
  }
  return walk(v)
}

const CASES: Array<[string, string]> = [
  ['CHU_CUA_HANG', '/tai-khoan/hien-tai'],
  ['THU_NGAN', '/tai-khoan/hien-tai'],
  ['CHU_CUA_HANG', '/vai-tro'],
  ['CHU_CUA_HANG', '/cau-hinh'],
  ['CHU_CUA_HANG', '/cua-hang/hien-tai'],
  ['CHU_CUA_HANG', '/danh-muc'],
  ['CHU_CUA_HANG', '/don-vi-tinh'],
  ['CHU_CUA_HANG', '/thuong-hieu'],
  ['CHU_CUA_HANG', '/thuong-hieu?tatCa=true'],
  ['CHU_CUA_HANG', '/san-pham'],
  ['THU_NGAN', '/san-pham'], // không có giá vốn
  ['CHU_CUA_HANG', '/san-pham?q=bia&pageSize=50'],
  ['CHU_CUA_HANG', '/san-pham?maDanhMuc=DM_BANH_KEO&pageSize=100'],
  ['CHU_CUA_HANG', '/san-pham?dangKinhDoanh=true&currentItem=680'],
  ['CHU_CUA_HANG', '/san-pham?maNhaCungCap=NCC021'],
  ['CHU_CUA_HANG', '/san-pham/SP000001'],
  ['THU_NGAN', '/san-pham/SP000001'],
  ['CHU_CUA_HANG', '/san-pham/SP000644'],
  ['CHU_CUA_HANG', '/san-pham/SP000232'], // hàng cân, lô hết hạn
  ['CHU_CUA_HANG', '/san-pham/SP000580'], // nhiều đơn vị quy đổi
  ['CHU_CUA_HANG', '/san-pham/SP000001/lich-su-gia'],
  ['CHU_CUA_HANG', '/san-pham/SP000580/lich-su-gia'],
  ['CHU_CUA_HANG', '/san-pham/SP000001/the-kho'],
  ['THU_NGAN', '/san-pham/SP000001/the-kho'],
  ['CHU_CUA_HANG', '/lo-hang'],
  ['CHU_CUA_HANG', '/lo-hang?maSKU=SP000001&conTon=true'],
  ['CHU_CUA_HANG', '/lo-hang?maDanhMuc=DM_SUA&pageSize=100'],
  ['THU_KHO', '/lo-hang?q=LH2026&pageSize=100&currentItem=100'],
  ['CHU_CUA_HANG', '/nguoi-dung'],
  // Lỗi cũng phải giống
  ['CHU_CUA_HANG', '/san-pham?pageSize=0'],
  ['CHU_CUA_HANG', '/san-pham/SP999999'],
  ['THU_NGAN', '/nguoi-dung'],
  ['THU_NGAN', '/lo-hang?conTon=co'],
]

describe('B1 — backend trả đúng như bản demo (đọc hàng hóa, cấu hình, tài khoản)', () => {
  it.each(CASES)('%s GET %s', async (role, path) => {
    const demo = await viaDemo(path, role)
    const backend = await viaBackend(path, role)
    expect(backend.status).toBe(demo.status)
    expect(stripTestSetup(backend.body, path)).toEqual(stripTestSetup(demo.body, path))
  })
})
