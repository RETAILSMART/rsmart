/**
 * B1 — đăng nhập thật: cookie phiên, thông báo sai chung, chống dò mật khẩu, tài khoản khóa, header demo bị bỏ qua,
 * luồng mật khẩu tạm (chủ cửa hàng đặt → nhân viên bắt buộc đổi), đăng xuất, kiểm nguồn yêu cầu ghi, không lộ hash.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { resetLoginThrottleForTest } from '../src/auth/phien.ts'
import { SESSION_COOKIE } from '../src/auth/session.ts'
import { TEST_PASSWORDS, type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend

beforeAll(async () => {
  be = await startBackend('rsmart_test_auth')
})
afterAll(async () => be?.close())
beforeEach(() => resetLoginThrottleForTest())

const post = (url: string, payload: unknown, extra: Record<string, string> = {}, remoteAddress?: string) =>
  be.app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    payload: payload as object,
    headers: extra,
    remoteAddress,
  })
const get = (url: string, headers: Record<string, string> = {}) =>
  be.app.inject({ method: 'GET', url: `/api/v1${url}`, headers })
const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const raw = res.headers['set-cookie']
  return ((Array.isArray(raw) ? raw[0] : raw) as string | undefined) ?? ''
}

describe('Đăng nhập', () => {
  it('đúng mật khẩu → cookie HttpOnly SameSite=Lax 12 giờ, trả tài khoản không kèm hash', async () => {
    const res = await post('/phien', { tenDangNhap: ' Chu_Cua_Hang ', matKhau: TEST_PASSWORDS.chu_cua_hang })
    expect(res.statusCode).toBe(200)
    const c = cookieOf(res)
    expect(c.startsWith(`${SESSION_COOKIE}=`)).toBe(true)
    expect(c).toContain('HttpOnly')
    expect(c).toContain('SameSite=Lax')
    expect(c).toContain('Path=/')
    expect(c).toContain('Max-Age=43200')
    expect(c).not.toContain('Secure') // cấu hình test cookieSecure=false
    const body = res.json() as { data: { nguoiDung: { maNguoiDung: string }; batBuocDoiMatKhau: boolean } }
    expect(body.data.nguoiDung.maNguoiDung).toBe('ND001')
    expect(body.data.batBuocDoiMatKhau).toBe(false)
    expect(res.body).not.toContain('argon2')
    expect(res.body).not.toContain('matKhauHash')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('sai mật khẩu và tài khoản không tồn tại → cùng một thông báo 401', async () => {
    const a = await post('/phien', { tenDangNhap: 'quan_ly', matKhau: 'sai-mat-khau-123' })
    const b = await post('/phien', { tenDangNhap: 'khong_ton_tai', matKhau: 'sai-mat-khau-123' })
    expect(a.statusCode).toBe(401)
    expect(b.statusCode).toBe(401)
    expect(a.json()).toEqual(b.json())
    expect(a.headers['set-cookie']).toBeUndefined()
  })

  it('body sai → 400', async () => {
    expect((await post('/phien', { tenDangNhap: 'quan_ly' })).statusCode).toBe(400)
    const raw = await be.app.inject({
      method: 'POST',
      url: '/api/v1/phien',
      payload: '{không phải json',
      headers: { 'content-type': 'application/json' },
    })
    expect(raw.statusCode).toBe(400)
  })

  it('sai 5 lần → tạm khóa (kể cả mật khẩu đúng), IP khác không bị ảnh hưởng, header IP giả bị bỏ qua', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await post(
        '/phien',
        { tenDangNhap: 'thu_kho', matKhau: `sai-${i}-xxxxxx` },
        {
          'x-rsmart-client-ip': `10.9.9.${i}`, // client tự khai IP → backend xóa, dùng IP thật
        },
      )
      expect(r.statusCode).toBe(401)
    }
    const locked = await post('/phien', { tenDangNhap: 'thu_kho', matKhau: TEST_PASSWORDS.thu_kho })
    expect(locked.statusCode).toBe(429)
    expect(locked.json().error.code).toBe('DANG_NHAP_TAM_KHOA')
    const other = await post(
      '/phien',
      { tenDangNhap: 'thu_kho', matKhau: TEST_PASSWORDS.thu_kho },
      {},
      '10.0.0.2',
    )
    expect(other.statusCode).toBe(200)
    const log = await be.db
      .collection('Audit_log')
      .findOne({ hanhDong: 'DANG_NHAP_TAM_KHOA', 'doiTuong.ma': 'ND004' })
    expect(log?.diaChiIP).toBe('127.0.0.1')
  })

  it('đăng nhập thành công ghi lanDangNhapCuoi và nhật ký DANG_NHAP kèm IP', async () => {
    await post('/phien', { tenDangNhap: 'quan_ly', matKhau: TEST_PASSWORDS.quan_ly }, {}, '192.168.1.20')
    const u = await be.db.collection('Nguoi_dung').findOne({ tenDangNhap: 'quan_ly' })
    expect(u?.lanDangNhapCuoi).toBeInstanceOf(Date)
    const log = await be.db
      .collection('Audit_log')
      .find({ hanhDong: 'DANG_NHAP', 'doiTuong.ma': 'ND002' })
      .sort({ _id: -1 })
      .limit(1)
      .next()
    expect(log?.diaChiIP).toBe('192.168.1.20')
  })

  it('tài khoản bị khóa / chưa kích hoạt → 403 khi đúng mật khẩu, 401 chung khi sai; phiên đang mở mất hiệu lực', async () => {
    const cookie = await login(be.app, 'thu_kho', undefined)
    expect((await get('/san-pham?pageSize=1', { cookie })).statusCode).toBe(200)
    await be.db
      .collection('Nguoi_dung')
      .updateOne({ tenDangNhap: 'thu_kho' }, { $set: { trangThai: 'KHOA' } })
    try {
      expect((await get('/san-pham?pageSize=1', { cookie })).statusCode).toBe(401)
      const ok = await post('/phien', { tenDangNhap: 'thu_kho', matKhau: TEST_PASSWORDS.thu_kho })
      expect(ok.statusCode).toBe(403)
      expect(ok.json().error.code).toBe('TAI_KHOAN_KHONG_HOAT_DONG')
      const bad = await post('/phien', { tenDangNhap: 'thu_kho', matKhau: 'sai-mat-khau-123' })
      expect(bad.statusCode).toBe(401)
      await be.db
        .collection('Nguoi_dung')
        .updateOne({ tenDangNhap: 'thu_kho' }, { $set: { trangThai: 'CHO_KICH_HOAT' } })
      const pending = await post('/phien', { tenDangNhap: 'thu_kho', matKhau: TEST_PASSWORDS.thu_kho })
      expect(pending.statusCode).toBe(403)
    } finally {
      await be.db
        .collection('Nguoi_dung')
        .updateOne({ tenDangNhap: 'thu_kho' }, { $set: { trangThai: 'HOAT_DONG' } })
    }
  })
})

describe('Phiên', () => {
  it('không có cookie, cookie bị sửa, header vai trò demo → 401', async () => {
    expect((await get('/tai-khoan/hien-tai')).statusCode).toBe(401)
    expect((await get('/san-pham', { 'x-demo-vai-tro': 'CHU_CUA_HANG' })).statusCode).toBe(401)
    const cookie = await login(be.app, 'thu_ngan_1')
    const [name, token] = cookie.split('=') as [string, string]
    const [body, sig] = decodeURIComponent(token).split('.') as [string, string]
    const forged = Buffer.from(JSON.stringify({ u: 'ND001', exp: 4_102_444_800, pv: 'x' })).toString(
      'base64url',
    )
    expect((await get('/tai-khoan/hien-tai', { cookie: `${name}=${forged}.${sig}` })).statusCode).toBe(401)
    expect((await get('/tai-khoan/hien-tai', { cookie: `${name}=${body}.${sig}x` })).statusCode).toBe(401)
    const me = await get('/tai-khoan/hien-tai', { cookie })
    expect(me.json().data.nguoiDung.maNguoiDung).toBe('ND003')
  })

  it('header giả lập lỗi của bản demo không có tác dụng ở backend', async () => {
    const cookie = await login(be.app, 'quan_ly')
    const res = await get('/thuong-hieu', { cookie, 'x-demo-gia-lap-loi': '1' })
    expect(res.statusCode).toBe(200)
  })

  it('đăng xuất → cookie bị xóa (Max-Age=0)', async () => {
    const res = await be.app.inject({ method: 'DELETE', url: '/api/v1/phien' })
    expect(res.statusCode).toBe(200)
    expect(cookieOf(res)).toContain('Max-Age=0')
  })

  it('thu ngân không xem được danh sách người dùng, giá vốn bị ẩn', async () => {
    const cookie = await login(be.app, 'thu_ngan_1')
    expect((await get('/nguoi-dung', { cookie })).statusCode).toBe(403)
    const sp = await get('/san-pham/SP000001', { cookie })
    expect(sp.body).not.toContain('giaVon')
  })
})

describe('Mật khẩu tạm và đổi mật khẩu', () => {
  it('chủ cửa hàng đặt mật khẩu tạm → phiên cũ mất hiệu lực → bắt buộc đổi → đăng nhập bằng mật khẩu mới', async () => {
    const owner = await login(be.app, 'chu_cua_hang')
    const oldStaff = await login(be.app, 'thu_ngan_1')

    // Thu ngân không có quyền đặt mật khẩu cho người khác
    expect(
      (await post('/nguoi-dung/ND002/mat-khau-tam', { matKhauTam: 'Tam-thoi-2026' }, { cookie: oldStaff }))
        .statusCode,
    ).toBe(403)
    // Mật khẩu yếu / trùng tên đăng nhập → 400 theo trường
    const weak = await post('/nguoi-dung/ND003/mat-khau-tam', { matKhauTam: 'ngan' }, { cookie: owner })
    expect(weak.statusCode).toBe(400)
    expect(weak.json().error.details.truongLoi.matKhauTam).toBeTruthy()
    // Không tự đặt cho chính mình
    expect(
      (await post('/nguoi-dung/ND001/mat-khau-tam', { matKhauTam: 'Tam-thoi-2026' }, { cookie: owner }))
        .statusCode,
    ).toBe(400)

    const set = await post(
      '/nguoi-dung/ND003/mat-khau-tam',
      { matKhauTam: 'Tam-thoi-2026' },
      { cookie: owner },
    )
    expect(set.statusCode).toBe(200)
    expect(set.body).not.toContain('matKhauHash')
    const stored = await be.db.collection('Nguoi_dung').findOne({ maNguoiDung: 'ND003' })
    expect(String(stored?.matKhauHash)).toMatch(/^\$argon2id\$/)
    expect(stored?.batBuocDoiMatKhau).toBe(true)

    // Phiên cũ của thu ngân hết hiệu lực; mật khẩu cũ không còn dùng được
    expect((await get('/tai-khoan/hien-tai', { cookie: oldStaff })).statusCode).toBe(401)
    expect(
      (await post('/phien', { tenDangNhap: 'thu_ngan_1', matKhau: TEST_PASSWORDS.thu_ngan_1 })).statusCode,
    ).toBe(401)

    // Đăng nhập bằng mật khẩu tạm → chỉ được xem tài khoản và đổi mật khẩu
    const tmpRes = await post('/phien', { tenDangNhap: 'thu_ngan_1', matKhau: 'Tam-thoi-2026' })
    expect(tmpRes.statusCode).toBe(200)
    expect(tmpRes.json().data.batBuocDoiMatKhau).toBe(true)
    const tmp = cookieOf(tmpRes).split(';')[0] as string
    expect((await get('/tai-khoan/hien-tai', { cookie: tmp })).json().data.batBuocDoiMatKhau).toBe(true)
    const blocked = await get('/san-pham?pageSize=1', { cookie: tmp })
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().error.code).toBe('CAN_DOI_MAT_KHAU')

    // Đổi sai mật khẩu cũ / mật khẩu mới yếu / trùng cũ → 400 theo trường
    const wrongOld = await post(
      '/tai-khoan/doi-mat-khau',
      { matKhauCu: 'khong-dung-123', matKhauMoi: 'Moi-that-2026' },
      { cookie: tmp },
    )
    expect(wrongOld.json().error.details.truongLoi.matKhauCu).toBeTruthy()
    const same = await post(
      '/tai-khoan/doi-mat-khau',
      { matKhauCu: 'Tam-thoi-2026', matKhauMoi: 'Tam-thoi-2026' },
      { cookie: tmp },
    )
    expect(same.json().error.details.truongLoi.matKhauMoi).toBeTruthy()
    const userName = await post(
      '/tai-khoan/doi-mat-khau',
      { matKhauCu: 'Tam-thoi-2026', matKhauMoi: 'thu_ngan_1' },
      { cookie: tmp },
    )
    expect(userName.statusCode).toBe(400)

    const changed = await post(
      '/tai-khoan/doi-mat-khau',
      { matKhauCu: 'Tam-thoi-2026', matKhauMoi: 'Moi-that-2026' },
      { cookie: tmp },
    )
    expect(changed.statusCode).toBe(200)
    expect(changed.json().data.batBuocDoiMatKhau).toBe(false)
    const fresh = cookieOf(changed).split(';')[0] as string
    expect((await get('/san-pham?pageSize=1', { cookie: fresh })).statusCode).toBe(200)
    expect((await get('/tai-khoan/hien-tai', { cookie: tmp })).statusCode).toBe(401) // cookie mật khẩu tạm hết hiệu lực
    expect((await post('/phien', { tenDangNhap: 'thu_ngan_1', matKhau: 'Moi-that-2026' })).statusCode).toBe(
      200,
    )

    const actions = await be.db
      .collection('Audit_log')
      .find({ 'doiTuong.ma': 'ND003', hanhDong: { $in: ['DAT_MAT_KHAU_TAM', 'DOI_MAT_KHAU'] } })
      .toArray()
    expect(actions.map((a) => [a.hanhDong, a.maNguoiDung]).sort()).toEqual([
      ['DAT_MAT_KHAU_TAM', 'ND001'],
      ['DOI_MAT_KHAU', 'ND003'],
    ])
    expect(JSON.stringify(actions)).not.toContain('argon2')
  })

  it('đặt mật khẩu tạm cho tài khoản đang khóa → 400', async () => {
    const owner = await login(be.app, 'chu_cua_hang')
    await be.db.collection('Nguoi_dung').updateOne({ maNguoiDung: 'ND004' }, { $set: { trangThai: 'KHOA' } })
    try {
      const r = await post(
        '/nguoi-dung/ND004/mat-khau-tam',
        { matKhauTam: 'Tam-thoi-2026' },
        { cookie: owner },
      )
      expect(r.statusCode).toBe(400)
    } finally {
      await be.db
        .collection('Nguoi_dung')
        .updateOne({ maNguoiDung: 'ND004' }, { $set: { trangThai: 'HOAT_DONG' } })
    }
  })
})

describe('Lớp HTTP', () => {
  it('yêu cầu ghi từ nguồn khác (hoặc Origin: null) → 403; cùng nguồn → được xử lý', async () => {
    const body = { tenDangNhap: 'quan_ly', matKhau: TEST_PASSWORDS.quan_ly }
    const evil = await post('/phien', body, { origin: 'https://lua-dao.example' })
    expect(evil.statusCode).toBe(403)
    expect(evil.json().error.code).toBe('NGUON_YEU_CAU_KHONG_HOP_LE')
    expect((await post('/phien', body, { origin: 'null' })).statusCode).toBe(403)
    expect((await post('/phien', body, { origin: 'http://localhost:80' })).statusCode).toBe(200)
  })

  it('API không tồn tại → 404; body quá 1 MB → 413; /healthz', async () => {
    const nf = await get('/khong-co-api-nay')
    expect(nf.statusCode).toBe(404)
    expect(nf.json().error.code).toBe('KHONG_TIM_THAY_API')
    const big = await post('/phien', { tenDangNhap: 'x', matKhau: 'y'.repeat(1_100_000) })
    expect(big.statusCode).toBe(413)
    expect(big.json().error.code).toBe('DU_LIEU_QUA_LON')
    expect((await be.app.inject({ method: 'GET', url: '/healthz' })).json()).toEqual({ ok: true })
  })
})
