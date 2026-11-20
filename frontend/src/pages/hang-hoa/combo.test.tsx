/**
 * Hàng combo trên giao diện (DMC-27): chi tiết hiện thành phần + số bộ ghép được; form sửa combo (loại hàng cố định,
 * đổi định mức thành phần); POS quét combo → dòng ghi thành phần, không đổi lô tay → thanh toán trừ kho thành phần.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiSend } from '../../api/client.ts'
import type { ItemResponse, SanPhamChiTiet } from '../../api/types.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp } from '../../test/render.tsx'
import { resetOfflineQueues } from '../pos/offline.ts'
import { posCatalog } from '../pos/useOffline.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  resetOfflineQueues()
  posCatalog.reset()
})

const taoCombo = async () =>
  (
    await apiSend<ItemResponse<SanPhamChiTiet>>('POST', '/san-pham', {
      tenSanPham: 'Combo 2 trà bí đao + 1 bánh',
      maVach: null,
      maVachPhu: [],
      maPLU: null,
      maDanhMuc: 'DM_SNACK',
      maThuongHieu: null,
      maDonVi: 'BO_SP',
      donViQuyDoi: [],
      giaBan: 45_000,
      giaVonThamKhao: 0,
      quyCach: null,
      theoDoiHanSuDung: false,
      deHong: false,
      dieuKienBaoQuan: 'THUONG',
      soNgayCanhBaoHSD: null,
      thueSuatGTGT: null,
      moTa: null,
      dangKinhDoanh: true,
      mucTonToiThieu: null,
      mucTonToiDa: null,
      thanhPhanCombo: [
        { maSKU: 'SP000351', soLuong: '2' },
        { maSKU: 'SP000001', soLuong: '1' },
      ],
    })
  ).data

describe('Combo — hàng hóa', () => {
  it('chi tiết hiện thành phần + có thể bán; sửa định mức thành phần trên form', async () => {
    const c = await taoCombo()
    const user = userEvent.setup()
    renderApp(`/hang-hoa/${c.maSKU}`)
    const tp = await screen.findByLabelText('Thành phần combo')
    expect(tp).toHaveTextContent('Trà bí đao')
    expect(tp).toHaveTextContent('Bánh La Gustosa')
    expect(tp).toHaveTextContent('số bộ ghép được')

    await user.click(await screen.findByRole('button', { name: /Sửa/ }))
    const drawer = await screen.findByRole('dialog')
    await waitFor(() => expect(drawer).toHaveTextContent('Combo'))
    expect(within(drawer).queryByText('Đơn vị quy đổi (thùng, lốc…)')).not.toBeInTheDocument()
    const qty = within(drawer).getByLabelText(/Số lượng Trà bí đao.* trong combo/)
    await user.clear(qty)
    await user.type(qty, '3')
    await user.click(within(drawer).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText(`Đã lưu ${c.maSKU}`)).toBeInTheDocument()
    const rec = (await collection('San_pham')).find((s) => s.maSKU === c.maSKU)
    expect(rec?.thanhPhanCombo).toEqual([
      { maSKU: 'SP000351', soLuong: '3' },
      { maSKU: 'SP000001', soLuong: '1' },
    ])
  })
})

describe('Combo — POS', () => {
  it('quét combo → dòng ghi thành phần, không có "Đổi lô"; thanh toán trừ kho thành phần', async () => {
    const c = await taoCombo()
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null })
    const user = userEvent.setup()
    renderApp('/ban-hang')
    const box = await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await user.type(box, `${c.maVach}{Enter}`)
    const tp = await screen.findByLabelText(`Thành phần ${c.tenSanPham}`)
    expect(tp).toHaveTextContent('2 Lon Trà bí đao')
    expect(screen.queryByRole('button', { name: /Đổi lô/ })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Khách cần trả')).toHaveTextContent('45.000'))
    await user.click(screen.getByRole('button', { name: 'Thanh toán (F9)' }))
    await user.click(await screen.findByRole('button', { name: /Hoàn tất thanh toán/ }))
    await waitFor(async () => expect(await collection('Hoa_don')).toHaveLength(1))
    const [hd] = await collection('Hoa_don')
    expect(hd?.chiTiet[0]?.thanhPhan?.map((p) => [p.maSKU, p.soLuongQuyDoi])).toEqual([
      ['SP000351', '2'],
      ['SP000001', '1'],
    ])
  })
})
