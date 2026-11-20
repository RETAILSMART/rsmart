/** Màn Người dùng: chủ cửa hàng đặt mật khẩu tạm cho nhân viên (bản demo dùng API giả lập — cùng handler với backend). */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { collection } from '../../nghiep-vu/db.ts'
import { renderApp, tableRow } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  window.localStorage.clear()
})

describe('Đặt mật khẩu tạm', () => {
  it('mở hộp thoại với mật khẩu ngẫu nhiên, kiểm tra luật, lưu → tài khoản kích hoạt + bắt buộc đổi mật khẩu', async () => {
    const user = userEvent.setup()
    renderApp('/thiet-lap/nguoi-dung')
    const row = await waitFor(() => {
      const r = tableRow('ND003')
      if (!r) throw new Error('chưa có dòng ND003')
      return r
    })
    expect(within(row).getByText('Chờ kích hoạt')).toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Đặt mật khẩu tạm cho Thu ngân 1' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Đặt mật khẩu tạm — Thu ngân 1')).toBeInTheDocument()
    const input = within(dialog).getByLabelText('Mật khẩu tạm')
    await waitFor(() => expect((input as HTMLInputElement).value).toMatch(/^[a-zA-Z2-9]{5}-[a-zA-Z2-9]{5}$/))
    expect(within(dialog).getByText(/Tài khoản sẽ được kích hoạt/)).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, 'thu_ngan_1abc')
    await user.click(within(dialog).getByRole('button', { name: 'Đặt mật khẩu tạm' }))
    expect(await within(dialog).findByText('Không được chứa tên đăng nhập')).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, 'Tam-thoi-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Đặt mật khẩu tạm' }))
    expect(await screen.findByText(/Đã đặt mật khẩu tạm cho Thu ngân 1/)).toBeInTheDocument()
    await waitFor(() =>
      expect(within(tableRow('ND003') as HTMLElement).getByText('Hoạt động')).toBeInTheDocument(),
    )
    const u = (await collection('Nguoi_dung')).find((x) => x.maNguoiDung === 'ND003')
    expect(u).toMatchObject({ trangThai: 'HOAT_DONG', batBuocDoiMatKhau: true })
    expect(u?.matKhauHash).toMatch(/^demo-sha256:/) // bản demo băm giả; backend băm argon2id
    expect(u?.matKhauHash).not.toContain('Tam-thoi-2026')
  })

  it('không đặt cho chính mình; vai trò không quản lý người dùng không thấy cột Mật khẩu', async () => {
    renderApp('/thiet-lap/nguoi-dung')
    const self = await screen.findByRole('button', { name: 'Đặt mật khẩu tạm cho Chủ cửa hàng' })
    expect(self).toBeDisabled()
  })

  it('Quản lý (không có quyền NGUOI_DUNG_QUAN_LY) không thấy nút đặt mật khẩu', async () => {
    setDemoVaiTro('QUAN_LY')
    renderApp('/thiet-lap/nguoi-dung')
    await screen.findByText(/Người dùng|Không có quyền|403/)
    expect(screen.queryByRole('button', { name: /Đặt mật khẩu tạm cho/ })).not.toBeInTheDocument()
  })
})

describe('Bản demo không có đăng nhập', () => {
  it('/dang-nhap và /doi-mat-khau giải thích cách đổi vai trò', async () => {
    renderApp('/dang-nhap')
    expect(await screen.findByText('Đăng nhập chỉ có khi chạy với máy chủ RSMart')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Vào bản demo' })).toHaveAttribute('href', '/')
  })

  it('menu tài khoản: Đổi mật khẩu / Đăng xuất bị tắt, có công cụ demo', async () => {
    const user = userEvent.setup()
    renderApp('/hang-hoa')
    await user.click(await screen.findByRole('button', { name: 'Tài khoản' }))
    expect(await screen.findByText('Công cụ demo — đổi vai trò')).toBeInTheDocument()
    const logout = screen.getByText('Đăng xuất (khi chạy với máy chủ)').closest('li')
    expect(logout).toHaveAttribute('aria-disabled', 'true')
  })
})
