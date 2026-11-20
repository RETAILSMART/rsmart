/**
 * B2 — Kho trên MongoDB: chuỗi thao tác xuất hủy + kiểm kho (kể cả kiểm kê thừa DMC-02 tự lập phiếu nhập + lô mới) chạy
 * song song trên bản demo và backend từ cùng database/seed → MỌI phản hồi giống hệt; sau đó toàn bộ bất biến dữ liệu
 * (frontend/src/test/invariants.ts: Ton_kho = Σ lô = Σ thẻ kho, tonSauGiaoDich lũy kế, thuTu duy nhất…) đúng trên MongoDB.
 */
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const CHU = 'CHU_CUA_HANG'

beforeAll(async () => {
  be = await startBackend('rsmart_test_b2')
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

describe('B2 — xuất hủy & kiểm kho: backend trả đúng như bản demo trên cả chuỗi ghi', () => {
  it('xuất hủy: hoàn thành ngay, phiếu tạm → sửa → hoàn thành, hủy phiếu, các lỗi', async () => {
    // Lô hết hạn: hủy toàn bộ
    const xh1 = await t.same('POST', '/phieu-xuat-huy', CHU, {
      lyDo: 'HET_HAN',
      chiTiet: [{ maSKU: 'SP000003', maLoHang: 'LH202610_0003', soLuongQuyDoi: '21' }],
      ghiChu: 'Lô quá hạn 12/10',
      hoanThanh: true,
    })
    expect(xh1.status).toBe(201)
    expect(xh1.body).toMatchObject({ data: { maPhieuXuatHuy: 'XH000001', trangThai: 'HOAN_THANH' } })
    // Phiếu tạm → sửa số lượng → hoàn thành
    await t.same('POST', '/phieu-xuat-huy', 'THU_KHO', {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '2' }],
      ghiChu: null,
      hoanThanh: false,
    })
    await t.same('PUT', '/phieu-xuat-huy/XH000002', 'THU_KHO', {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '3' }],
      ghiChu: 'Móp hộp',
      hoanThanh: false,
    })
    await t.same('PUT', '/phieu-xuat-huy/XH000002', 'THU_KHO', {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '3' }],
      ghiChu: 'Móp hộp',
      hoanThanh: true,
    })
    // Phiếu tạm rồi hủy
    await t.same('POST', '/phieu-xuat-huy', CHU, {
      lyDo: 'MAT',
      chiTiet: [{ maSKU: 'SP000004', maLoHang: 'LH202610_0004', soLuongQuyDoi: '1' }],
      ghiChu: null,
      hoanThanh: false,
    })
    await t.same('POST', '/phieu-xuat-huy/XH000003/huy', CHU)
    // Lỗi phải giống: vượt tồn lô, sửa phiếu đã hoàn thành, thu ngân không có quyền, lô không thuộc hàng
    const over = await t.same('POST', '/phieu-xuat-huy', CHU, {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '1000' }],
      ghiChu: null,
      hoanThanh: true,
    })
    expect(over).toMatchObject({
      status: 400,
      body: {
        error: {
          code: 'DU_LIEU_KHONG_HOP_LE',
          details: { truongLoi: { 'chiTiet.0.soLuongQuyDoi': 'Lô chỉ còn 46' } },
        },
      },
    })
    await t.same('PUT', '/phieu-xuat-huy/XH000001', CHU, {
      lyDo: 'HET_HAN',
      chiTiet: [{ maSKU: 'SP000003', maLoHang: 'LH202610_0003', soLuongQuyDoi: '1' }],
      ghiChu: null,
      hoanThanh: true,
    })
    await t.same('POST', '/phieu-xuat-huy', 'THU_NGAN', {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000001', maLoHang: 'LH202610_0001', soLuongQuyDoi: '1' }],
      ghiChu: null,
      hoanThanh: true,
    })
    await t.same('POST', '/phieu-xuat-huy', CHU, {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000002', maLoHang: 'LH202610_0001', soLuongQuyDoi: '1' }],
      ghiChu: null,
      hoanThanh: true,
    })
  })

  it('kiểm kho: phiếu tạm còn dòng chưa đếm → cân bằng (thiếu + thừa vượt số đã nhập → phiếu nhập kiểm kê thừa)', async () => {
    await t.same('POST', '/phieu-kiem-kho', CHU, {
      chiTiet: [
        { maSKU: 'SP000002', maLoHang: 'LH202610_0002', tonThucTe: null },
        { maSKU: 'SP000004', maLoHang: 'LH202610_0004', tonThucTe: '50' },
      ],
      ghiChu: 'Kiểm định kỳ',
      canBang: false,
    })
    // Cân bằng khi còn dòng chưa đếm → lỗi theo trường
    await t.same('PUT', '/phieu-kiem-kho/KK000001', CHU, {
      chiTiet: [
        { maSKU: 'SP000002', maLoHang: 'LH202610_0002', tonThucTe: null },
        { maSKU: 'SP000004', maLoHang: 'LH202610_0004', tonThucTe: '50' },
      ],
      ghiChu: 'Kiểm định kỳ',
      canBang: true,
    })
    const done = await t.same('PUT', '/phieu-kiem-kho/KK000001', CHU, {
      chiTiet: [
        { maSKU: 'SP000002', maLoHang: 'LH202610_0002', tonThucTe: '30' }, // thừa 7 so với số đã nhập 23
        { maSKU: 'SP000004', maLoHang: 'LH202610_0004', tonThucTe: '50' }, // thiếu 8
      ],
      ghiChu: 'Kiểm định kỳ',
      canBang: true,
    })
    expect(done.status).toBe(200)
    // Phiếu tạm khác rồi hủy
    await t.same('POST', '/phieu-kiem-kho', 'THU_KHO', {
      chiTiet: [{ maSKU: 'SP000005', maLoHang: 'LH202610_0005', tonThucTe: '14' }],
      ghiChu: null,
      canBang: false,
    })
    await t.same('POST', '/phieu-kiem-kho/KK000002/huy', 'THU_KHO')
    await t.same('POST', '/phieu-kiem-kho', 'THU_NGAN', {
      chiTiet: [{ maSKU: 'SP000005', maLoHang: 'LH202610_0005', tonThucTe: '14' }],
      ghiChu: null,
      canBang: true,
    })
  })

  it.each([
    '/phieu-xuat-huy',
    '/phieu-xuat-huy?trangThai=HOAN_THANH',
    '/phieu-xuat-huy/XH000001',
    '/phieu-xuat-huy/XH000002',
    '/phieu-xuat-huy/XH000003',
    '/phieu-kiem-kho',
    '/phieu-kiem-kho/KK000001',
    '/phieu-kiem-kho/KK000002',
    '/phieu-nhap',
    '/san-pham/SP000001',
    '/san-pham/SP000002',
    '/san-pham/SP000003',
    '/san-pham/SP000004',
    '/san-pham/SP000001/the-kho',
    '/san-pham/SP000002/the-kho',
    '/san-pham/SP000003/the-kho',
    '/san-pham/SP000004/the-kho?pageSize=2&currentItem=1',
    '/lo-hang?maSKU=SP000002',
    '/lo-hang?maSKU=SP000003',
    '/lo-hang?conTon=true&pageSize=100',
    '/san-pham?pageSize=10',
  ])('sau chuỗi ghi: GET %s giống hệt', async (path) => {
    await t.same('GET', path, CHU)
  })

  it('phiếu nhập kiểm kê thừa tự lập (DMC-02) cũng giống hệt', async () => {
    const list = (await t.backend('GET', '/phieu-nhap', CHU)).body as {
      data: Array<{ maPhieuNhap: string; loaiPhieu?: string }>
    }
    const pn = list.data.find((p) => p.loaiPhieu === 'KIEM_KE_THUA')
    expect(pn, 'có phiếu nhập kiểm kê thừa').toBeTruthy()
    await t.same('GET', `/phieu-nhap/${pn?.maPhieuNhap}`, CHU)
  })

  it('kịch bản đi đúng nhánh (thành công / lỗi có chủ đích) ở cả hai bên', () => {
    expect(t.history.filter((h) => !h.includes(' GET '))).toEqual([
      '201 POST /phieu-xuat-huy', // hủy toàn bộ lô hết hạn
      '201 POST /phieu-xuat-huy', // phiếu tạm
      '200 PUT /phieu-xuat-huy/XH000002',
      '200 PUT /phieu-xuat-huy/XH000002', // hoàn thành
      '201 POST /phieu-xuat-huy',
      '200 POST /phieu-xuat-huy/XH000003/huy',
      '400 POST /phieu-xuat-huy', // vượt tồn lô
      '409 PUT /phieu-xuat-huy/XH000001', // phiếu đã chốt
      '403 POST /phieu-xuat-huy', // thu ngân
      '400 POST /phieu-xuat-huy', // lô không thuộc hàng
      '201 POST /phieu-kiem-kho',
      '400 PUT /phieu-kiem-kho/KK000001', // còn dòng chưa đếm
      '200 PUT /phieu-kiem-kho/KK000001', // cân bằng (thiếu + thừa)
      '201 POST /phieu-kiem-kho',
      '200 POST /phieu-kiem-kho/KK000002/huy',
      '403 POST /phieu-kiem-kho', // thu ngân
    ])
  })

  it('bất biến dữ liệu đúng trên MongoDB (và trên bản demo)', async () => {
    await assertInvariants()
    await assertPurchaseInvariants()
    await t.onDemoData(async () => {
      await assertInvariants()
      await assertPurchaseInvariants()
    })
  })

  it('kiểu BSON sau khi ghi: số lượng Decimal128, thời điểm Date, tiền số nguyên', async () => {
    const lot = await be.db.collection('Lo_hang').findOne({ maLoHang: 'LH202610_0001' })
    expect(lot?.soLuongTon).toBeInstanceOf(Decimal128)
    expect(String(lot?.soLuongTon)).toBe('46') // 49 − 3
    const tk = await be.db.collection('The_kho').findOne({ maChungTu: 'XH000002' })
    expect(tk?.soLuongThayDoi).toBeInstanceOf(Decimal128)
    expect(tk?.tonSauGiaoDich).toBeInstanceOf(Decimal128)
    expect(tk?.thoiDiem).toBeInstanceOf(Date)
    expect(Number.isInteger(tk?.giaTriThayDoi)).toBe(true)
    const counter = await be.db.collection('Bo_dem').findOne({ _id: 'XH' as never })
    expect(counter?.giaTri).toBe(3)
    const ton = await be.db.collection('Ton_kho').findOne({ maSKU: 'SP000002' })
    expect(ton?.soLuongTon).toBeInstanceOf(Decimal128)
  })
})
