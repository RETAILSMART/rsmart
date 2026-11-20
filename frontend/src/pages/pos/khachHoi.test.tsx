/**
 * Khách hỏi mà hết hàng trên giao diện (chủ dự án chốt 18/11/2026): quét hàng hết → POS nhắc F7, F7 điền sẵn mặt hàng,
 * ghi số lượng khách cần bằng Enter; nút trên POS ghi hàng chưa kinh doanh; báo cáo riêng và ô trên Tổng quan.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../../api/client.ts'
import type { ListResponse, SanPhamListItem } from '../../api/types.ts'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp, tableRows } from '../../test/render.tsx'
import { resetOfflineQueues } from './offline.ts'
import { posCatalog } from './useOffline.ts'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  resetOfflineQueues()
  posCatalog.reset()
})

const khachHoiDialog = async () => {
  const d = await screen.findByRole('dialog')
  expect(d).toHaveTextContent('Khách hỏi mà hết hàng (F7)')
  return d
}

const hangHet = async () =>
  (
    await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
      tonKho: 'HET_HANG',
      dangKinhDoanh: true,
      pageSize: 1,
      currentItem: 0,
    })
  ).data[0] as SanPhamListItem

describe('POS — khách hỏi mà hết hàng', () => {
  it('quét hàng hết → nhắc F7; F7 điền sẵn mặt hàng, Enter ghi; nút ghi hàng chưa kinh doanh', async () => {
    const sp = await hangHet()
    expect(sp.soLuongCoTheBan).toBe('0')
    const user = userEvent.setup()
    renderApp('/ban-hang')
    await user.type(await screen.findByLabelText('Tiền đầu ca'), '0')
    await user.click(screen.getByRole('button', { name: 'Mở ca' }))
    const box = await screen.findByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await user.type(box, `${sp.maSKU}{Enter}`)
    expect(await screen.findByText(/đã hết hàng — khách không mua được thì bấm F7/)).toBeInTheDocument()

    await user.keyboard('{F7}')
    const dialog = await khachHoiDialog()
    expect(within(dialog).getByText(sp.tenSanPham)).toBeInTheDocument()
    expect(within(dialog).getByText('Hết hàng')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Số lượng khách cần'), '2{Enter}')
    expect(await screen.findByText(`Đã ghi khách hỏi: ${sp.tenSanPham}`)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await collection('Nhu_cau_bi_mat')).toEqual([
      expect.objectContaining({
        maSKU: sp.maSKU,
        soLuongUocTinh: '2',
        moTaHangHoa: null,
        maNguoiDung: 'ND001',
      }),
    ])

    // Hàng cửa hàng chưa bán: gõ mô tả, chọn dòng "Hàng chưa kinh doanh"
    await user.click(screen.getByRole('button', { name: 'Khách hỏi mà hết hàng (F7)' }))
    const d2 = await khachHoiDialog()
    await user.type(within(d2).getByRole('combobox', { name: 'Hàng khách hỏi' }), 'pin AAA Panasonic')
    await user.click(await screen.findByText('Hàng chưa kinh doanh: “pin AAA Panasonic”'))
    expect(within(d2).getByText('Hàng cửa hàng chưa kinh doanh')).toBeInTheDocument()
    await user.click(within(d2).getByRole('button', { name: 'Ghi lại (Enter)' }))
    expect(await screen.findByText('Đã ghi khách hỏi: pin AAA Panasonic')).toBeInTheDocument()
    expect((await collection('Nhu_cau_bi_mat')).map((d) => d.moTaHangHoa)).toContain('pin AAA Panasonic')
  })

  it('báo cáo "Khách hỏi mà hết hàng" và ô trên Tổng quan', async () => {
    const sp = await hangHet()
    const ghi = (body: object) =>
      apiSend('POST', '/nhu-cau-bi-mat', { maSKU: null, moTaHangHoa: null, soLuongUocTinh: null, ...body })
    await ghi({ maSKU: sp.maSKU, soLuongUocTinh: '4' })
    await ghi({ moTaHangHoa: 'Sữa hạt óc chó' })

    const view = renderApp('/bao-cao/khach-hoi-het-hang')
    expect(await screen.findByRole('heading', { name: 'Khách hỏi mà hết hàng' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: sp.tenSanPham })).toBeInTheDocument()
    expect(screen.getByText('Sữa hạt óc chó')).toBeInTheDocument()
    expect(within(screen.getByRole('status', { name: 'Tổng hợp' })).getByText('2')).toBeInTheDocument()
    expect(tableRows().length).toBeGreaterThanOrEqual(4) // mặt hàng + chưa kinh doanh + 2 lần ghi
    view.unmount()

    renderApp('/')
    expect(await screen.findByText('Khách hỏi mà hết hàng hôm nay')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '2 lần' })).toHaveAttribute('href', '/bao-cao/khach-hoi-het-hang')
    expect(screen.getByText(/Sữa hạt óc chó \(chưa bán\)/)).toBeInTheDocument()
  })
})
