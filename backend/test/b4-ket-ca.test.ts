/**
 * B4 — kết ca lệch tiền trên backend: người duyệt (khác người kết ca) phải nhập mật khẩu của chính họ tại quầy;
 * sai 5 lần → tạm khóa xác thực người duyệt đó; người có quyền duyệt tự kết ca của mình không cần nhập lại.
 * (Bản demo không có mật khẩu → bước này chỉ có ở backend.)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resetApproverThrottleForTest } from '../../frontend/src/nghiep-vu/handlers/banHang.ts'
import { TEST_PASSWORDS, type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let tn: string
let ql: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_b4_ket_ca')
  tn = await login(be.app, 'thu_ngan_1')
  ql = await login(be.app, 'quan_ly')
  resetApproverThrottleForTest()
})
afterAll(async () => be?.close())

const post = (url: string, cookie: string, payload: unknown) =>
  be.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie }, payload: payload as object })
const ketCa = (
  maCa: string,
  cookie: string,
  o: { maNguoiDuyet?: string | null; matKhauNguoiDuyet?: string | null },
) =>
  post(`/ca-lam-viec/${maCa}/ket-ca`, cookie, {
    tienCuoiCaThucTe: 499_000, // đầu ca 500.000, không bán → thiếu 1.000
    ghiChu: 'Thiếu tiền lẻ',
    maNguoiDuyet: o.maNguoiDuyet ?? null,
    matKhauNguoiDuyet: o.matKhauNguoiDuyet ?? null,
  })

describe('Kết ca lệch tiền — xác thực người duyệt', () => {
  it('thu ngân: thiếu mật khẩu → 403; sai mật khẩu 5 lần → tạm khóa; người duyệt khác nhập đúng → kết được', async () => {
    const ca = await post('/ca-lam-viec', tn, { tienDauCa: 500_000, ghiChu: null })
    const maCa = ca.json().data.maCa as string

    const missing = await ketCa(maCa, tn, { maNguoiDuyet: 'ND002' })
    expect(missing.statusCode).toBe(403)
    expect(missing.json().error.code).toBe('CAN_MAT_KHAU_NGUOI_DUYET')

    for (let i = 0; i < 5; i++) {
      const wrong = await ketCa(maCa, tn, { maNguoiDuyet: 'ND002', matKhauNguoiDuyet: `sai-${i}-xxxxx` })
      expect(wrong.statusCode).toBe(403)
      expect(wrong.json().error.code).toBe('SAI_MAT_KHAU_NGUOI_DUYET')
    }
    const locked = await ketCa(maCa, tn, { maNguoiDuyet: 'ND002', matKhauNguoiDuyet: TEST_PASSWORDS.quan_ly })
    expect(locked.statusCode).toBe(429)
    expect(locked.json().error.code).toBe('XAC_THUC_TAM_KHOA')

    // Chủ cửa hàng duyệt bằng mật khẩu của mình (khóa chỉ áp cho người duyệt bị dò)
    const ok = await ketCa(maCa, tn, {
      maNguoiDuyet: 'ND001',
      matKhauNguoiDuyet: TEST_PASSWORDS.chu_cua_hang,
    })
    expect(ok.statusCode, ok.body).toBe(200)
    expect(ok.json().data).toMatchObject({ trangThai: 'DA_DONG', chenhLech: -1_000, nguoiDuyet: 'ND001' })
    expect(ok.body).not.toContain(TEST_PASSWORDS.chu_cua_hang)
    const log = await be.db.collection('Audit_log').findOne({ hanhDong: 'KET_CA', 'doiTuong.ma': maCa })
    expect(log?.sau).toMatchObject({ chenhLech: -1_000, nguoiDuyet: 'ND001' })
    expect(JSON.stringify(log)).not.toContain(TEST_PASSWORDS.chu_cua_hang)
  })

  it('người duyệt không có quyền / chưa hoạt động → không kiểm mật khẩu, báo không hợp lệ như cũ', async () => {
    const ca = await post('/ca-lam-viec', tn, { tienDauCa: 500_000, ghiChu: null })
    const maCa = ca.json().data.maCa as string
    const kho = await ketCa(maCa, tn, { maNguoiDuyet: 'ND004', matKhauNguoiDuyet: TEST_PASSWORDS.thu_kho })
    expect(kho.json().error.code).toBe('NGUOI_DUYET_KHONG_HOP_LE')
    expect(
      (await ketCa(maCa, tn, { maNguoiDuyet: 'ND001', matKhauNguoiDuyet: TEST_PASSWORDS.chu_cua_hang }))
        .statusCode,
    ).toBe(200)
  })

  it('quản lý (có quyền duyệt) tự kết ca của mình khi lệch tiền → không cần nhập lại mật khẩu', async () => {
    const ca = await post('/ca-lam-viec', ql, { tienDauCa: 500_000, ghiChu: null })
    const maCa = ca.json().data.maCa as string
    const r = await ketCa(maCa, ql, {})
    expect(r.statusCode, r.body).toBe(200)
    expect(r.json().data).toMatchObject({ nguoiDuyet: 'ND002', chenhLech: -1_000 })
  })
})
