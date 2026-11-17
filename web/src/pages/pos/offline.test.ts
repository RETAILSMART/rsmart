import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet } from '../../api/client.ts'
import type { HoaDon, HoaDonBody, ListResponse, SanPhamListItem } from '../../api/types.ts'
import {
  CANH_BAO_SO_HOA_DON,
  type OfflineSnapshot,
  isNetworkError,
  offlineQueue,
  offlineWarnings,
  resetOfflineQueues,
  searchCatalog,
} from './offline.ts'

afterEach(() => {
  window.localStorage.clear()
  resetOfflineQueues()
})

const body = (key: string, soTien = 22_000): HoaDonBody => ({
  idempotencyKey: key,
  maKhachHang: null,
  chiTiet: [{ maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '1', donGia: soTien, giamGiaDong: 0, lo: null }],
  giamGiaHoaDon: 0,
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien, maGiaoDich: null }],
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
})
const T0 = '2026-11-13T01:00:00.000Z'
const now = () => '2026-11-13T02:00:00.000Z'
let hdSeq = 0
const ok = (b: HoaDonBody) =>
  Promise.resolve({
    maHoaDon: `HD${String(++hdSeq).padStart(6, '0')}`,
    tongThanhToan: b.thanhToan[0]?.soTien ?? 0,
    canhBao: b.idempotencyKey === 'k-thieu' ? ['Mì: thiếu 1 — đã tự ghi phiếu kiểm kho KK000001'] : undefined,
  } as HoaDon)

describe('Hàng đợi hóa đơn offline', () => {
  it('mã tạm tăng dần, gắn banOffline + thoiDiemBan; lưu xuống máy và đọc lại sau khi tải lại trang', () => {
    const q = offlineQueue('ND003')
    const a = q.enqueue(body('k1'), 22_000, T0)
    const b = q.enqueue(body('k2'), 44_000, T0)
    expect([a.maTam, b.maTam]).toEqual(['TAM0001', 'TAM0002'])
    expect(a.body).toMatchObject({ banOffline: true, thoiDiemBan: T0, idempotencyKey: 'k1' })
    expect(q.enqueue(body('k1'), 22_000, T0).maTam).toBe('TAM0001') // cùng tab → không nhân đôi
    expect(q.getSnapshot().mangOn).toBe(false)

    resetOfflineQueues() // "tải lại trang"
    const again = offlineQueue('ND003')
    expect(again.getSnapshot().hangDoi.map((h) => h.maTam)).toEqual(['TAM0001', 'TAM0002'])
    expect(again.enqueue(body('k3'), 1_000, T0).maTam).toBe('TAM0003')
    expect(offlineQueue('ND004').getSnapshot().hangDoi).toEqual([]) // hàng đợi theo người dùng
  })

  it('gửi lần lượt; lỗi mạng → dừng, giữ nguyên; lỗi nghiệp vụ → cần xử lý, gửi tiếp hóa đơn sau', async () => {
    const q = offlineQueue('ND003')
    q.enqueue(body('k-gia'), 22_000, T0)
    q.enqueue(body('k-thieu'), 22_000, T0)
    q.enqueue(body('k3'), 22_000, T0)

    const down = await q.sync(() => Promise.reject(new TypeError('Failed to fetch')), now)
    expect(down).toEqual([])
    expect(q.getSnapshot().hangDoi).toHaveLength(3)
    expect(q.getSnapshot().mangOn).toBe(false)

    const sent = await q.sync((b) => {
      if (b.idempotencyKey === 'k-gia')
        return Promise.reject(new ApiError(409, 'GIA_KHONG_KHOP_LUC_BAN', 'Giá không khớp giá lúc bán'))
      return ok(b)
    }, now)
    expect(sent.map((s) => [s.maTam, s.maHoaDon])).toEqual([
      ['TAM0002', 'HD000001'],
      ['TAM0003', 'HD000002'],
    ])
    expect(sent[0]?.canhBao).toEqual(['Mì: thiếu 1 — đã tự ghi phiếu kiểm kho KK000001'])
    const s = q.getSnapshot()
    expect(s.mangOn).toBe(true)
    expect(s.hangDoi).toEqual([
      expect.objectContaining({
        maTam: 'TAM0001',
        trangThai: 'CAN_XU_LY',
        loi: { code: 'GIA_KHONG_KHOP_LUC_BAN', message: 'Giá không khớp giá lúc bán' },
      }),
    ])
    expect(s.daGui.map((d) => d.maHoaDon)).toEqual(['HD000002', 'HD000001'])

    // Hóa đơn cần xử lý không tự gửi lại; Gửi lại → chờ gửi; Bỏ chỉ áp cho hóa đơn cần xử lý
    expect(await q.sync(ok, now)).toEqual([])
    q.retry('TAM0001')
    expect(q.getSnapshot().hangDoi[0]?.trangThai).toBe('CHO_GUI')
    q.discard('TAM0001')
    expect(q.getSnapshot().hangDoi).toHaveLength(1)
    await q.sync(() => Promise.reject(new ApiError(409, 'TON_KHO_KHONG_DU', 'Không còn lô')), now)
    q.discard('TAM0001')
    expect(q.getSnapshot().hangDoi).toEqual([])
  })

  it('hết phiên đăng nhập / proxy không tới máy chủ → không đánh dấu cần xử lý', async () => {
    const q = offlineQueue('ND003')
    q.enqueue(body('k1'), 22_000, T0)
    await q.sync(() => Promise.reject(new ApiError(401, 'CHUA_DANG_NHAP', 'Hết phiên')), now)
    expect(q.getSnapshot().hangDoi[0]?.trangThai).toBe('CHO_GUI')
    await q.sync(() => Promise.reject(new ApiError(504, 'LOI_KHONG_XAC_DINH', 'Lỗi máy chủ (504)')), now)
    expect(q.getSnapshot()).toMatchObject({ mangOn: false, hangDoi: [{ trangThai: 'CHO_GUI' }] })
  })

  it('phân biệt lỗi mạng với lỗi máy chủ', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError(new ApiError(502, 'LOI_KHONG_XAC_DINH', 'x'))).toBe(true)
    expect(isNetworkError(new ApiError(503, 'MAY_CHU_BAN', 'x'))).toBe(false) // máy chủ RSMart trả lỗi có mã
    expect(isNetworkError(new ApiError(500, 'LOI_KHONG_XAC_DINH', 'x'))).toBe(false)
    expect(isNetworkError(new Error('khác'))).toBe(false)
  })

  it('cảnh báo phạm vi 1 ca: hóa đơn cũ ≥ 8 giờ, quá 300 hóa đơn, không lưu được xuống máy', () => {
    const base: OfflineSnapshot = { hangDoi: [], daGui: [], mangOn: false, luuLoi: false, dangGui: false }
    expect(offlineWarnings(base, now())).toEqual([])
    const q = offlineQueue('ND003')
    q.enqueue(body('k1'), 22_000, T0)
    const one = q.getSnapshot()
    expect(offlineWarnings(one, '2026-11-13T08:59:00.000Z')).toEqual([])
    expect(offlineWarnings(one, '2026-11-13T09:00:00.000Z')[0]?.message).toMatch(/đã 8 giờ chưa gửi/)
    const many = { ...one, hangDoi: Array.from({ length: CANH_BAO_SO_HOA_DON + 1 }, () => one.hangDoi[0]!) }
    expect(offlineWarnings(many, now())[0]?.message).toMatch(/301 hóa đơn chưa gửi/)
    expect(offlineWarnings({ ...base, luuLoi: true }, now())[0]).toMatchObject({ type: 'error' })
  })
})

describe('Tìm hàng trên danh mục tải về máy', () => {
  it('cho cùng kết quả với máy chủ (tên không dấu, mã hàng, mã vạch)', async () => {
    const all: SanPhamListItem[] = []
    for (let currentItem = 0; ; currentItem += 100) {
      const r = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
        pageSize: 100,
        currentItem,
        dangKinhDoanh: true,
      })
      all.push(...r.data)
      if (all.length >= r.meta.total) break
    }
    const sp1 = all.find((s) => s.maSKU === 'SP000001')!
    for (const q of ['bia lon', 'sua tuoi', 'SP000580', sp1.maVach, 'mi goi']) {
      const server = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
        q,
        pageSize: 100,
        currentItem: 0,
        dangKinhDoanh: true,
      })
      expect(
        searchCatalog(all, q, 100).map((s) => s.maSKU),
        q,
      ).toEqual(server.data.map((s) => s.maSKU))
    }
    expect(searchCatalog(all, '   ')).toEqual([])
  })
})
