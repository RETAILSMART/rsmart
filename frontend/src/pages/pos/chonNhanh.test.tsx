/**
 * POS không có máy quét mã vạch (chủ dự án chốt 19/11/2026): lưới chọn hàng nhanh (hay bán theo sổ kho / dự báo AI,
 * ghim trên máy, theo nhóm hàng) và tìm bằng chữ cái đầu ("sttt" → Sữa tươi tiệt trùng) — máy chủ và danh mục trên máy
 * cho cùng kết quả.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../../api/client.ts'
import type { ItemResponse, ListResponse, PosHangHayBan, SanPhamListItem } from '../../api/types.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { initialsOf, sanPhamMatch } from '../../domain/text.ts'
import { renderApp } from '../../test/render.tsx'
import { resetOfflineQueues, searchCatalog } from './offline.ts'
import { posCatalog } from './useOffline.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  resetOfflineQueues()
  posCatalog.reset()
})

const list = async (q: string) =>
  (
    await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
      q,
      dangKinhDoanh: true,
      pageSize: 100,
      currentItem: 0,
    })
  ).data

async function banMot(maSKU: string, soLuong: string, key: string) {
  const sp = (await list(maSKU))[0]!
  await apiSend('POST', '/hoa-don', {
    idempotencyKey: key,
    maKhachHang: null,
    chiTiet: [{ maSKU, maDonVi: sp.donVi.maDonVi, soLuong, donGia: sp.giaBan, giamGiaDong: 0, lo: null }],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: sp.giaBan * Number(soLuong), maGiaoDich: null }],
    tienKhachDua: null,
    xacNhanDoTuoi: false,
    ghiChu: null,
  })
}

describe('Tìm hàng bằng chữ cái đầu', () => {
  it('chữ cái đầu của tên, mức khớp', () => {
    expect(initialsOf('Sữa tươi tiệt trùng Vinamilk 180ml')).toBe('stttv1')
    const sp = {
      tenSanPham: 'Sữa tươi tiệt trùng Vinamilk 180ml',
      maSKU: 'SP000001',
      maVach: '2000000000017',
      maSKUCu: [],
      maVachPhu: [],
      maPLU: null,
      donViQuyDoi: [],
    }
    expect(sanPhamMatch(sp, 'sua tuoi')).toBe(2)
    expect(sanPhamMatch(sp, 'sttt')).toBe(1)
    expect(sanPhamMatch(sp, 'TTV')).toBe(1)
    expect(sanPhamMatch(sp, 'tx')).toBe(0)
    expect(sanPhamMatch(sp, 'sttt 180')).toBe(0) // nhiều từ: chỉ khớp theo từ
    expect(sanPhamMatch(sp, 'xyz')).toBe(0)
  })

  it('máy chủ và danh mục trên máy cùng kết quả; khớp đủ từ xếp trước gõ tắt', async () => {
    const all = await list('')
    const target = all.find((x) => initialsOf(x.tenSanPham).length >= 4)!
    const abbr = initialsOf(target.tenSanPham).slice(0, 4).replace(/[0-9]/g, '')
    const server = await list(abbr)
    expect(server.map((x) => x.maSKU)).toContain(target.maSKU)
    expect(searchCatalog(all, abbr, 100).map((x) => x.maSKU)).toEqual(server.map((x) => x.maSKU))
    const ranks = server.map((x) => sanPhamMatch(x, abbr))
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks)
  })
})

describe('Hàng hay bán (lưới chọn nhanh)', () => {
  it('chưa bán → gợi ý theo dự báo AI; có bán → hàng bán nhiều xếp đầu', async () => {
    let d = (await apiGet<ItemResponse<PosHangHayBan>>('/pos/hang-hay-ban')).data
    expect(d.nguon).toBe('DU_BAO')
    expect(d.maSKU.length).toBeGreaterThan(0)
    const coHang = (await list('')).filter((x) => Number(x.soLuongCoTheBan) >= 5 && x.loaiHang === 'HANG_HOA')
    const [a, b] = [coHang[3]!, coHang[7]!]
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    await banMot(a.maSKU, '1', 'hay-ban-test-00000001')
    await banMot(b.maSKU, '3', 'hay-ban-test-00000002')
    d = (await apiGet<ItemResponse<PosHangHayBan>>('/pos/hang-hay-ban')).data
    expect(d.nguon).toBe('HOA_DON')
    expect(d.maSKU.slice(0, 2)).toEqual([b.maSKU, a.maSKU])
    expect(new Set(d.maSKU).size).toBe(d.maSKU.length)
  })

  it('POS: bấm ô hàng thêm vào hóa đơn; ghim nhớ trên máy; chọn theo nhóm hàng', async () => {
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.type(await screen.findByLabelText('Tiền đầu ca'), '0')
    await user.click(screen.getByRole('button', { name: 'Mở ca' }))
    const grid = await screen.findByRole('list', { name: 'Chọn nhanh hàng hóa' })
    const first = (await within(grid).findAllByRole('button', { name: /^Thêm / }))[0]!
    const ten = first.getAttribute('aria-label')!.replace(/^Thêm /, '')
    await user.click(first)
    await waitFor(() => expect(screen.getByRole('tab', { name: /Hóa đơn 1 \(1\)/ })).toBeInTheDocument())

    await user.click(within(grid).getByRole('button', { name: `Ghim ${ten}` }))
    expect(JSON.parse(window.localStorage.getItem('rsmart.pos.ghim') ?? '[]')).toHaveLength(1)
    await user.click(screen.getByText(/^Đã ghim/))
    const pinned = await screen.findByRole('list', { name: 'Chọn nhanh hàng hóa' })
    expect(within(pinned).getAllByRole('listitem')).toHaveLength(1)

    await user.click(screen.getByText('Văn phòng phẩm'))
    const vpp = await screen.findByRole('list', { name: 'Chọn nhanh hàng hóa' })
    expect(within(vpp).getAllByRole('listitem').length).toBeGreaterThan(3)
  })
})
