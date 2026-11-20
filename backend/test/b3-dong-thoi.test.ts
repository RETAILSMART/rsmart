/**
 * B3 — mua hàng & đối tác ĐỒNG THỜI trên MongoDB: hai phiếu nhập cùng mặt hàng (giá vốn bình quân không mất cập nhật),
 * nhập cùng một đơn đặt hàng, cùng trả nợ một nhà cung cấp, cùng trả hàng một lô, cùng thêm khách một SĐT.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { movingAverageCost } from '../../frontend/src/domain/purchase.ts'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let owner: string
let kho: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_b3_dong_thoi', { demoCustomers: true })
  owner = await login(be.app, 'chu_cua_hang')
  kho = await login(be.app, 'thu_kho')
})
afterAll(async () => be?.close())

const send = (method: 'POST' | 'PUT', url: string, cookie: string, payload?: unknown) =>
  be.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie },
    ...(payload ? { payload: payload as object } : {}),
  })
const phieuNhap = (
  maNhaCungCap: string,
  soLuong: string,
  donGia: number,
  o: { maDatHangNhap?: string | null; daTra?: number; maSKU?: string; maDonVi?: string } = {},
) => ({
  maNhaCungCap,
  maDatHangNhap: o.maDatHangNhap ?? null,
  chiTiet: [
    {
      maSKU: o.maSKU ?? 'SP000001',
      maDonVi: o.maDonVi ?? 'GOI',
      soLuong,
      donGia,
      giamGia: 0,
      ngaySanXuat: '2026-11-01',
      hanSuDung: '2027-05-01',
      soLoNhaSanXuat: null,
    },
  ],
  giamGiaPhieu: 0,
  chiPhiNhap: 0,
  daTra: o.daTra ?? 0,
  phuongThucTra: 'TIEN_MAT',
  ghiChu: null,
  hoanThanh: true,
})
const stockRow = (maSKU: string) => be.db.collection('Ton_kho').findOne({ maSKU })

describe('Mua hàng đồng thời', () => {
  it('hai phiếu nhập cùng mặt hàng cùng lúc → tồn cộng đủ, giá vốn BQ đúng với một thứ tự tuần tự (không mất cập nhật)', async () => {
    const before = await stockRow('SP000001') // 61 gói, giá vốn 15.000
    const [a, b] = await Promise.all([
      send('POST', '/phieu-nhap', kho, phieuNhap('NCC034', '10', 15_500)),
      send('POST', '/phieu-nhap', owner, phieuNhap('NCC031', '20', 16_000)),
    ])
    expect([a.statusCode, b.statusCode]).toEqual([201, 201])
    const after = await stockRow('SP000001')
    expect(String(after?.soLuongTon)).toBe('91')
    const gv0 = before?.giaVonBinhQuan as number
    const ab = movingAverageCost('71', movingAverageCost('61', gv0, '10', 155_000), '20', 320_000)
    const ba = movingAverageCost('81', movingAverageCost('61', gv0, '20', 320_000), '10', 155_000)
    expect([ab, ba]).toContain(after?.giaVonBinhQuan)
  })

  it('hai phiếu cùng nhận một đơn đặt hàng → trạng thái đơn và hàng chờ nhập đúng', async () => {
    const dhn = await send('POST', '/dat-hang-nhap', owner, {
      maNhaCungCap: 'NCC020',
      ngayDuKienGiao: null,
      chiTiet: [{ maSKU: 'SP000580', maDonVi: 'LON', soLuong: '48', donGiaDuKien: 8_500 }],
      ghiChu: null,
      trangThai: 'DA_GUI',
    })
    expect(dhn.statusCode).toBe(201)
    const ma = dhn.json().data.maDatHangNhap as string
    expect(String((await stockRow('SP000580'))?.soLuongDatHangChoNhap)).toBe('48')
    const [a, b] = await Promise.all([
      send(
        'POST',
        '/phieu-nhap',
        kho,
        phieuNhap('NCC020', '24', 8_500, { maDatHangNhap: ma, maSKU: 'SP000580', maDonVi: 'LON' }),
      ),
      send(
        'POST',
        '/phieu-nhap',
        owner,
        phieuNhap('NCC020', '24', 8_500, { maDatHangNhap: ma, maSKU: 'SP000580', maDonVi: 'LON' }),
      ),
    ])
    expect([a.statusCode, b.statusCode]).toEqual([201, 201])
    const po = await be.db.collection('Dat_hang_nhap').findOne({ maDatHangNhap: ma })
    expect(po?.trangThai).toBe('HOAN_THANH')
    expect(String((await stockRow('SP000580'))?.soLuongDatHangChoNhap)).toBe('0')
  })

  it('hai lần trả nợ cùng lúc vượt dư nợ → chỉ một lần được ghi, dư nợ không âm, sổ quỹ một phiếu chi', async () => {
    // Nợ NCC023 = 10 hộp × 25.000 (không trả trước)
    const pn = await send(
      'POST',
      '/phieu-nhap',
      owner,
      phieuNhap('NCC023', '10', 25_000, { maSKU: 'SP000002', maDonVi: 'HOP' }),
    )
    expect(pn.statusCode).toBe(201)
    expect((await be.db.collection('Nha_cung_cap').findOne({ maNhaCungCap: 'NCC023' }))?.congNo).toBe(250_000)
    const pay = { soTien: 150_000, phuongThuc: 'TIEN_MAT', ghiChu: null }
    const [a, b] = await Promise.all([
      send('POST', '/nha-cung-cap/NCC023/thanh-toan', owner, pay),
      send('POST', '/nha-cung-cap/NCC023/thanh-toan', owner, pay),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 400])
    expect((await be.db.collection('Nha_cung_cap').findOne({ maNhaCungCap: 'NCC023' }))?.congNo).toBe(100_000)
    const chi = await be.db
      .collection('So_quy')
      .countDocuments({ nhomThuChi: 'TRA_NO_NCC', 'doiTac.ma': 'NCC023', trangThai: 'HOAN_THANH' })
    expect(chi).toBe(1)
  })

  it('hai phiếu trả hàng nhập cùng một lô vượt tồn → chỉ một phiếu được ghi', async () => {
    const lot = await be.db
      .collection('Lo_hang')
      .findOne({ maSKU: 'SP000002', maNhaCungCap: 'NCC023' }, { sort: { _id: -1 } })
    const body = {
      maNhaCungCap: 'NCC023',
      maPhieuNhapGoc: lot?.maChungTuNhap,
      chiTiet: [{ maLoHang: lot?.maLoHang, soLuongQuyDoi: '7', donGiaTra: 25_000 }],
      nccDaHoanTien: 0,
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    }
    const [a, b] = await Promise.all([
      send('POST', '/tra-hang-nhap', kho, body),
      send('POST', '/tra-hang-nhap', owner, body),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400])
    const after = await be.db.collection('Lo_hang').findOne({ maLoHang: lot?.maLoHang })
    expect(String(after?.soLuongTon)).toBe('3')
  })

  it('hai thu ngân cùng thêm khách một số điện thoại → chỉ một khách được tạo', async () => {
    const thuNgan = await login(be.app, 'thu_ngan_1')
    const body = (ten: string) => ({
      tenKhachHang: ten,
      soDienThoai: '0905 777 888',
      maNhom: null,
      gioiTinh: null,
      ngaySinh: null,
      diaChi: null,
      email: null,
      ghiChu: null,
      dangHoatDong: true,
    })
    const [a, b] = await Promise.all([
      send('POST', '/khach-hang', thuNgan, body('Khách A')),
      send('POST', '/khach-hang', owner, body('Khách B')),
    ])
    const codes = [a.statusCode, b.statusCode].sort()
    expect(codes[0]).toBe(201)
    expect([400, 409]).toContain(codes[1])
    expect(await be.db.collection('Khach_hang').countDocuments({ soDienThoai: '0905777888' })).toBe(1)
  })

  it('sau mọi thao tác đồng thời: bất biến dữ liệu (công nợ, hàng chờ nhập, sổ kho) và đối soát kho đúng', async () => {
    await assertInvariants()
    await assertPurchaseInvariants()
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatMuaHang(be.db)).chenhLech).toEqual([])
  })
})
