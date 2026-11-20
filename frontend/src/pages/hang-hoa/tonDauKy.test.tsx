/** Tồn đầu kỳ — tải file đã điền, thấy lỗi từng dòng, sửa trên màn hình, ghi (chủ dự án chốt 18/11/2026). */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { xlsxFromRows } from '../../domain/bangTinh.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Tồn đầu kỳ', () => {
  it('tải file → lỗi dòng thiếu HSD → sửa → ghi phiếu', async () => {
    renderApp('/hang-hoa/ton-dau-ky')
    expect(await screen.findByText(/lô hàng mô phỏng/)).toBeInTheDocument() // bản demo còn tồn mô phỏng
    const bytes = xlsxFromRows([
      ['Mã hàng', 'Tên hàng', 'Đơn vị', 'Số lượng', 'Hạn sử dụng (dd/mm/yyyy)', 'Giá vốn (VND)'],
      ['SP000007', 'Bộ', null, 2, null, 240000],
      ['SP000001', 'Bánh', null, 6, null, null],
      ['SP000002', 'Không đếm', null, null, null, null],
    ])
    const file = new File([bytes as BlobPart], 'ton.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(input, file)
    expect(await screen.findByText('Hàng theo dõi hạn sử dụng — nhập HSD')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ghi tồn đầu kỳ' })).toBeDisabled()
    const hsd = screen.getByRole('textbox', { name: 'Hạn sử dụng dòng 2' })
    await userEvent.type(hsd, '31/12/2027')
    hsd.blur()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ghi tồn đầu kỳ' })).toBeEnabled())
    expect(screen.getAllByText(/mặc định:/).length).toBe(1)
    await userEvent.click(screen.getByRole('button', { name: 'Ghi tồn đầu kỳ' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ghi tồn đầu kỳ' }))
    expect(await screen.findByText(/Đã ghi phiếu PN\d+ \(2 lô\)/)).toBeInTheDocument()
    const lots = (await collection('Lo_hang')).filter((l) => l.loaiDuLieu === 'THAT')
    expect(lots.map((l) => l.maSKU).sort()).toEqual(['SP000001', 'SP000007'])
  })
})
