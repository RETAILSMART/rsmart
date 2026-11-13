import { describe, expect, it } from 'vitest'
import { ApiError, apiGet } from '../api/client.ts'
import type { CauHinh, CuaHang, ItemResponse, ListResponse, SanPhamListItem } from '../api/types.ts'

const list = (query: Record<string, string | number | undefined>) =>
  apiGet<ListResponse<SanPhamListItem>>('/san-pham', query)

describe('API giả lập — hợp đồng GET /api/v1/san-pham', () => {
  it('phân trang pageSize/currentItem, tổng 696 sản phẩm, sắp theo mã hàng', async () => {
    const p1 = await list({ pageSize: 20, currentItem: 0 })
    expect(p1.meta).toEqual({ total: 696, pageSize: 20, currentItem: 0 })
    expect(p1.data).toHaveLength(20)
    expect(p1.data[0]?.maSKU).toBe('SP000001')
    const last = await list({ pageSize: 20, currentItem: 680 })
    expect(last.data).toHaveLength(16)
    const codes = [...p1.data, ...last.data].map((x) => x.maSKU)
    expect([...codes].sort()).toEqual(codes)
  })

  it('mặc định pageSize = 20, currentItem = 0', async () => {
    const r = await list({})
    expect(r.meta).toEqual({ total: 696, pageSize: 20, currentItem: 0 })
  })

  it('không lộ giá vốn; kiểu dữ liệu đúng hợp đồng', async () => {
    const r = await list({ pageSize: 100, currentItem: 0 })
    for (const item of r.data) {
      expect(item).not.toHaveProperty('giaVonThamKhao')
      expect(Number.isInteger(item.giaBan)).toBe(true)
      expect(typeof item.soLuongTon).toBe('string')
      expect(item.hsdSomNhat === null || /^\d{4}-\d{2}-\d{2}$/.test(item.hsdSomNhat)).toBe(true)
    }
    const coca = (await list({ q: 'SP000580' })).data[0]
    expect(coca?.donViQuyDoi).toEqual([
      { maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 288000, maVach: '2010005800244', tenDonVi: 'Thùng' },
    ])
  })

  it('tìm kiếm không dấu theo tên, theo mã cũ và mã vạch', async () => {
    const bia = await list({ q: 'bia lon', pageSize: 100 })
    expect(bia.meta.total).toBe(6)
    expect(bia.data.every((x) => x.hanCheDoTuoi === 18)).toBe(true)
    const suaTuoi = await list({ q: 'sua tuoi', pageSize: 100 })
    expect(suaTuoi.data.length).toBeGreaterThan(0)
    expect(suaTuoi.data.every((x) => x.tenSanPham.toLowerCase().includes('sữa tươi'))).toBe(true)
    const sp201 = (await list({ q: 'SP_201' })).data[0]
    expect(sp201?.maSKU).toBe('SP000201')
    expect((await list({ q: sp201?.maVach ?? '' })).data.map((x) => x.maSKU)).toEqual(['SP000201'])
    expect((await list({ q: 'khongtontai' })).meta.total).toBe(0)
  })

  it('tham số sai → lỗi 400 có mã lỗi nghiệp vụ, không tự sửa', async () => {
    for (const bad of [{ pageSize: 101 }, { pageSize: 0 }, { pageSize: 'abc' }, { currentItem: -1 }]) {
      const err = await list(bad).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({ status: 400, code: 'THAM_SO_KHONG_HOP_LE' })
    }
  })

  it('cửa hàng & cấu hình', async () => {
    const store = await apiGet<ItemResponse<CuaHang>>('/cua-hang/hien-tai')
    expect(store.data).toMatchObject({ tenCuaHang: 'RSMart', diaChi: '120 Tôn Đức Thắng', hoatDong24h: true })
    const cfg = await apiGet<ItemResponse<CauHinh>>('/cau-hinh')
    expect(cfg.data.tonKho).toMatchObject({ soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 })
    expect(cfg.data.thue.phuongPhapKeKhai).toBe('HO_KINH_DOANH')
  })
})
