/** In tem mã vạch (P0 — chủ dự án chốt 18/11/2026): chọn hàng ở Danh sách hàng hóa → đơn vị / số tem → vùng in đúng tem. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { internalUnitBarcode } from '../../domain/barcode.ts'
import { renderApp, tableRows } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('In tem mã vạch', () => {
  it('chọn 2 hàng → đổi đơn vị sang thùng, 3 tem → vùng in đủ tem, đúng mã vạch / giá; khổ tem nhớ trên máy', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    renderApp('/hang-hoa?q=SP000580')
    await waitFor(() => expect(tableRows()).toHaveLength(1))
    expect(screen.getByRole('button', { name: /In tem/ })).toBeDisabled()
    await userEvent.click(within(tableRows()[0] as HTMLElement).getByRole('checkbox'))
    // tìm hàng khác — lựa chọn cũ vẫn giữ
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Tìm hàng hóa' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm hàng hóa' }), 'SP000001{Enter}')
    await waitFor(() => expect(tableRows()).toHaveLength(1))
    await userEvent.click(within(tableRows()[0] as HTMLElement).getByRole('checkbox'))
    await userEvent.click(screen.getByRole('button', { name: /In tem \(2\)/ }))

    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Đơn vị tem SP000580' }))
    await userEvent.click(await screen.findByTitle('Thùng'))
    const so = within(dialog).getByRole('spinbutton', { name: 'Số tem SP000580' })
    await userEvent.clear(so)
    await userEvent.type(so, '3')
    await waitFor(() => expect(document.querySelectorAll('.rs-tem-in .rs-tem')).toHaveLength(4))
    const ma = [...document.querySelectorAll('.rs-tem-in svg')].map((x) => x.getAttribute('aria-label'))
    expect(ma.filter((x) => x === `Mã vạch ${internalUnitBarcode('SP000580', 24)}`)).toHaveLength(3)
    expect(document.querySelector('.rs-tem-in')?.textContent).toContain('/ Thùng')

    await userEvent.click(within(dialog).getByTitle('35×22 mm'))
    expect(document.querySelector('.rs-tem-in style')?.textContent).toContain('size: 35mm 22mm')
    expect(window.localStorage.getItem('rsmart.inTem.khoTem')).toBe('"35x22"')
    await userEvent.click(within(dialog).getByRole('button', { name: /In 4 tem/ }))
    expect(print).toHaveBeenCalledOnce()
    // Khi in chỉ còn vùng tem trong bố cục; giảm số tem không làm mất trạng thái đó; đóng hộp → bỏ
    expect(document.body.classList.contains('rs-dang-in-tem')).toBe(true)
    await userEvent.clear(so)
    await userEvent.type(so, '1')
    await waitFor(() => expect(document.querySelectorAll('.rs-tem-in .rs-tem')).toHaveLength(2))
    expect(document.body.classList.contains('rs-dang-in-tem')).toBe(true)
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Đóng' }).at(-1) as HTMLElement)
    await waitFor(() => expect(document.body.classList.contains('rs-dang-in-tem')).toBe(false))
  })
})
