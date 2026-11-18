/**
 * Khách hỏi mà hết hàng (chủ dự án chốt 18/11/2026): ghi 3 trường hợp (hết, không đủ, chưa kinh doanh), kiểm dữ liệu,
 * gắn ca đang mở, chống bấm lặp 60 giây, quyền (thủ kho không ghi được), báo cáo theo khoảng ngày, ô Tổng quan.
 * Mọi document ghi được kiểm theo database/schema (test/schemaValidator.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { BaoCaoKhachHoi, CaLamViec, ItemResponse, NhuCauBiMat, TongQuan } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { addDays } from '../domain/date.ts'
import { serverToday } from './handlers/http.ts'
import { collection } from './db.ts'

afterEach(() => {
  vi.useRealTimers()
  resetDemoSession()
})

const ghi = (body: { maSKU?: string | null; moTaHangHoa?: string | null; soLuongUocTinh?: string | null }) =>
  apiSend<ItemResponse<NhuCauBiMat>>('POST', '/nhu-cau-bi-mat', {
    maSKU: null,
    moTaHangHoa: null,
    soLuongUocTinh: null,
    ...body,
  }).then((r) => r.data)

const loi = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error('phải lỗi')
}

describe('Khách hỏi mà hết hàng — ghi từ POS', () => {
  it('mặt hàng đang có (hết / không đủ) và hàng chưa kinh doanh; gắn ca đang mở của thu ngân', async () => {
    setDemoVaiTro('THU_NGAN')
    const ca = (
      await apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    ).data
    const a = await ghi({ maSKU: 'SP000001', soLuongUocTinh: '3' })
    expect(a).toMatchObject({
      maSKU: 'SP000001',
      tenDonVi: 'Gói',
      moTaHangHoa: null,
      soLuongUocTinh: '3',
      maNguoiDung: 'ND003',
      maCa: ca.maCa,
      ngayNghiepVu: serverToday(),
      trung: false,
    })
    expect(a.tenSanPham).toBeTruthy()
    const b = await ghi({ moTaHangHoa: '  pin   AAA  Panasonic ' })
    expect(b).toMatchObject({
      maSKU: null,
      tenSanPham: null,
      moTaHangHoa: 'pin AAA Panasonic',
      soLuongUocTinh: null,
    })
    const docs = await collection('Nhu_cau_bi_mat')
    expect(docs.map((d) => d.maSKU ?? d.moTaHangHoa).sort()).toEqual(['SP000001', 'pin AAA Panasonic'])
  })

  it('kiểm dữ liệu: phải chọn đúng một (mặt hàng / mô tả), mã lạ, số lẻ với đơn vị rời, số ≤ 0, mô tả quá ngắn', async () => {
    expect((await loi(ghi({}))).fieldErrors).toHaveProperty('maSKU')
    expect((await loi(ghi({ maSKU: 'SP000001', moTaHangHoa: 'bia' }))).code).toBe('DU_LIEU_KHONG_HOP_LE')
    expect((await loi(ghi({ maSKU: 'SP999999' }))).message).toContain('Không có mặt hàng')
    expect(
      (await loi(ghi({ maSKU: 'SP000001', soLuongUocTinh: '1.5' }))).fieldErrors.soLuongUocTinh,
    ).toContain('số nguyên')
    expect((await loi(ghi({ maSKU: 'SP000001', soLuongUocTinh: '0' }))).fieldErrors).toHaveProperty(
      'soLuongUocTinh',
    )
    expect((await loi(ghi({ moTaHangHoa: ' x ' }))).fieldErrors).toHaveProperty('moTaHangHoa')
    expect((await loi(ghi({ maSKU: 'SP_001' }))).status).toBe(400)
    expect(await collection('Nhu_cau_bi_mat')).toHaveLength(0)
  })

  it('bấm lặp trong 60 giây → trả lại lần trước, không đếm hai lần; qua 60 giây → ghi lần mới', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() })
    const a = await ghi({ maSKU: 'SP000007' })
    const b = await ghi({ maSKU: 'SP000007', soLuongUocTinh: '2' })
    expect(b).toMatchObject({ id: a.id, trung: true })
    const c = await ghi({ moTaHangHoa: 'Pin AAA' })
    expect((await ghi({ moTaHangHoa: 'pin  aaa' })).id).toBe(c.id) // cùng mô tả, khác hoa / khoảng trắng
    vi.setSystemTime(Date.now() + 61_000)
    expect((await ghi({ maSKU: 'SP000007' })).trung).toBe(false)
    expect(await collection('Nhu_cau_bi_mat')).toHaveLength(3)
  })

  it('quyền: thủ kho không ghi được (không bán hàng); không có ca thì maCa = null', async () => {
    setDemoVaiTro('THU_KHO')
    expect((await loi(ghi({ maSKU: 'SP000001' }))).status).toBe(403)
    setDemoVaiTro('QUAN_LY')
    expect((await ghi({ maSKU: 'SP000001' })).maCa).toBeNull()
  })
})

describe('Khách hỏi mà hết hàng — báo cáo và Tổng quan', () => {
  it('gom theo mặt hàng (số lần, số ngày, tổng khách cần, có thể bán), hàng chưa kinh doanh, lần ghi gần đây', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() })
    await ghi({ maSKU: 'SP000001', soLuongUocTinh: '3' })
    vi.setSystemTime(Date.now() + 120_000)
    await ghi({ maSKU: 'SP000001', soLuongUocTinh: '2' })
    vi.setSystemTime(Date.now() + 120_000)
    await ghi({ maSKU: 'SP000001' })
    await ghi({ maSKU: 'SP000007' })
    await ghi({ moTaHangHoa: 'Pin AAA' })
    setDemoVaiTro('QUAN_LY')
    await ghi({ moTaHangHoa: 'pin aaa' }) // người khác ghi cùng mô tả → cùng một dòng
    const today = serverToday()
    const r = (
      await apiGet<ItemResponse<BaoCaoKhachHoi>>('/bao-cao/khach-hoi-het-hang', {
        tuNgay: addDays(today, -6),
        denNgay: today,
      })
    ).data
    expect(r.tongLan).toBe(6)
    expect(r.theoMatHang[0]).toMatchObject({ maSKU: 'SP000001', soLan: 3, soNgay: 1, soLuongUocTinh: '5' })
    expect(r.theoMatHang[0]?.soLuongCoTheBan).toMatch(/^\d/)
    expect(r.theoMatHang[1]).toMatchObject({ maSKU: 'SP000007', soLan: 1, soLuongUocTinh: '0' })
    expect(r.hangChuaKinhDoanh).toEqual([expect.objectContaining({ moTa: 'pin aaa', soLan: 2 })])
    expect(r.ganDay).toHaveLength(6)
    expect(r.ganDay[0]?.tenNguoiDung).toBeTruthy()

    const truoc = (
      await apiGet<ItemResponse<BaoCaoKhachHoi>>('/bao-cao/khach-hoi-het-hang', {
        tuNgay: addDays(today, -30),
        denNgay: addDays(today, -1),
      })
    ).data
    expect(truoc.tongLan).toBe(0)

    const tq = (await apiGet<ItemResponse<TongQuan>>('/bao-cao/tong-quan')).data.khachHoiHetHang
    expect(tq.homNay).toBe(6)
    expect(tq.top[0]).toMatchObject({ maSKU: 'SP000001', soLan: 3 })
    expect(tq.top).toContainEqual({ maSKU: null, ten: 'pin aaa', soLan: 2 })
  })

  it('tham số sai → 400; thu ngân không xem được báo cáo', async () => {
    expect(
      (await loi(apiGet('/bao-cao/khach-hoi-het-hang', { tuNgay: '2026-11-10', denNgay: '2026-11-01' })))
        .status,
    ).toBe(400)
    setDemoVaiTro('THU_NGAN')
    expect((await loi(apiGet('/bao-cao/khach-hoi-het-hang'))).status).toBe(403)
  })
})
