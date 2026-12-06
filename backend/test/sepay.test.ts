/**
 * SePay — tự xác nhận tiền chuyển khoản (06/12/2026) trên MongoDB thật, với SePay GIẢ (không gọi my.sepay.vn):
 * đọc số tiền / giờ VN, gọi API đúng header + tham số, lỗi không lộ khóa; POS hỏi tiền về (đủ / thiếu / thừa / chưa thấy,
 * dùng chung 1 lần gọi / 3 giây); tự đối soát sau khi lưu hóa đơn (nguoiTao null, nguon SEPAY — DMC-30) không ghi trùng;
 * webhook đúng / sai khóa; quyền; trạng thái không bao giờ có khóa; sao kê tải sau SePay → "đã đối soát".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serverNow, serverToday } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import {
  LoiSePay,
  type SePayApi,
  type TruyVanSePay,
  docSoTien,
  docThoiDiemVN,
  taoSePayApi,
  thoiDiemSePay,
  tuApi,
  tuWebhook,
} from '../src/sepay/client.ts'
import { KHOANG_GOI_TOI_THIEU_MS, khoaWebhookDung, taoSePay } from '../src/sepay/sePay.ts'
import { login, startBackend, type TestBackend } from './harness.ts'

const STK = '0071000888888'
const TOKEN = 'khoa-sepay-gia-0123456789ABCDEF'
const KHOA_WH = 'khoa-webhook-gia-0123456789'
const KEY = 'ab12cd34-0000-4000-8000-00000000c0de'
const MA = 'AB12CD34'

describe('SePay — đọc dữ liệu', () => {
  it('số tiền chuỗi thập phân / số → VND nguyên; giờ VN → UTC', () => {
    expect(docSoTien('18067000.00')).toBe(18_067_000)
    expect(docSoTien(5_000_000)).toBe(5_000_000)
    expect(docSoTien('120000.50')).toBe(120_001)
    expect(docSoTien('0.00')).toBeNull()
    expect(docSoTien('1e5')).toBeNull()
    expect(docSoTien(null)).toBeNull()
    expect(docThoiDiemVN('2026-12-06 07:30:00')).toBe('2026-12-06T00:30:00.000Z')
    expect(docThoiDiemVN('2026-12-06 03:00:00')).toBe('2026-12-05T20:00:00.000Z')
    expect(docThoiDiemVN('2026-02-31 10:00:00')).toBeNull()
    expect(docThoiDiemVN('06/12/2026')).toBeNull()
    expect(thoiDiemSePay(new Date('2026-12-05T20:00:00.000Z'))).toBe('2026-12-06 03:00:00')
  })

  it('API: chỉ tiền vào; webhook: chỉ transferType "in"; ngày nghiệp vụ theo giờ VN', () => {
    const g = tuApi({
      id: '49682',
      bank_brand_name: 'Vietcombank',
      account_number: STK,
      transaction_date: '2026-12-06 00:15:00',
      amount_out: '0.00',
      amount_in: '22000.00',
      transaction_content: 'NGUYEN VAN A CK RSM AB12CD34',
      reference_number: 'FT2634000001',
    })
    expect(g).toMatchObject({ id: '49682', soTien: 22_000, ngay: '2026-12-06', maThamChieu: 'FT2634000001' })
    expect(
      tuApi({ id: '1', account_number: STK, transaction_date: '2026-12-06 10:00:00', amount_in: '0.00' }),
    ).toBeNull()
    const wh = {
      id: 92704,
      gateway: 'Vietcombank',
      transactionDate: '2026-12-06 11:08:33',
      accountNumber: STK,
      content: 'RSM AB12CD34',
      transferType: 'in',
      transferAmount: 22000,
      referenceCode: 'FT24012345678',
    }
    expect(tuWebhook(wh)).toMatchObject({ id: '92704', soTien: 22_000, nganHang: 'Vietcombank' })
    expect(tuWebhook({ ...wh, transferType: 'out' })).toBeNull()
  })

  it('gọi API: Bearer + tham số; lỗi khóa / quá tần suất không lộ khóa', async () => {
    const goi: Array<{ url: string; auth: string | null }> = []
    let status = 200
    const fetchGia: typeof fetch = async (url, init) => {
      goi.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') })
      if (status === 429)
        return new Response('{}', { status, headers: { 'x-sepay-userapi-retry-after': '4' } })
      if (status !== 200) return new Response('{}', { status })
      return Response.json({ status: 200, error: null, messages: { success: true }, transactions: [] })
    }
    const api = taoSePayApi({ token: TOKEN, baseUrl: 'https://sepay.gia/userapi/', fetch: fetchGia })
    await api.danhSach({ soTaiKhoan: STK, sinceId: '49682' })
    const u = new URL(goi[0]?.url as string)
    expect(u.pathname).toBe('/userapi/transactions/list')
    expect(u.searchParams.get('account_number')).toBe(STK)
    expect(u.searchParams.get('since_id')).toBe('49682')
    expect(goi[0]?.auth).toBe(`Bearer ${TOKEN}`)
    status = 401
    const e1 = await api.danhSach({ soTaiKhoan: STK }).catch((e: unknown) => e)
    expect(e1).toBeInstanceOf(LoiSePay)
    expect((e1 as LoiSePay).code).toBe('KHOA_SAI')
    expect((e1 as Error).message).not.toContain(TOKEN)
    status = 429
    const e2 = (await api.danhSach({ soTaiKhoan: STK }).catch((e: unknown) => e)) as LoiSePay
    expect([e2.code, e2.retryAfterSec]).toEqual(['QUA_TAN_SUAT', 4])
  })

  it('khóa webhook: "Apikey <khóa>" đúng mới nhận', () => {
    expect(khoaWebhookDung(`Apikey ${KHOA_WH}`, KHOA_WH)).toBe(true)
    expect(khoaWebhookDung(`apikey ${KHOA_WH}`, KHOA_WH)).toBe(true)
    expect(khoaWebhookDung(`Bearer ${KHOA_WH}`, KHOA_WH)).toBe(false)
    expect(khoaWebhookDung('Apikey sai', KHOA_WH)).toBe(false)
    expect(khoaWebhookDung(null, KHOA_WH)).toBe(false)
  })
})

describe('SePay — máy chủ (MongoDB thật, SePay giả)', () => {
  let be: TestBackend
  let chu = ''
  let thuNgan = ''
  let gio = 0
  const giaoDich: Array<Record<string, unknown>> = []
  const goi: TruyVanSePay[] = []
  const api: SePayApi = {
    danhSach: async (q) => {
      goi.push(q)
      return giaoDich
        .map(tuApi)
        .filter((g) => g !== null)
        .filter((g) => !q.sinceId || Number(g.id) >= Number(q.sinceId))
    },
  }
  const sePay = taoSePay(
    { apiToken: TOKEN, webhookKey: KHOA_WH, tat: false, baseUrl: 'https://sepay.gia', chuKyGiay: 0 },
    { api, now: () => new Date(Date.parse(serverNow()) + gio) },
  )
  const tienVao = (id: number, soTien: number, noiDung: string, ref: string | null = null) =>
    giaoDich.push({
      id: String(id),
      bank_brand_name: 'Vietcombank',
      account_number: STK,
      transaction_date: thoiDiemSePay(new Date(serverNow())),
      amount_out: '0.00',
      amount_in: `${soTien}.00`,
      transaction_content: noiDung,
      reference_number: ref,
    })
  const get = (cookie: string, url: string) =>
    be.app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { cookie } })
  const tienVe = async (soTien: number) => {
    gio += KHOANG_GOI_TOI_THIEU_MS + 1 // qua khoảng chống gọi dồn
    return (await get(thuNgan, `/sepay/tien-ve?ma=${MA.toLowerCase()}&soTien=${soTien}`)).json().data
  }

  beforeAll(async () => {
    be = await startBackend('rsmart_test_sepay', { sePay })
    await be.db
      .collection('Cua_hang')
      .updateOne(
        {},
        { $set: { taiKhoanNhanTien: { maNganHang: '970436', soTaiKhoan: STK, tenChuTaiKhoan: 'RSMART' } } },
      )
    chu = await login(be.app, 'chu_cua_hang')
    thuNgan = await login(be.app, 'thu_ngan_1')
  })
  afterAll(async () => be?.close())

  it('trạng thái: bật cả hai chế độ, đúng tài khoản, KHÔNG có khóa', async () => {
    const r = await get(thuNgan, '/sepay/trang-thai')
    expect(r.statusCode).toBe(200)
    expect(r.json().data).toMatchObject({ bat: true, hoiDinhKy: true, webhook: true, soTaiKhoan: STK })
    expect(r.body).not.toContain(TOKEN)
    expect(r.body).not.toContain(KHOA_WH)
  })

  it('POS hỏi tiền về: chưa thấy → thiếu → đủ; thừa; gọi SePay dùng chung (≤ 1 lần / 3 giây)', async () => {
    expect((await tienVe(22_000)).trangThai).toBe('CHUA_THAY')
    expect(goi[0]?.tuThoiDiem).toBeDefined() // lần đầu: lấy 3 ngày gần nhất
    tienVao(1001, 10_000, 'CK RSM AB12CD34 lan 1')
    expect(await tienVe(22_000)).toMatchObject({ trangThai: 'THIEU', soTienDaNhan: 10_000 })
    tienVao(1002, 12_000, 'MBVCB.123.RSMAB12CD34.CT tu 0123')
    expect(await tienVe(22_000)).toMatchObject({
      trangThai: 'DU',
      soTienDaNhan: 22_000,
      nganHang: 'Vietcombank',
    })
    expect(await tienVe(20_000)).toMatchObject({ trangThai: 'THUA', soTienDaNhan: 22_000 })
    expect(goi.at(-1)?.sinceId).toBe('1002') // đã có giao dịch: chỉ hỏi từ mã lớn nhất
    const n = goi.length
    await get(thuNgan, `/sepay/tien-ve?ma=${MA}&soTien=22000`)
    await get(thuNgan, `/sepay/tien-ve?ma=${MA}&soTien=22000`)
    expect(goi.length).toBe(n) // trong 3 giây: không gọi SePay lại
    expect((await get(thuNgan, '/sepay/tien-ve?ma=XYZ&soTien=1')).statusCode).toBe(400)
  })

  it('lưu hóa đơn chuyển khoản → tự đối soát (hệ thống, SePay); chạy lại không ghi trùng', async () => {
    const ca = await be.app.inject({
      method: 'POST',
      url: '/api/v1/ca-lam-viec',
      headers: { cookie: thuNgan },
      payload: { tienDauCa: 0, ghiChu: null },
    })
    expect(ca.statusCode).toBe(201)
    const hd = await be.app.inject({
      method: 'POST',
      url: '/api/v1/hoa-don',
      headers: { cookie: thuNgan },
      payload: {
        idempotencyKey: KEY,
        chiTiet: [
          { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null },
        ],
        giamGiaHoaDon: 0,
        thanhToan: [{ phuongThuc: 'CHUYEN_KHOAN', soTien: 22_000, maGiaoDich: `RSM ${MA}` }],
        tienKhachDua: null,
        xacNhanDoTuoi: false,
        ghiChu: null,
        maKhachHang: null,
      },
    })
    expect(hd.statusCode).toBe(201)
    // 2 khoản 10.000 + 12.000 mang cùng mã: không khoản nào đúng số tiền phiếu → không tự khớp (người dùng xử lý)
    expect(await sePay.doiSoat()).toBe(0)
    // Khoản đúng số tiền (khách chuyển lại một lần) → tự khớp
    giaoDich.splice(0)
    tienVao(1003, 22_000, `NGUYEN VAN A chuyen tien RSM ${MA}`, 'FT26340REF03')
    await sePay.dongBo({ batBuoc: true })
    expect(await sePay.doiSoat()).toBe(1)
    expect(await sePay.doiSoat()).toBe(0)
    const docs = await be.db.collection('Doi_soat_chuyen_khoan').find({ ketQua: 'KHOP' }).toArray()
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      nguon: 'SEPAY',
      nguoiTao: null,
      soTien: 22_000,
      maThamChieuNganHang: 'FT26340REF03',
      tenFile: 'SePay (tự động)',
    })
    expect(docs[0]?.thoiDiemTao).toBeInstanceOf(Date)
    const log = await be.db.collection('Audit_log').findOne({ hanhDong: 'DOI_SOAT_CHUYEN_KHOAN' })
    expect(log?.maNguoiDung).toBeNull()
    const tt = await get(chu, `/doi-soat-chuyen-khoan?tuNgay=${serverToday()}&denNgay=${serverToday()}`)
    expect(tt.json().data.phieu[0]).toMatchObject({ ketQua: 'KHOP', nguonDoiSoat: 'SEPAY' })
  })

  it('sao kê / "Lấy từ SePay" sau khi đã tự khớp → dòng đó "đã đối soát", không gợi ý ghép nhầm', async () => {
    const r = await get(chu, `/sepay/giao-dich?tuNgay=${serverToday()}&denNgay=${serverToday()}`)
    expect(r.statusCode).toBe(200)
    const dong = r.json().data as Array<{ maThamChieu: string }>
    expect(dong.map((d) => d.maThamChieu)).toContain('FT26340REF03')
    const xemTruoc = await be.app.inject({
      method: 'POST',
      url: '/api/v1/doi-soat-chuyen-khoan/kiem-tra',
      headers: { cookie: chu },
      payload: { dong },
    })
    const ref03 = (xemTruoc.json().data.dong as Array<{ maThamChieu: string; ketQua: string }>).find(
      (d) => d.maThamChieu === 'FT26340REF03',
    )
    expect(ref03?.ketQua).toBe('DA_DOI_SOAT')
    // Sao kê ngân hàng tải sau, khác khóa (mã tham chiếu khác) nhưng cùng mã RSM + số tiền → vẫn "đã đối soát"
    const file = await be.app.inject({
      method: 'POST',
      url: '/api/v1/doi-soat-chuyen-khoan/kiem-tra',
      headers: { cookie: chu },
      payload: {
        dong: [
          {
            hang: 2,
            ngay: serverToday(),
            thoiDiem: null,
            soTien: 22_000,
            noiDung: `CK RSM ${MA}`,
            maThamChieu: null,
          },
        ],
      },
    })
    expect(file.json().data.dong[0].ketQua).toBe('DA_DOI_SOAT')
    expect((await get(chu, '/sepay/giao-dich?tuNgay=2026-01-01&denNgay=2026-03-01')).statusCode).toBe(400)
  })

  it('webhook: sai khóa 401; đúng khóa nhận giao dịch; tiền ra / tài khoản khác bỏ qua (vẫn success)', async () => {
    const wh = (auth: string | null, body: Record<string, unknown>) =>
      be.app.inject({
        method: 'POST',
        url: '/api/v1/sepay/webhook',
        headers: auth ? { authorization: auth } : {},
        payload: body,
      })
    const body = {
      id: 5001,
      gateway: 'Vietcombank',
      transactionDate: thoiDiemSePay(new Date(serverNow())),
      accountNumber: STK,
      code: null,
      content: 'RSM 99887766 thanh toan',
      transferType: 'in',
      transferAmount: 31000,
      accumulated: 0,
      referenceCode: 'FT-WH-5001',
    }
    expect((await wh(null, body)).statusCode).toBe(401)
    expect((await wh('Apikey sai-khoa', body)).statusCode).toBe(401)
    const ok = await wh(`Apikey ${KHOA_WH}`, body)
    expect([ok.statusCode, ok.json()]).toEqual([200, { success: true }])
    expect(await sePay.tienVe('99887766', 31_000)).toMatchObject({ trangThai: 'DU' })
    expect((await wh(`Apikey ${KHOA_WH}`, { ...body, id: 5002, transferType: 'out' })).json()).toEqual({
      success: true,
    })
    await wh(`Apikey ${KHOA_WH}`, { ...body, id: 5003, accountNumber: '999999999', content: 'RSM 11112222' })
    expect((await sePay.tienVe('11112222', 31_000)).trangThai).toBe('CHUA_THAY')
    expect((await sePay.trangThai()).lanWebhookCuoi).not.toBeNull()
  })

  it('quyền: thu ngân không đồng bộ / lấy giao dịch; chưa đăng nhập không hỏi tiền về', async () => {
    const dongBo = await be.app.inject({
      method: 'POST',
      url: '/api/v1/sepay/dong-bo',
      headers: { cookie: thuNgan },
    })
    expect(dongBo.statusCode).toBe(403)
    expect(
      (await get(thuNgan, `/sepay/giao-dich?tuNgay=${serverToday()}&denNgay=${serverToday()}`)).statusCode,
    ).toBe(403)
    expect(
      (await be.app.inject({ method: 'GET', url: `/api/v1/sepay/tien-ve?ma=${MA}&soTien=1` })).statusCode,
    ).toBe(401)
    const r = await be.app.inject({ method: 'POST', url: '/api/v1/sepay/dong-bo', headers: { cookie: chu } })
    expect(r.statusCode).toBe(200)
    expect(r.json().data).toMatchObject({ giaoDichMoi: expect.any(Number), daDoiSoat: expect.any(Number) })
  })
})

describe('SePay — chưa bật', () => {
  it('không khóa → trạng thái tắt, POS nhận TAT, đồng bộ 409', async () => {
    const tat = taoSePay({ apiToken: null, webhookKey: null, tat: false, baseUrl: 'x', chuKyGiay: 0 })
    expect(tat.bat).toBe(false)
    expect((await tat.tienVe(MA, 1000)).trangThai).toBe('TAT')
    expect((await tat.nhanWebhook(`Apikey ${KHOA_WH}`, {})).status).toBe(404)
    const off = taoSePay({ apiToken: TOKEN, webhookKey: KHOA_WH, tat: true, baseUrl: 'x', chuKyGiay: 0 })
    expect([off.bat, off.hoiDinhKy, off.webhook]).toEqual([false, false, false])
  })
})
