/**
 * B1 — đường ghi qua MongoDB thật: một giao dịch cho mỗi thao tác, document qua được $jsonSchema strict (kiểu BSON đúng:
 * int/long cho tiền, date cho thời điểm, decimal cho số lượng), lỗi nghiệp vụ không để lại ghi dở, thao tác đồng thời không
 * tạo bản ghi trùng, nhật ký có người thao tác + IP.
 */
import { Decimal128 } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { transaction } from '../../frontend/src/nghiep-vu/db.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let owner: string
let cashier: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_write')
  owner = await login(be.app, 'chu_cua_hang')
  cashier = await login(be.app, 'thu_ngan_1')
})
afterAll(async () => be?.close())

const send = (
  method: 'POST' | 'PUT' | 'PATCH',
  url: string,
  cookie: string,
  payload: unknown,
  remoteAddress?: string,
) =>
  be.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie },
    payload: payload as object,
    remoteAddress,
  })

describe('Ghi qua MongoDB', () => {
  it('sửa mẫu in → Cau_hinh lưu đúng kiểu, nhật ký có người thao tác + IP; thu ngân bị chặn', async () => {
    const body = {
      khoGiay: '58',
      hienDiaChi: true,
      hienSoDienThoai: false,
      hienMaSoThue: false,
      loiCamOn: '  Cảm ơn quý khách — hẹn gặp lại!  ',
      ghiChuCuoi: 'Đổi trả trong 7 ngày',
    }
    expect((await send('PUT', '/cau-hinh/mau-in', cashier, body)).statusCode).toBe(403)
    const res = await send('PUT', '/cau-hinh/mau-in', owner, body, '192.168.1.50')
    expect(res.statusCode).toBe(200)
    const doc = await be.db.collection('Cau_hinh').findOne({ maCuaHang: 'CH001' })
    expect(doc?.mauIn).toEqual({ ...body, loiCamOn: 'Cảm ơn quý khách — hẹn gặp lại!' })
    expect(doc?.ngayCapNhat).toBeInstanceOf(Date)
    const log = await be.db.collection('Audit_log').findOne({ hanhDong: 'SUA_MAU_IN' })
    expect(log).toMatchObject({ maNguoiDung: 'ND001', diaChiIP: '192.168.1.50' })
    expect(log?.thoiDiem).toBeInstanceOf(Date)
    // Đọc lại qua API (đường đọc chuyển BSON → JSON)
    const again = await be.app.inject({ method: 'GET', url: '/api/v1/cau-hinh', headers: { cookie: owner } })
    expect(again.json().data.mauIn.khoGiay).toBe('58')
  })

  it('đổi giá nhiều đơn vị → San_pham + Lich_su_gia cùng một giao dịch, tiền lưu số nguyên', async () => {
    const before = await be.db.collection('San_pham').findOne({ maSKU: 'SP000580' })
    const unit = (before?.donViQuyDoi as Array<{ maDonVi: string; giaBan: number; heSoQuyDoi: unknown }>)[0]
    expect(unit?.heSoQuyDoi).toBeInstanceOf(Decimal128)
    const base = Number(before?.giaBan)
    const res = await send('PATCH', '/bang-gia', owner, {
      thayDoi: [{ maSKU: 'SP000580', maDonVi: String(before?.maDonVi), giaBan: base + 500 }],
      ghiChu: 'Thử giá',
    })
    expect(res.statusCode, res.body).toBe(200)
    const after = await be.db.collection('San_pham').findOne({ maSKU: 'SP000580' })
    expect(after?.giaBan).toBe(base + 500)
    // Hệ số quy đổi vẫn là Decimal128 sau khi document được ghi lại toàn bộ
    expect((after?.donViQuyDoi as Array<{ heSoQuyDoi: unknown }>)[0]?.heSoQuyDoi).toBeInstanceOf(Decimal128)
    expect(after?.ngayCapNhat).toBeInstanceOf(Date)
    const typed = await be.db.collection('Lich_su_gia').countDocuments({
      maSKU: 'SP000580',
      giaBan: { $type: 'int' },
      hieuLucTu: { $type: 'date' },
      ghiChu: 'Thử giá',
    })
    expect(typed).toBe(1)
  })

  it('lỗi giữa chừng → không ghi gì (giao dịch hủy)', async () => {
    const before = await be.db.collection('San_pham').findOne({ maSKU: 'SP000001' })
    const historyBefore = await be.db.collection('Lich_su_gia').countDocuments({ maSKU: 'SP000001' })
    const res = await send('PATCH', '/bang-gia', owner, {
      thayDoi: [
        { maSKU: 'SP000001', maDonVi: String(before?.maDonVi), giaBan: Number(before?.giaBan) + 1000 },
        { maSKU: 'SP999999', maDonVi: 'CAI', giaBan: 10_000 },
      ],
    })
    expect(res.statusCode).toBe(404)
    const after = await be.db.collection('San_pham').findOne({ maSKU: 'SP000001' })
    expect(after?.giaBan).toBe(before?.giaBan)
    expect(await be.db.collection('Lich_su_gia').countDocuments({ maSKU: 'SP000001' })).toBe(historyBefore)
  })

  it('hai người cùng tạo một thương hiệu cùng lúc → chỉ một bản ghi', async () => {
    const body = { tenThuongHieu: 'Nhãn Thử Đồng Thời', laNhanHangRieng: false }
    const results = await Promise.all([
      send('POST', '/thuong-hieu', owner, body),
      send('POST', '/thuong-hieu', owner, body),
      send('POST', '/thuong-hieu', owner, body),
    ])
    const codes = results.map((r) => r.statusCode).sort()
    expect(codes.filter((c) => c === 201)).toHaveLength(1)
    for (const c of codes.filter((x) => x !== 201)) expect([400, 409]).toContain(c)
    expect(
      await be.db.collection('Thuong_hieu').countDocuments({ tenThuongHieu: 'Nhãn Thử Đồng Thời' }),
    ).toBe(1)
    const doc = await be.db.collection('Thuong_hieu').findOne({ tenThuongHieu: 'Nhãn Thử Đồng Thời' })
    expect(doc?.ngayTao).toBeInstanceOf(Date)
  })

  it('nhiều thương hiệu khác tên tạo đồng thời → đều thành công (giao dịch xung đột được chạy lại)', async () => {
    const results = await Promise.all(
      ['Song Song A', 'Song Song B', 'Song Song C', 'Song Song D'].map((tenThuongHieu) =>
        send('POST', '/thuong-hieu', owner, { tenThuongHieu, laNhanHangRieng: true }),
      ),
    )
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201])
    expect(await be.db.collection('Thuong_hieu').countDocuments({ tenThuongHieu: /^Song Song / })).toBe(4)
  })

  it('sổ kho và nhật ký chỉ ghi thêm: đọc toàn bộ trong giao dịch bị chặn', async () => {
    await expect(transaction(['The_kho'], (tx) => tx.all('The_kho').length)).rejects.toThrow(/chỉ ghi thêm/)
    await expect(transaction(['Audit_log'], (tx) => tx.all('Audit_log').length)).rejects.toThrow(
      /chỉ ghi thêm/,
    )
  })

  it('validator của MongoDB là lớp chặn cuối: document sai kiểu bị từ chối, không ghi gì', async () => {
    const before = await be.db.collection('Thuong_hieu').countDocuments()
    await expect(
      transaction(['Thuong_hieu'], (tx) => {
        tx.put('Thuong_hieu', {
          _id: '65f000000000000000000001',
          maThuongHieu: 'TH_SAI_KIEU',
          tenThuongHieu: 'Sai kiểu',
          laNhanHangRieng: 'khong', // phải là bool
          dangKinhDoanh: true,
          ngayTao: new Date().toISOString(),
        } as never)
      }),
    ).rejects.toThrow()
    expect(await be.db.collection('Thuong_hieu').countDocuments()).toBe(before)
  })
})
