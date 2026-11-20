/** Mã vạch & giá từ file — tải file → thấy lỗi đúng hàng Excel, nút Ghi khóa → sửa file, tải lại → ghi. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { gs1CheckDigit } from '../../domain/barcode.ts'
import { xlsxFromRows } from '../../domain/bangTinh.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

const ma = '893456700011' + gs1CheckDigit('893456700011')
const file = (rows: Array<Array<string | number | null>>) =>
  new File(
    [xlsxFromRows([['Mã hàng', 'Đơn vị', 'Mã vạch thật (quét)', 'Giá bán (VND)'], ...rows]) as BlobPart],
    'mv.xlsx',
    {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  )

describe('Mã vạch & giá từ file', () => {
  it('lỗi theo hàng Excel → sửa file, tải lại → ghi; mã thật vào mã vạch phụ', async () => {
    renderApp('/hang-hoa/ma-vach-gia')
    await screen.findByRole('button', { name: /Chọn file/ })
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(
      input,
      file([
        ['SP000001', null, ma, null],
        ['SP000002', null, '123', null],
      ]),
    )
    expect(await screen.findByText(/"123" không phải mã vạch hợp lệ/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ghi' })).toBeDisabled()
    const rowLoi = screen.getByText(/"123" không phải/).closest('tr') as HTMLElement
    expect(within(rowLoi).getByText('3')).toBeInTheDocument() // hàng 3 trong Excel

    // antd dựng lại ô chọn file sau mỗi lần chọn → lấy lại; cùng tên file (sửa trong Excel rồi chọn lại) vẫn phải nhận
    const input2 = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(input2, file([['SP000001', null, ma, null]]))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ghi' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Ghi' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ghi' }))
    expect(await screen.findByText(/Đã ghi 1 mặt hàng: 1 mã vạch/)).toBeInTheDocument()
    expect((await collection('San_pham')).find((s) => s.maSKU === 'SP000001')?.maVachPhu).toEqual([ma])
  })
})
