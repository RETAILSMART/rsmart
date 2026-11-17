/**
 * B4 — hiệu năng bán hàng khi dữ liệu đã tích lũy: ~1 năm vận hành mô phỏng (30.000 hóa đơn, 30.000 phiếu thu,
 * 600 phiếu trả, 120 ca) chèn thẳng vào MongoDB rồi đo thao tác POS và các màn hình liên quan. Mục tiêu: thời gian một
 * lần thanh toán KHÔNG tăng theo số hóa đơn đã có (giao dịch chỉ nạp document liên quan, không nạp cả collection).
 *
 * Dữ liệu chèn chỉ để đo (bản sao của một hóa đơn thật đổi mã/ngày) — không kiểm bất biến ở file này.
 */
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type TestBackend, login, startBackend } from './harness.ts'

const SO_HOA_DON = 30_000
const SO_NGAY = 120

let be: TestBackend
let cookie: string
let today: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_khoi_luong', { demoCustomers: true })
  cookie = await login(be.app, 'chu_cua_hang')
})
afterAll(async () => be?.close())

const send = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
  be.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie },
    ...(payload ? { payload: payload as object } : {}),
  })

let saleNo = 0
const sale = (maKhachHang: string | null = 'KH000001') => ({
  idempotencyKey: `kl-${Date.now()}-${saleNo++}-xxxxxxxx`,
  chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: 22_000, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 22_000, maGiaoDich: null }],
  tienKhachDua: 22_000,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang,
})

async function median(
  n: number,
  fn: () => Promise<{ statusCode: number; body: string }>,
  okStatus: number[],
) {
  const ts: number[] = []
  for (let i = 0; i < n; i++) {
    const t0 = performance.now()
    const r = await fn()
    ts.push(performance.now() - t0)
    expect(okStatus, r.body.slice(0, 300)).toContain(r.statusCode)
  }
  return Math.round(ts.sort((a, b) => a - b)[Math.floor(n / 2)] as number)
}

const pad6 = (n: number) => String(n).padStart(6, '0')
const shiftDate = (iso: string, days: number) => new Date(Date.parse(iso) - days * 86_400_000).toISOString()

describe(`Bán hàng khi đã có ${SO_HOA_DON.toLocaleString('vi-VN')} hóa đơn`, () => {
  const kq: Record<string, number> = {}

  it('chuẩn bị: mở ca, bán 1 hóa đơn thật, nhân bản thành dữ liệu 1 năm', async () => {
    expect((await send('POST', '/ca-lam-viec', { tienDauCa: 1_000_000, ghiChu: null })).statusCode).toBe(201)
    const first = await send('POST', '/hoa-don', sale())
    expect(first.statusCode, first.body).toBe(201)
    const tpl = await be.db.collection('Hoa_don').findOne({})
    const thu = await be.db.collection('So_quy').findOne({ maChungTuLienQuan: tpl?.maHoaDon })
    const butToan = await be.db.collection('The_kho').findOne({ maChungTu: tpl?.maHoaDon })
    if (!tpl || !thu || !butToan) throw new Error('thiếu mẫu')
    today = String(tpl.ngayNghiepVu)
    const hoaDon: Array<Record<string, unknown>> = []
    const soQuy: Array<Record<string, unknown>> = []
    const theKho: Array<Record<string, unknown>> = []
    for (let i = 0; i < SO_HOA_DON; i++) {
      const day = 1 + (i % SO_NGAY) // không đụng "hôm nay"
      const ma = `HD${pad6(100_000 + i)}`
      const t = new Date(shiftDate(tpl.thoiDiemBan.toISOString(), day))
      const ngay = t.toISOString().slice(0, 10) // chỉ dùng để rải dữ liệu đo, không phải ngày nghiệp vụ thật
      hoaDon.push({
        ...tpl,
        _id: new ObjectId(),
        maHoaDon: ma,
        idempotencyKey: `nhan-ban-${i}`,
        thoiDiemBan: t,
        ngayNghiepVu: ngay,
        maCa: `CA${pad6(500_000 + day)}`,
        maKhachHang: i % 3 === 0 ? `KH${pad6(1 + (i % 300))}` : null,
      })
      soQuy.push({
        ...thu,
        _id: new ObjectId(),
        maPhieu: `PT${pad6(100_000 + i)}`,
        maChungTuLienQuan: ma,
        thoiDiem: t,
        ngayNghiepVu: ngay,
        maCa: `CA${pad6(500_000 + day)}`,
      })
      theKho.push({
        ...butToan,
        _id: new ObjectId(),
        maChungTu: ma,
        thuTu: 10_000_000 + i,
        idempotencyKey: `nhan-ban-${i}`,
        thoiDiem: t,
        ngayNghiepVu: ngay,
      })
    }
    for (let i = 0; i < hoaDon.length; i += 5_000) {
      await be.db.collection('Hoa_don').insertMany(hoaDon.slice(i, i + 5_000), { ordered: false })
      await be.db.collection('So_quy').insertMany(soQuy.slice(i, i + 5_000), { ordered: false })
      await be.db.collection('The_kho').insertMany(theKho.slice(i, i + 5_000), { ordered: false })
    }
    expect(await be.db.collection('Hoa_don').countDocuments()).toBe(SO_HOA_DON + 1)
  })

  it('đo thao tác POS và màn hình liên quan', async () => {
    kq['POST /hoa-don (khách lẻ)'] = await median(7, () => send('POST', '/hoa-don', sale(null)), [201])
    kq['POST /hoa-don (có khách — giới hạn lượt KM)'] = await median(
      7,
      () => send('POST', '/hoa-don', sale()),
      [201],
    )
    kq['GET /ca-lam-viec/hien-tai'] = await median(5, () => send('GET', '/ca-lam-viec/hien-tai'), [200])
    kq['GET /hoa-don (hôm nay)'] = await median(
      5,
      () => send('GET', `/hoa-don?tuNgay=${today}&denNgay=${today}`),
      [200],
    )
    kq['GET /hoa-don/:ma'] = await median(5, () => send('GET', '/hoa-don/HD100123'), [200])
    kq['GET /khach-hang/:ma'] = await median(5, () => send('GET', '/khach-hang/KH000001'), [200])
    kq['GET /tra-hang'] = await median(5, () => send('GET', '/tra-hang'), [200])
    // Báo cáo (B5): theo khoảng ngày — không phụ thuộc số hóa đơn ngoài khoảng
    kq['GET /bao-cao/tong-quan'] = await median(3, () => send('GET', '/bao-cao/tong-quan'), [200])
    kq['GET /bao-cao/cuoi-ngay'] = await median(3, () => send('GET', '/bao-cao/cuoi-ngay'), [200])
    kq['GET /bao-cao/ban-hang (30 ngày)'] = await median(3, () => send('GET', '/bao-cao/ban-hang'), [200])
    kq['GET /bao-cao/hang-hoa (30 ngày)'] = await median(3, () => send('GET', '/bao-cao/hang-hoa'), [200])
    kq['GET /bao-cao/xuat-nhap-ton (từ ngày khởi tạo)'] = await median(
      3,
      () => send('GET', '/bao-cao/xuat-nhap-ton'),
      [200],
    )
    kq['GET /bao-cao/han-su-dung'] = await median(3, () => send('GET', '/bao-cao/han-su-dung'), [200])
    kq['GET /so-quy (hôm nay, tồn đầu kỳ cộng ở MongoDB)'] = await median(
      5,
      () => send('GET', `/so-quy?tuNgay=${today}&denNgay=${today}`),
      [200],
    )
    let n = 0
    kq['POST /tra-hang (hoàn tiền, không nhập lại kho)'] = await median(
      5,
      () =>
        send('POST', '/tra-hang', {
          idempotencyKey: `kl-tra-${n}-xxxxxxxx`,
          maHoaDonGoc: `HD${pad6(100_000 + 3 * n++)}`,
          chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: false }],
          phuongThucHoan: 'TIEN_MAT',
          ghiChu: null,
        }),
      [201],
    )
    const fresh: string[] = []
    for (let i = 0; i < 5; i++)
      fresh.push((await send('POST', '/hoa-don', sale(null))).json().data.maHoaDon as string)
    kq['POST /hoa-don/:ma/huy'] = await median(
      5,
      () => send('POST', `/hoa-don/${fresh.pop()}/huy`, { lyDo: 'Khách đổi ý' }),
      [200],
    )
    console.log(
      Object.entries(kq)
        .map(([k, v]) => `${String(v).padStart(6)} ms  ${k}`)
        .join('\n'),
    )
  })

  it('một lần thanh toán và các màn hình theo ngày/mã không phụ thuộc số hóa đơn đã có (< 400 ms)', () => {
    expect(
      Object.entries(kq)
        .filter(([, v]) => v >= 400)
        .map(([k, v]) => `${k}: ${v} ms`),
    ).toEqual([])
  })
})
