/**
 * B1 — công cụ đặt mật khẩu trên máy chủ (npm run tai-khoan:dat-mat-khau): chạy đúng script như chủ cửa hàng sẽ chạy,
 * trỏ vào database test. Kiểm tra: kích hoạt tài khoản chờ, đăng nhập được, không in mật khẩu/hash/chuỗi kết nối,
 * từ chối mật khẩu yếu và tài khoản khóa, nhật ký ghi "hệ thống".
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { inject } from 'vitest'
import { BACKEND_DIR } from '../src/config.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
const DB = 'rsmart_test_cli'

beforeAll(async () => {
  be = await startBackend(DB)
  // Trả 2 tài khoản về trạng thái seed (chờ kích hoạt, chưa có mật khẩu) như database mới khởi tạo
  await be.db
    .collection('Nguoi_dung')
    .updateMany(
      { tenDangNhap: { $in: ['chu_cua_hang', 'thu_kho'] } },
      { $set: { matKhauHash: null, trangThai: 'CHO_KICH_HOAT' } },
    )
})
afterAll(async () => be?.close())

function runCli(args: string[], stdin: string) {
  const r = spawnSync(
    process.execPath,
    [path.join(BACKEND_DIR, 'scripts', 'dat-mat-khau.ts'), ...args, '--stdin'],
    {
      input: stdin,
      encoding: 'utf8',
      env: { ...process.env, RSMART_BACKEND_MONGODB_URI: inject('mongoUri'), RSMART_DB_NAME: DB },
      timeout: 60_000,
    },
  )
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('Công cụ đặt mật khẩu trên máy chủ', () => {
  it('chủ cửa hàng đặt mật khẩu ban đầu → tài khoản kích hoạt, đăng nhập được, không lộ bí mật', async () => {
    const matKhau = 'Mat-khau-chu-2026'
    const r = runCli([], `${matKhau}\n`)
    expect(r.code, r.out).toBe(0)
    expect(r.out).toContain('CHO_KICH_HOAT → HOAT_DONG')
    expect(r.out).not.toContain(matKhau)
    expect(r.out).not.toContain('argon2')
    expect(r.out).not.toContain('mongodb://')
    const u = await be.db.collection('Nguoi_dung').findOne({ tenDangNhap: 'chu_cua_hang' })
    expect(u).toMatchObject({ trangThai: 'HOAT_DONG', batBuocDoiMatKhau: false })
    expect(String(u?.matKhauHash)).toMatch(/^\$argon2id\$/)
    expect(await login(be.app, 'chu_cua_hang', matKhau)).toContain('rsmart_phien=')
    const log = await be.db.collection('Audit_log').findOne({ hanhDong: 'DAT_MAT_KHAU_MAY_CHU' })
    expect(log).toMatchObject({ maNguoiDung: null, doiTuong: { collection: 'Nguoi_dung', ma: 'ND001' } })
    expect(JSON.stringify(log)).not.toContain(matKhau)
  })

  it('--bat-buoc-doi → người dùng phải đổi mật khẩu khi đăng nhập', async () => {
    const r = runCli(['thu_kho', '--bat-buoc-doi'], 'Tam-thoi-kho-2026\n')
    expect(r.code, r.out).toBe(0)
    const res = await be.app.inject({
      method: 'POST',
      url: '/api/v1/phien',
      payload: { tenDangNhap: 'thu_kho', matKhau: 'Tam-thoi-kho-2026' },
    })
    expect(res.json().data.batBuocDoiMatKhau).toBe(true)
  })

  it('mật khẩu yếu, tài khoản không tồn tại, tài khoản khóa → từ chối, không đổi gì', async () => {
    const before = await be.db.collection('Nguoi_dung').findOne({ tenDangNhap: 'quan_ly' })
    expect(runCli(['quan_ly'], 'ngan\n').code).toBe(1)
    expect(runCli(['quan_ly'], 'quan_ly\n').code).toBe(1)
    const missing = runCli(['khong_co_ai'], 'Mat-khau-dai-2026\n')
    expect(missing.code).toBe(1)
    expect(missing.out).toContain('Không có tài khoản')
    await be.db
      .collection('Nguoi_dung')
      .updateOne({ tenDangNhap: 'quan_ly' }, { $set: { trangThai: 'KHOA' } })
    const locked = runCli(['quan_ly'], 'Mat-khau-dai-2026\n')
    expect(locked.code).toBe(1)
    expect(locked.out).toContain('--mo-khoa')
    const after = await be.db.collection('Nguoi_dung').findOne({ tenDangNhap: 'quan_ly' })
    expect(after?.matKhauHash).toBe(before?.matKhauHash)
    expect(runCli(['quan_ly', '--mo-khoa'], 'Mat-khau-dai-2026\n').code).toBe(0)
    expect((await be.db.collection('Nguoi_dung').findOne({ tenDangNhap: 'quan_ly' }))?.trangThai).toBe(
      'HOAT_DONG',
    )
  })

  it('không kết nối được → thông báo không chứa chuỗi kết nối', () => {
    const secretUri = 'mongodb://nguoi_dung_bi_mat:mat_khau_bi_mat@127.0.0.1:1/rsmart?replicaSet=x'
    const r = spawnSync(process.execPath, [path.join(BACKEND_DIR, 'scripts', 'dat-mat-khau.ts'), '--stdin'], {
      input: 'Mat-khau-dai-2026\n',
      encoding: 'utf8',
      env: { ...process.env, RSMART_BACKEND_MONGODB_URI: secretUri },
      timeout: 60_000,
    })
    const out = `${r.stdout}${r.stderr}`
    expect(r.status).toBe(1)
    expect(out).toContain('Không kết nối được MongoDB')
    expect(out).not.toContain('mat_khau_bi_mat')
    expect(out).not.toContain('nguoi_dung_bi_mat')
  })
})
