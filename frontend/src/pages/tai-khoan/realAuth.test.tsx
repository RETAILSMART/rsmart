/**
 * Giao diện khi chạy với backend thật (VITE_USE_MOCK=false): chưa đăng nhập → trang đăng nhập (nhớ trang đang mở), đăng nhập,
 * mật khẩu tạm → bắt buộc đổi mật khẩu, hết phiên giữa chừng, đăng xuất. Máy chủ giả trong test: các handler của bản demo
 * với bộ nhận diện phiên thay bằng biến `phien` + 3 endpoint đăng nhập mô phỏng đúng hợp đồng backend (docs/api-contract.md).
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, getResponse, http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DangNhapBody, DoiMatKhauBody } from '../../api/types.ts'
import { OFFLINE_CACHE_KEY, clearOfflineCache } from '../../app/offlineCache.ts'
import { safeNextPath } from '../../auth/authPaths.ts'
import { transaction } from '../../nghiep-vu/db.ts'
import { handlers } from '../../nghiep-vu/handlers/index.ts'
import { DEMO_AUTH, setAuthConfig } from '../../nghiep-vu/handlers/http.ts'
import type { NguoiDungRecord } from '../../nghiep-vu/records.ts'
import { server } from '../../nghiep-vu/server.ts'
import { renderApp } from '../../test/render.tsx'

vi.mock('../../config/env.ts', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../config/env.ts')>()
  return { ENV: { ...m.ENV, useMock: false } }
})

const ACCOUNTS: Record<string, { ma: string; matKhau: string }> = {
  chu_cua_hang: { ma: 'ND001', matKhau: 'Chu-cua-hang-2026' },
  thu_ngan_1: { ma: 'ND003', matKhau: 'Tam-thoi-2026' },
}
let phien: string | null = null
const calls: string[] = []

const err = (status: number, code: string, message: string, details?: unknown) =>
  HttpResponse.json({ error: { code, message, details } }, { status })

async function taiKhoanResponse() {
  const res = await getResponse(handlers, new Request('http://localhost/api/v1/tai-khoan/hien-tai'))
  return res as Response
}

const fakeBackend = [
  http.post('*/api/v1/phien', async ({ request }) => {
    calls.push('POST /phien')
    const b = (await request.json()) as DangNhapBody
    const acc = ACCOUNTS[b.tenDangNhap]
    if (!acc || acc.matKhau !== b.matKhau)
      return err(401, 'SAI_THONG_TIN_DANG_NHAP', 'Tên đăng nhập hoặc mật khẩu không đúng.')
    phien = acc.ma
    return taiKhoanResponse()
  }),
  http.delete('*/api/v1/phien', () => {
    calls.push('DELETE /phien')
    phien = null
    return HttpResponse.json({ data: null })
  }),
  http.post('*/api/v1/tai-khoan/doi-mat-khau', async ({ request }) => {
    const b = (await request.json()) as DoiMatKhauBody
    calls.push(`POST /tai-khoan/doi-mat-khau ${JSON.stringify(b)}`)
    if (!phien) return err(401, 'CHUA_DANG_NHAP', 'Phiên đăng nhập không hợp lệ')
    const acc = Object.values(ACCOUNTS).find((a) => a.ma === phien)
    if (acc?.matKhau !== b.matKhauCu)
      return err(400, 'DU_LIEU_KHONG_HOP_LE', 'Chưa đổi được mật khẩu', {
        truongLoi: { matKhauCu: 'Mật khẩu hiện tại không đúng' },
      })
    acc.matKhau = b.matKhauMoi
    await transaction(['Nguoi_dung'], (tx) => {
      const u = tx.all('Nguoi_dung').find((x) => x.maNguoiDung === phien) as NguoiDungRecord
      tx.put('Nguoi_dung', { ...u, batBuocDoiMatKhau: false })
    })
    return taiKhoanResponse()
  }),
]

async function setAccount(ma: string, patch: Partial<NguoiDungRecord>) {
  await transaction(['Nguoi_dung'], (tx) => {
    const u = tx.all('Nguoi_dung').find((x) => x.maNguoiDung === ma) as NguoiDungRecord
    tx.put('Nguoi_dung', { ...u, ...patch })
  })
}

beforeEach(async () => {
  clearOfflineCache()
  phien = null
  calls.length = 0
  ACCOUNTS.thu_ngan_1 = { ma: 'ND003', matKhau: 'Tam-thoi-2026' }
  setAuthConfig({
    resolve: async () => (phien ? { maNguoiDung: phien, dangNhapThat: true } : null),
    allowDemoErrorHeader: false,
  })
  server.use(...fakeBackend)
  await setAccount('ND001', { trangThai: 'HOAT_DONG', batBuocDoiMatKhau: false })
  await setAccount('ND003', { trangThai: 'HOAT_DONG', batBuocDoiMatKhau: true })
})
afterEach(() => setAuthConfig(DEMO_AUTH))

describe('safeNextPath — chỉ quay lại trang nội bộ', () => {
  it.each([
    [null, '/'],
    ['/hang-hoa?q=bia', '/hang-hoa?q=bia'],
    ['//lua-dao.example/x', '/'],
    ['/\\lua-dao.example', '/'],
    ['https://lua-dao.example', '/'],
    ['/dang-nhap', '/'],
    ['/doi-mat-khau', '/'],
  ])('%s → %s', (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected)
  })
})

describe('Chạy với backend: đăng nhập', () => {
  it('chưa đăng nhập → trang đăng nhập nhớ trang đang mở; sai mật khẩu → báo lỗi; đúng → về trang cũ', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/hang-hoa?q=bia')
    await waitFor(() => expect(router.state.location.pathname).toBe('/dang-nhap'))
    expect(router.state.location.search).toBe(`?tiepTheo=${encodeURIComponent('/hang-hoa?q=bia')}`)

    await user.type(await screen.findByLabelText('Tên đăng nhập'), 'chu_cua_hang')
    await user.type(screen.getByLabelText('Mật khẩu'), 'sai-mat-khau')
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tên đăng nhập hoặc mật khẩu không đúng.')
    expect(screen.getByLabelText('Mật khẩu')).toHaveValue('')

    await user.type(screen.getByLabelText('Mật khẩu'), 'Chu-cua-hang-2026{Enter}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/hang-hoa'))
    expect(router.state.location.search).toBe('?q=bia')
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
  })

  it('menu tài khoản: không có công cụ demo; Đăng xuất → xóa phiên, về trang đăng nhập', async () => {
    phien = 'ND001'
    const user = userEvent.setup()
    const { router } = renderApp('/hang-hoa')
    await user.click(await screen.findByRole('button', { name: 'Tài khoản' }))
    expect(screen.queryByText(/Công cụ demo/)).not.toBeInTheDocument()
    expect(screen.queryByText('(demo)')).not.toBeInTheDocument()
    await user.click(await screen.findByText('Đăng xuất'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/dang-nhap'))
    expect(calls).toContain('DELETE /phien')
    expect(phien).toBeNull()
    expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toBeNull() // máy dùng chung: không để lại phiên / dữ liệu trên máy
  })

  it('hết phiên giữa chừng → lần gọi API kế tiếp đưa về trang đăng nhập', async () => {
    phien = 'ND001'
    const user = userEvent.setup()
    const { router } = renderApp('/hang-hoa')
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
    phien = null // máy chủ không còn nhận cookie (hết 12 giờ, bị khóa, đổi mật khẩu ở máy khác)
    await user.click(
      within(screen.getByRole('navigation', { name: 'Menu chính' })).getAllByText(
        'Khuyến mại',
      )[0] as HTMLElement,
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/dang-nhap'))
  })
})

describe('Chạy với backend: mật khẩu tạm', () => {
  it('đăng nhập bằng mật khẩu tạm → bắt buộc đổi; kiểm tra ngay trên form; đổi xong → vào trang làm việc', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/dang-nhap')
    await user.type(await screen.findByLabelText('Tên đăng nhập'), 'thu_ngan_1')
    await user.type(screen.getByLabelText('Mật khẩu'), 'Tam-thoi-2026{Enter}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/doi-mat-khau'))
    expect(await screen.findByText('Bạn đang dùng mật khẩu tạm do chủ cửa hàng đặt')).toBeInTheDocument()

    await user.type(await screen.findByLabelText('Mật khẩu tạm'), 'Tam-thoi-2026')
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'thu_ngan_1-moi')
    await user.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'khac-han-2026')
    await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
    expect(await screen.findByText('Không được chứa tên đăng nhập')).toBeInTheDocument()
    expect(await screen.findByText('Hai lần nhập không khớp')).toBeInTheDocument()
    expect(calls.some((c) => c.startsWith('POST /tai-khoan/doi-mat-khau'))).toBe(false)

    await user.clear(screen.getByLabelText('Mật khẩu mới'))
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'Moi-that-2026')
    await user.clear(screen.getByLabelText('Nhập lại mật khẩu mới'))
    await user.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'Moi-that-2026')
    await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/hang-hoa')) // trang đầu của thu ngân
    expect(calls).toContain(
      `POST /tai-khoan/doi-mat-khau ${JSON.stringify({ matKhauCu: 'Tam-thoi-2026', matKhauMoi: 'Moi-that-2026' })}`,
    )
  })

  it('đang dùng mật khẩu tạm mà mở trang khác → chuyển về đổi mật khẩu; sai mật khẩu tạm → lỗi dưới ô nhập', async () => {
    phien = 'ND003'
    const user = userEvent.setup()
    const { router } = renderApp('/ban-hang')
    await waitFor(() => expect(router.state.location.pathname).toBe('/doi-mat-khau'))
    await user.type(await screen.findByLabelText('Mật khẩu tạm'), 'khong-dung-123')
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'Moi-that-2026')
    await user.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'Moi-that-2026')
    await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
    expect(await screen.findByText('Mật khẩu hiện tại không đúng')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/doi-mat-khau')
    expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument()
  })
})

describe('Chạy với backend: tải lại trang khi mất mạng', () => {
  const matMang = () => server.use(http.all('*/api/v1/*', () => HttpResponse.error()))

  it('đã đăng nhập trên máy này → mất mạng vẫn vào thẳng trang làm việc bằng phiên đã lưu', async () => {
    phien = 'ND001'
    const first = renderApp('/hang-hoa')
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
    await waitFor(() => expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toContain('ND001'), { timeout: 3000 })
    first.unmount()

    matMang()
    const { router } = renderApp('/hang-hoa')
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 300)) // chờ lần kiểm phiên với máy chủ thất bại
    expect(router.state.location.pathname).toBe('/hang-hoa')
    expect(screen.queryByText('Không kết nối được máy chủ RSMart')).not.toBeInTheDocument()
  })

  it('chưa từng đăng nhập trên máy này → mất mạng báo không kết nối được, không vào được', async () => {
    matMang()
    renderApp('/hang-hoa')
    expect(await screen.findByText('Không kết nối được máy chủ RSMart')).toBeInTheDocument()
  })

  it('có phiên đã lưu nhưng máy chủ báo hết phiên (401) → vẫn về trang đăng nhập', async () => {
    phien = 'ND001'
    const first = renderApp('/hang-hoa')
    expect(await screen.findByText('Chủ cửa hàng · Chủ cửa hàng')).toBeInTheDocument()
    await waitFor(() => expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toContain('ND001'), { timeout: 3000 })
    first.unmount()

    phien = null
    const { router } = renderApp('/hang-hoa')
    await waitFor(() => expect(router.state.location.pathname).toBe('/dang-nhap'))
  })
})
