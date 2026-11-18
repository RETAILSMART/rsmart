/**
 * Chuyển sang chế độ bán thật + tồn đầu kỳ trên MongoDB thật (chủ dự án chốt 18/11/2026): bỏ lô / sổ kho / KM / sự kiện
 * hết hàng mô phỏng, giữ danh mục (đổi nhãn THAT), tồn = 0, đối soát khớp; nhập tồn đầu kỳ qua API tạo lô thật và sổ kho
 * khớp; database đã bán thì từ chối chuyển.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chuyenSangBanThat, lyDoKhongChuyen, xemTruocBanThat } from '../src/banThat.ts'
import { doiSoatKho } from '../src/doiSoat.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let cookie: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_ban_that')
  cookie = await login(be.app, 'chu_cua_hang')
})
afterAll(async () => be?.close())

const call = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
  be.app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload ? { payload } : {}) })

describe('Chế độ bán thật', () => {
  it('xem trước rồi chuyển: bỏ dữ liệu mô phỏng, giữ danh mục, tồn = 0, đối soát khớp', async () => {
    const plan = await xemTruocBanThat(be.db)
    expect(plan.loMoPhong).toBe(1000)
    expect(plan.khuyenMai).toBe(34)
    const r = await chuyenSangBanThat(be.db, be.client, { now: new Date('2026-11-20T01:00:00Z') })
    expect(r).toMatchObject({
      loMoPhong: 1000,
      soKho: 1000,
      phieuTonDauKy: 26,
      khuyenMai: 34,
      suKienHetHang: 100,
    })
    expect(await be.db.collection('Lo_hang').countDocuments()).toBe(0)
    expect(await be.db.collection('The_kho').countDocuments()).toBe(0)
    expect(await be.db.collection('Khuyen_mai').countDocuments()).toBe(0)
    expect(await be.db.collection('San_pham').countDocuments({ loaiDuLieu: 'MO_PHONG' })).toBe(0)
    expect(await be.db.collection('San_pham').countDocuments()).toBe(696)
    const tk = await be.db.collection('Ton_kho').find({}).toArray()
    expect(tk.every((t) => t.soLuongTon.toString() === '0' && t.giaVonBinhQuan === null)).toBe(true)
    expect((await be.db.collection('Cau_hinh').findOne({}))?.ngayKhoiTao).toBe('2026-11-20')
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
  })

  it('nhập tồn đầu kỳ qua API → lô thật, sổ kho TON_DAU_KY, tồn và giá vốn; đối soát vẫn khớp', async () => {
    const st = await call('GET', '/ton-dau-ky')
    expect(st.json().data).toMatchObject({ duocNhap: true, soLoMoPhong: 0, soMatHangCoTon: 0 })
    const res = await call('POST', '/ton-dau-ky', {
      dong: [
        {
          maHang: 'SP000001',
          maDonVi: null,
          soLuong: '24',
          hanSuDung: '31/12/2027',
          ngaySanXuat: null,
          giaVon: 15000,
        },
        {
          maHang: 'SP000193',
          maDonVi: 'THUNG',
          soLuong: '2',
          hanSuDung: '30/06/2027',
          ngaySanXuat: null,
          giaVon: null,
        },
        {
          maHang: 'SP000007',
          maDonVi: null,
          soLuong: '3',
          hanSuDung: null,
          ngaySanXuat: null,
          giaVon: 240000,
        },
      ],
      ghiChu: 'Kệ 1',
    })
    expect(res.statusCode, res.body).toBe(201)
    const lots = await be.db.collection('Lo_hang').find({}).toArray()
    expect(lots.map((l) => [l.maSKU, l.soLuongTon.toString(), l.loaiDuLieu]).sort()).toEqual([
      ['SP000001', '24', 'THAT'],
      ['SP000007', '3', 'THAT'],
      ['SP000193', '48', 'THAT'],
    ])
    expect(lots.find((l) => l.maSKU === 'SP000001')?.hanSuDung).toBe('2027-12-31')
    const tk = await be.db.collection('Ton_kho').findOne({ maSKU: 'SP000001' })
    expect([tk?.soLuongTon.toString(), tk?.giaVonBinhQuan]).toEqual(['24', 15000])
    expect(await be.db.collection('The_kho').countDocuments({ loaiGiaoDich: 'TON_DAU_KY' })).toBe(3)
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
  })

  it('database đã có hóa đơn → từ chối chuyển', async () => {
    await be.db.collection('Hoa_don').insertOne({ maHoaDon: 'HD_GIA' }, { bypassDocumentValidation: true })
    expect(await lyDoKhongChuyen(be.db)).toContain('hóa đơn')
    await expect(chuyenSangBanThat(be.db, be.client)).rejects.toThrow('hóa đơn')
  })
})
