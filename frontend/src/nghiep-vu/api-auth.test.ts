/**
 * Phân quyền phía API: dữ liệu nhạy cảm (giá vốn, giá nhập) do API lọc theo vai trò — client không tự ẩn.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, DEMO_ROLE_HEADER, apiGet, buildApiUrl } from '../api/client.ts'
import type {
  ItemResponse,
  ListResponse,
  SanPhamChiTiet,
  SanPhamListItem,
  SanPhamListMeta,
  TaiKhoanHienTai,
  TheKhoDong,
  VaiTro,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro, setGiaLapLoiMayChu } from '../auth/demoSession.ts'
import { collection } from './db.ts'
import { authorize } from './handlers/http.ts'

afterEach(() => resetDemoSession())

/** Mọi dữ liệu một vai trò nhìn thấy về 1 SKU (danh sách + chi tiết + thẻ kho), dạng JSON. */
async function everythingAbout(sku: string) {
  const listRes = await apiGet<ListResponse<SanPhamListItem, SanPhamListMeta>>('/san-pham', { q: sku })
  const detail = await apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${sku}`)
  const theKho = await apiGet<ListResponse<TheKhoDong>>(`/san-pham/${sku}/the-kho`, { pageSize: 100 })
  return { listRes, detail, theKho, json: JSON.stringify([listRes, detail, theKho]) }
}

describe('xác thực', () => {
  it('thiếu hoặc sai vai trò → 401 CHUA_DANG_NHAP', async () => {
    const noHeader = await fetch(buildApiUrl('/san-pham'))
    expect(noHeader.status).toBe(401)
    expect(await noHeader.json()).toMatchObject({ error: { code: 'CHUA_DANG_NHAP' } })
    const wrong = await fetch(buildApiUrl('/san-pham'), { headers: { [DEMO_ROLE_HEADER]: 'HACKER' } })
    expect(wrong.status).toBe(401)
  })

  it('tài khoản hiện tại: người dùng & quyền đúng theo Vai_tro trong database', async () => {
    const vaiTro = await collection('Vai_tro')
    for (const role of vaiTro) {
      setDemoVaiTro(role.maVaiTro)
      const me = (await apiGet<ItemResponse<TaiKhoanHienTai>>('/tai-khoan/hien-tai')).data
      expect(me.vaiTro.maVaiTro).toBe(role.maVaiTro)
      expect(me.vaiTro.quyen).toEqual(role.quyen)
      expect(me.nguoiDung.maNguoiDung).toMatch(/^ND\d{3}$/)
    }
    const roles = (await apiGet<ItemResponse<VaiTro[]>>('/vai-tro')).data
    expect(roles.map((r) => r.maVaiTro)).toEqual(['CHU_CUA_HANG', 'QUAN_LY', 'THU_NGAN', 'THU_KHO'])
  })

  it('thiếu quyền → 403 KHONG_CO_QUYEN', async () => {
    const req = (role: string) =>
      new Request('http://localhost/api/v1/x', { headers: { [DEMO_ROLE_HEADER]: role } })
    const denied = await authorize(req('THU_NGAN'), { quyen: 'CAU_HINH_SUA' })
    expect(denied).toBeInstanceOf(Response)
    expect((denied as Response).status).toBe(403)
    expect(await (denied as Response).json()).toMatchObject({ error: { code: 'KHONG_CO_QUYEN' } })
    const ok = await authorize(req('CHU_CUA_HANG'), { quyen: 'CAU_HINH_SUA' })
    expect(ok).not.toBeInstanceOf(Response)
  })
})

describe('ẩn giá vốn theo vai trò (quyền GIA_VON_XEM)', () => {
  it('Thu ngân: API không trả bất kỳ giá vốn / giá nhập nào (kể cả tổng giá trị tồn theo giá vốn)', async () => {
    setDemoVaiTro('THU_NGAN')
    const { listRes, detail, theKho, json } = await everythingAbout('SP000001')
    expect(json).not.toMatch(/giaVon|giaNhap|giaTriThayDoi/)
    expect(listRes.meta.tongHop).not.toHaveProperty('giaTriTonTheoGiaVon')
    expect(listRes.data[0]).not.toHaveProperty('giaVonBinhQuan')
    expect(detail.data).not.toHaveProperty('giaVonThamKhao')
    expect(detail.data.lo.length).toBeGreaterThan(0)
    expect(theKho.data.length).toBeGreaterThan(0)
  })

  it.each(['CHU_CUA_HANG', 'QUAN_LY', 'THU_KHO'])(
    '%s: thấy giá vốn, giá nhập lô, giá trị thẻ kho',
    async (role) => {
      setDemoVaiTro(role)
      const { listRes, detail, theKho } = await everythingAbout('SP000001')
      expect(Number.isInteger(listRes.data[0]?.giaVonBinhQuan)).toBe(true)
      expect(Number.isInteger(listRes.meta.tongHop.giaTriTonTheoGiaVon)).toBe(true)
      expect(Number.isInteger(detail.data.giaVonThamKhao)).toBe(true)
      expect(detail.data.lo.every((l) => Number.isInteger(l.giaNhap))).toBe(true)
      expect(
        theKho.data.every((r) => Number.isInteger(r.giaVonDonVi) && Number.isInteger(r.giaTriThayDoi)),
      ).toBe(true)
    },
  )
})

describe('giả lập lỗi máy chủ', () => {
  it('API dữ liệu trả 500 LOI_MAY_CHU_GIA_LAP; API tài khoản & vai trò vẫn chạy để tắt được công tắc', async () => {
    setGiaLapLoiMayChu(true)
    for (const path of [
      '/san-pham',
      '/san-pham/SP000001',
      '/danh-muc',
      '/thuong-hieu',
      '/cua-hang/hien-tai',
      '/cau-hinh',
    ]) {
      const err = await apiGet(path).catch((e: unknown) => e)
      expect(err, path).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({ status: 500, code: 'LOI_MAY_CHU_GIA_LAP' })
    }
    await expect(apiGet('/tai-khoan/hien-tai')).resolves.toBeTruthy()
    await expect(apiGet('/vai-tro')).resolves.toBeTruthy()
    setGiaLapLoiMayChu(false)
    await expect(apiGet('/san-pham')).resolves.toBeTruthy()
  })
})
