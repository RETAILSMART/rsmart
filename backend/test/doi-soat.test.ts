/** B2/B3 — đối soát kho + mua hàng: seed khớp; sau thao tác vẫn khớp; dữ liệu bị sửa tay → phát hiện đúng loại chênh lệch. */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { BACKEND_DIR } from '../src/config.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
const DB = 'rsmart_test_doi_soat'

beforeAll(async () => {
  be = await startBackend(DB)
})
afterAll(async () => be?.close())

const runCli = (...args: string[]) => {
  const r = spawnSync(process.execPath, [path.join(BACKEND_DIR, 'scripts', 'doi-soat.ts'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, RSMART_BACKEND_MONGODB_URI: inject('mongoUri'), RSMART_DB_NAME: DB },
    timeout: 60_000,
  })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('Đối soát kho', () => {
  it('dữ liệu seed khớp hoàn toàn', async () => {
    const kq = await doiSoatKho(be.db)
    expect(kq).toMatchObject({ soLo: 1000, soMatHang: 696, soButToan: 1000, chenhLech: [] })
    expect(await doiSoatMuaHang(be.db)).toMatchObject({ soPhieuNhap: 26, soNhaCungCap: 26, chenhLech: [] })
  })

  it('sau xuất hủy + kiểm kê thừa (tạo lô mới) vẫn khớp; công cụ dòng lệnh báo khớp, mã thoát 0', async () => {
    const cookie = await login(be.app, 'chu_cua_hang')
    const send = (url: string, payload: object) =>
      be.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie }, payload })
    expect(
      (
        await send('/phieu-xuat-huy', {
          lyDo: 'HONG',
          chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '4' }],
          ghiChu: null,
          hoanThanh: true,
        })
      ).statusCode,
    ).toBe(201)
    expect(
      (
        await send('/phieu-kiem-kho', {
          chiTiet: [{ maSKU: 'SP000002', maLoHang: 'LH202610_0002', tonThucTe: '25' }],
          ghiChu: null,
          canBang: true,
        })
      ).statusCode,
    ).toBe(201)
    const kq = await doiSoatKho(be.db)
    expect(kq.chenhLech).toEqual([])
    expect(kq.soLo).toBe(1001) // lô mới của phần kiểm kê thừa
    expect(kq.soButToan).toBe(1002) // 1 bút toán xuất hủy + 1 bút toán nhập lô kiểm kê thừa (lô cũ đã đủ số nhập, không đổi)
    const cli = runCli()
    expect(cli.code, cli.out).toBe(0)
    expect(cli.out).toContain('✔ Khớp')
    expect(cli.out).not.toContain('mongodb://')
  })

  it('sửa tay tồn một lô (bỏ qua chứng từ) → phát hiện lệch lô ↔ sổ kho và tồn kho ↔ lô; mã thoát 1', async () => {
    await be.db
      .collection('Lo_hang')
      .updateOne({ maLoHang: 'LH202610_0004' }, { $set: { soLuongTon: Decimal128.fromString('57') } })
    const kq = await doiSoatKho(be.db)
    expect(kq.chenhLech.map((c) => [c.loai, c.ma]).sort()).toEqual([
      ['LO_LECH_SO_KHO', 'LH202610_0004'],
      ['TON_KHO_LECH_LO', 'SP000004'],
    ])
    const cli = runCli()
    expect(cli.code).toBe(1)
    expect(cli.out).toContain('[LO_LECH_SO_KHO] LH202610_0004: tồn lô 57 ≠ Σ sổ kho 58')
    const asJson = JSON.parse(runCli('--json').out) as {
      banHang: { chenhLech: unknown[] }
      kho: { chenhLech: unknown[] }
      muaHang: { chenhLech: unknown[] }
    }
    expect(asJson.kho.chenhLech).toHaveLength(2)
    expect(asJson.muaHang.chenhLech).toHaveLength(0)
    await be.db
      .collection('Lo_hang')
      .updateOne({ maLoHang: 'LH202610_0004' }, { $set: { soLuongTon: Decimal128.fromString('58') } })
  })

  it('sửa tay bút toán sổ kho / bộ đếm → phát hiện tồn sau giao dịch sai và bộ đếm lùi', async () => {
    const before = await be.db.collection('The_kho').findOne({ maLoHang: 'LH202610_0007' })
    const counter = await be.db.collection('Bo_dem').findOne({ _id: 'THE_KHO' as never })
    await be.db
      .collection('The_kho')
      .updateOne({ maLoHang: 'LH202610_0007' }, { $set: { tonSauGiaoDich: Decimal128.fromString('6') } })
    await be.db.collection('Bo_dem').updateOne({ _id: 'THE_KHO' as never }, { $set: { giaTri: 5 } })
    const kq = await doiSoatKho(be.db)
    expect(kq.chenhLech.map((c) => c.loai).sort()).toEqual(['BO_DEM_THE_KHO_THAP', 'TON_SAU_GIAO_DICH_SAI'])
    // Trả lại như cũ cho các ca thử sau (bộ đếm lùi sẽ làm bút toán mới trùng số thứ tự — đúng điều đối soát cảnh báo)
    await be.db
      .collection('The_kho')
      .updateOne({ maLoHang: 'LH202610_0007' }, { $set: { tonSauGiaoDich: before?.tonSauGiaoDich } })
    await be.db
      .collection('Bo_dem')
      .updateOne({ _id: 'THE_KHO' as never }, { $set: { giaTri: counter?.giaTri } })
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
  })

  it('mua hàng: sửa tay công nợ NCC / hàng chờ nhập / tổng cộng phiếu nhập → phát hiện đúng', async () => {
    await be.db
      .collection('Nha_cung_cap')
      .updateOne({ maNhaCungCap: 'NCC021' }, { $set: { congNo: 123_000 } })
    await be.db
      .collection('Ton_kho')
      .updateOne({ maSKU: 'SP000580' }, { $set: { soLuongDatHangChoNhap: Decimal128.fromString('24') } })
    await be.db.collection('Phieu_nhap').updateOne({ maPhieuNhap: 'PN000001' }, { $inc: { tongCong: 1 } }) // phiếu tồn đầu kỳ của seed
    const kq = await doiSoatMuaHang(be.db)
    expect(kq.chenhLech.map((c) => [c.loai, c.ma]).sort()).toEqual([
      ['CONG_NO_NCC_LECH', 'NCC021'],
      ['HANG_CHO_NHAP_LECH', 'SP000580'],
      ['PHIEU_NHAP_SAI_SO_HOC', 'PN000001'],
    ])
    const cli = runCli()
    expect(cli.code).toBe(1)
    expect(cli.out).toContain('[CONG_NO_NCC_LECH] NCC021: công nợ ghi 123000, theo chứng từ 0')
  })

  it('bán hàng: hóa đơn, phiếu trả, ca khớp; sửa tay tiền ca / lượt KM / phiếu thu / chi tiêu khách → phát hiện đúng', async () => {
    const tn = await login(be.app, 'thu_ngan_1')
    const post = (url: string, payload: object) =>
      be.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie: tn }, payload })
    expect((await post('/ca-lam-viec', { tienDauCa: 100_000, ghiChu: null })).statusCode).toBe(201)
    const sale = await post('/hoa-don', {
      idempotencyKey: 'doi-soat-ban-0001',
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '2', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 44_000, maGiaoDich: null }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      maKhachHang: null,
    })
    expect(sale.statusCode, sale.body).toBe(201)
    const tra = await post('/tra-hang', {
      idempotencyKey: 'doi-soat-tra-0001',
      maHoaDonGoc: 'HD000001',
      chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: null,
    })
    expect(tra.statusCode, tra.body).toBe(201)
    expect(await doiSoatBanHang(be.db)).toMatchObject({ soHoaDon: 1, soPhieuTra: 1, soCa: 1, chenhLech: [] })

    await be.db
      .collection('Ca_lam_viec')
      .updateOne({ maCa: 'CA000001' }, { $inc: { tienMatThuTrongCa: 1_000 } })
    await be.db
      .collection('Khuyen_mai')
      .updateOne({ maKhuyenMai: 'KM_CH001_001' }, { $set: { soLuotDaDung: 3 } })
    await be.db
      .collection('So_quy')
      .updateOne({ maChungTuLienQuan: 'HD000001' }, { $set: { soTien: 40_000 } })
    const kq = await doiSoatBanHang(be.db)
    expect(kq.chenhLech.map((c) => [c.loai, c.ma]).sort()).toEqual([
      ['CA_LECH_TIEN_MAT', 'CA000001'],
      ['HOA_DON_LECH_SO_QUY', 'HD000001'],
      ['KM_LECH_LUOT_DUNG', 'KM_CH001_001'],
    ])
    const cli = runCli()
    expect(cli.code).toBe(1)
    expect(cli.out).toContain('[HOA_DON_LECH_SO_QUY] HD000001: phiếu thu 40000 ≠ khách trả 44000')
  })
})
