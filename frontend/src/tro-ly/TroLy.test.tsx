/**
 * Khung chat Trợ lý RSMart trong ứng dụng thật (router + API giả lập): mở bằng nút / F1, câu gợi ý theo màn hình và
 * quyền, hỏi → trả lời, Esc đóng, lịch sử giữ trên trình duyệt và bỏ khi đổi người.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { server } from '../nghiep-vu/server.ts'
import { renderApp } from '../test/render.tsx'
import { docLichSu, ghiLichSu, xoaLichSu } from './lichSu.ts'

afterEach(() => {
  resetDemoSession()
  xoaLichSu()
})

const khung = () => screen.findByRole('dialog', { name: 'Trợ lý RSMart' })

describe('Trợ lý RSMart — lịch sử trên trình duyệt', () => {
  it('gắn với người đăng nhập, tối đa 50 tin, xóa được', () => {
    ghiLichSu({
      maNguoiDung: 'ND_A',
      tin: Array.from({ length: 60 }, (_, i) => ({
        id: String(i),
        tu: 'nguoi' as const,
        noiDung: `câu ${i}`,
      })),
      triNho: { yDinhTruoc: 'sp-gia' },
    })
    expect(docLichSu('ND_A').tin).toHaveLength(50)
    expect(docLichSu('ND_A').tin[0]?.noiDung).toBe('câu 10')
    expect(docLichSu('ND_B')).toEqual({ maNguoiDung: 'ND_B', tin: [], triNho: {} })
    xoaLichSu()
    expect(docLichSu('ND_A').tin).toHaveLength(0)
  })
})

describe('Trợ lý RSMart — khung chat', () => {
  it('màn quản lý: nút nổi mở khung, câu gợi ý theo quyền, hỏi → trả lời, Esc đóng', async () => {
    setDemoVaiTro('QUAN_LY')
    renderApp('/tong-quan')
    fireEvent.click(await screen.findByRole('button', { name: /Mở Trợ lý RSMart/ }))
    const dlg = await khung()
    expect(within(dlg).getByText(/Chỉ đọc · theo quyền Quản lý/)).toBeInTheDocument()
    expect(await within(dlg).findByRole('button', { name: 'Doanh thu hôm nay?' })).toBeInTheDocument()

    // Hỏi bằng ô nhập (không dấu, viết tắt)
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }), {
      target: { value: 'lam sao nhap hang' },
    })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Gửi câu hỏi' }))
    expect(await within(dlg).findByText('lam sao nhap hang')).toBeInTheDocument()
    await waitFor(() => expect(within(dlg).getAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(1))
    expect(within(dlg).getByRole('button', { name: /Mở Nhập hàng/ })).toBeInTheDocument()

    // Lịch sử nằm trên trình duyệt
    expect(sessionStorage.getItem('rsmart.troLy.v1')).toContain('lam sao nhap hang')

    fireEvent.keyDown(within(dlg).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }), { key: 'Escape' })
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Trợ lý RSMart' })).not.toBeInTheDocument(),
    )
  })

  it('thu ngân ở POS: nút trên thanh đầu, F1 mở / đóng, không có câu gợi ý nhập hàng, câu gợi ý hỏi được', async () => {
    setDemoVaiTro('THU_NGAN')
    renderApp('/ban-hang')
    expect(await screen.findByRole('button', { name: /Trợ lý/ })).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }))
    })
    const dlg = await khung()
    const chip = await within(dlg).findByRole('button', { name: 'Phím tắt khi bán hàng' })
    expect(within(dlg).queryByRole('button', { name: 'Nên nhập hàng gì?' })).not.toBeInTheDocument()
    fireEvent.click(chip)
    await waitFor(() => expect(within(dlg).getAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(1))
    expect(within(dlg).getByText(/F9/)).toBeInTheDocument()

    // Hỏi giá vốn → từ chối theo quyền
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }), {
      target: { value: 'giá vốn coca lon 330ml' },
    })
    fireEvent.submit(
      within(dlg).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }).closest('form') as HTMLFormElement,
    )
    await waitFor(() => expect(within(dlg).getAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(2))
    expect(within(dlg).getAllByText(/cần quyền/).length).toBeGreaterThan(0)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }))
    })
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Trợ lý RSMart' })).not.toBeInTheDocument(),
    )
  })

  it('xóa cuộc trò chuyện', async () => {
    setDemoVaiTro('QUAN_LY')
    renderApp('/hang-hoa')
    fireEvent.click(await screen.findByRole('button', { name: /Mở Trợ lý RSMart/ }))
    const dlg = await khung()
    fireEvent.click(await within(dlg).findByRole('button', { name: 'Thêm hàng hóa mới thế nào?' }))
    await waitFor(() => expect(within(dlg).getAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(1))
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xóa cuộc trò chuyện' }))
    await waitFor(() => expect(within(dlg).queryAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(0))
  })
})

describe('Trợ lý RSMart — C3 Claude dự phòng (máy chủ giả lập bật Claude)', () => {
  it('câu chưa hiểu → gửi máy chủ kèm lịch sử, hiện câu trả lời + nhãn Claude', async () => {
    const guiLen: unknown[] = []
    server.use(
      http.get('*/api/v1/tro-ly/trang-thai', () =>
        HttpResponse.json({
          data: { claude: { bat: true, model: 'claude-haiku-5-5', gioiHanNgay: 200, conLaiHomNay: 199 } },
        }),
      ),
      http.post('*/api/v1/tro-ly/hoi', async ({ request }) => {
        guiLen.push(await request.json())
        return HttpResponse.json({
          data: {
            traLoi: 'Dòng một\nDòng hai',
            manHinh: [{ nhan: 'Báo cáo bán hàng', duongDan: '/bao-cao/ban-hang' }],
            congCu: ['bao_cao_ban_hang'],
            conLaiHomNay: 198,
          },
        })
      }),
    )
    setDemoVaiTro('QUAN_LY')
    renderApp('/tong-quan')
    fireEvent.click(await screen.findByRole('button', { name: /Mở Trợ lý RSMart/ }))
    const dlg = await khung()
    expect(await within(dlg).findByText(/· có Claude/)).toBeInTheDocument()
    const o = within(dlg).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' })
    fireEvent.change(o, { target: { value: 'lam sao nhap hang' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Gửi câu hỏi' }))
    await waitFor(() => expect(within(dlg).getAllByTestId('tro-ly-tin-tro-ly')).toHaveLength(1))
    expect(guiLen).toHaveLength(0) // câu bộ hiểu câu đã hiểu không gửi Claude

    fireEvent.change(o, { target: { value: 'asdfgh qwerty zxcv' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Gửi câu hỏi' }))
    expect(await within(dlg).findByText(/Claude \(AI ngoài\) trả lời/)).toBeInTheDocument()
    expect(within(dlg).getByText(/Dòng một/)).toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: /Mở Báo cáo bán hàng/ })).toBeInTheDocument()
    expect(guiLen).toHaveLength(1)
    expect(guiLen[0]).toMatchObject({
      cauHoi: 'asdfgh qwerty zxcv',
      duongDan: '/tong-quan',
      lichSu: [
        { vai: 'nguoi', noiDung: 'lam sao nhap hang' },
        { vai: 'tro-ly', noiDung: expect.stringContaining('Nhập hàng') },
      ],
    })
  })
})
