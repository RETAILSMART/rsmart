/**
 * B2 — thao tác kho ĐỒNG THỜI trên MongoDB (điều bản demo một luồng không thể hiện): nhiều người cùng xuất một lô, cùng
 * chốt một phiếu, kiểm kho chen giữa lúc xuất hủy… → không bao giờ âm kho, không ghi trùng, sổ kho liền mạch.
 * Cơ chế: mỗi thao tác là 1 giao dịch snapshot; hai giao dịch cùng sửa một document (lô, tồn, bộ đếm) → MongoDB báo
 * xung đột, giao dịch thua được chạy lại trên dữ liệu mới và kiểm lại quy tắc nghiệp vụ.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let owner: string
let kho: string

beforeAll(async () => {
  be = await startBackend('rsmart_test_b2_dong_thoi')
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
const xuatHuy = (maSKU: string, maLoHang: string, soLuong: string, hoanThanh = true) => ({
  lyDo: 'HONG',
  chiTiet: [{ maSKU, maLoHang, soLuongQuyDoi: soLuong }],
  ghiChu: null,
  hoanThanh,
})
const lotStock = async (maLoHang: string) =>
  String((await be.db.collection('Lo_hang').findOne({ maLoHang }))?.soLuongTon)

describe('Kho đồng thời', () => {
  it('hai người cùng xuất hủy một lô, tổng vượt tồn → đúng 1 người thành công, không âm kho', async () => {
    // LH202610_0001: 49 cái. Mỗi phiếu 30 → chỉ một phiếu được ghi
    const [a, b] = await Promise.all([
      send('POST', '/phieu-xuat-huy', owner, xuatHuy('SP000001', 'LH202610_0001', '30')),
      send('POST', '/phieu-xuat-huy', kho, xuatHuy('SP000001', 'LH202610_0001', '30')),
    ])
    const codes = [a.statusCode, b.statusCode].sort()
    expect(codes).toEqual([201, 400])
    // Giao dịch thua được MongoDB chạy lại trên dữ liệu mới → kiểm tra dòng thấy lô chỉ còn 19
    const loser = a.statusCode === 400 ? a : b
    expect(loser.json().error.details.truongLoi['chiTiet.0.soLuongQuyDoi']).toBe('Lô chỉ còn 19')
    expect(await lotStock('LH202610_0001')).toBe('19')
    expect(await be.db.collection('Phieu_xuat_huy').countDocuments({ trangThai: 'HOAN_THANH' })).toBe(1)
  })

  it('6 phiếu xuất hủy khác hàng cùng lúc → đều thành công, mã phiếu và số thứ tự sổ kho liền mạch, không trùng', async () => {
    const maxBefore = (await be.db.collection('The_kho').find().sort({ thuTu: -1 }).limit(1).next())
      ?.thuTu as number
    const lots = [
      ['SP000002', 'LH202610_0002'],
      ['SP000004', 'LH202610_0004'],
      ['SP000007', 'LH202610_0007'],
      ['SP000008', 'LH202610_0008'],
      ['SP000003', 'LH202610_0003'],
      ['SP000005', 'LH202610_0005'],
    ] as const
    const results = await Promise.all(
      lots.map(([sku, lot], i) =>
        send('POST', '/phieu-xuat-huy', i % 2 ? owner : kho, xuatHuy(sku, lot, '1')),
      ),
    )
    expect(results.map((r) => r.statusCode)).toEqual(lots.map(() => 201))
    const codes = results.map((r) => r.json().data.maPhieuXuatHuy as string).sort()
    expect(codes).toEqual(['XH000002', 'XH000003', 'XH000004', 'XH000005', 'XH000006', 'XH000007'])
    const entries = await be.db
      .collection('The_kho')
      .find({ thuTu: { $gt: maxBefore } })
      .sort({ thuTu: 1 })
      .toArray()
    expect(entries.map((e) => e.thuTu)).toEqual(lots.map((_, i) => maxBefore + i + 1))
  })

  it('hai người cùng chốt một phiếu tạm → chỉ ghi sổ kho một lần', async () => {
    const draft = await send('POST', '/phieu-xuat-huy', kho, xuatHuy('SP000004', 'LH202610_0004', '2', false))
    const ma = draft.json().data.maPhieuXuatHuy as string
    const before = await lotStock('LH202610_0004')
    const [a, b] = await Promise.all([
      send('PUT', `/phieu-xuat-huy/${ma}`, kho, xuatHuy('SP000004', 'LH202610_0004', '2')),
      send('PUT', `/phieu-xuat-huy/${ma}`, owner, xuatHuy('SP000004', 'LH202610_0004', '2')),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409])
    expect((a.statusCode === 409 ? a : b).json().error.code).toBe('PHIEU_DA_CHOT')
    expect(await be.db.collection('The_kho').countDocuments({ maChungTu: ma })).toBe(1)
    expect(Number(await lotStock('LH202610_0004'))).toBe(Number(before) - 2)
  })

  it('kiểm kho cân bằng chen giữa lúc xuất hủy cùng lô → sổ kho vẫn khớp, kết quả đúng với một thứ tự tuần tự', async () => {
    // LH202610_0007: tồn hiện tại sau test trước
    const before = Number(await lotStock('LH202610_0007'))
    const [kk, xh] = await Promise.all([
      send('POST', '/phieu-kiem-kho', owner, {
        chiTiet: [{ maSKU: 'SP000007', maLoHang: 'LH202610_0007', tonThucTe: '3' }],
        ghiChu: 'Đếm lại',
        canBang: true,
      }),
      send('POST', '/phieu-xuat-huy', kho, xuatHuy('SP000007', 'LH202610_0007', '1')),
    ])
    expect(kk.statusCode).toBe(201)
    const after = Number(await lotStock('LH202610_0007'))
    if (xh.statusCode === 201) {
      // Kiểm kho trước rồi xuất 1 → 2; hoặc xuất trước rồi kiểm kho đặt về 3
      expect([2, 3]).toContain(after)
    } else {
      expect(after).toBe(3)
    }
    expect(before).toBeGreaterThan(0)
  })

  it('sau mọi thao tác đồng thời: Ton_kho = Σ lô = Σ sổ kho, tồn sau giao dịch lũy kế đúng, thuTu duy nhất', async () => {
    await assertInvariants()
    await assertPurchaseInvariants()
  })
})
