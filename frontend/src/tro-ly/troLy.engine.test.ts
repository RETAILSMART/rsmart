/**
 * Trợ lý RSMart chạy thật trên API (MSW chạy handler + service của nghiep-vu trên bộ dữ liệu demo), theo từng vai trò:
 * trả lời đúng số liệu, từ chối khi thiếu quyền (không gọi API), ẩn nút mở màn hình không có quyền, hỏi tiếp theo ngữ
 * cảnh, mất mạng.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../api/client.ts'
import type { ItemResponse, Quyen, TaiKhoanHienTai } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { formatVnd } from '../domain/money.ts'
import { serverToday } from '../nghiep-vu/handlers/http.ts'
import { troLyApi, type TroLyApi } from './api.ts'
import { hoi, type KetQua, type MoiTruong } from './engine.ts'
import type { Khoi, TriNho } from './types.ts'

afterEach(() => resetDemoSession())

async function moiTruong(maVaiTro: string, api: TroLyApi = troLyApi): Promise<MoiTruong> {
  setDemoVaiTro(maVaiTro)
  const tk = (await apiGet<ItemResponse<TaiKhoanHienTai>>('/tai-khoan/hien-tai')).data
  const quyen = new Set<Quyen>(tk.vaiTro.quyen)
  return {
    can: (q) => quyen.has(q),
    taiKhoan: { hoTen: tk.nguoiDung.hoTen, tenVaiTro: tk.vaiTro.tenVaiTro, maVaiTro: tk.vaiTro.maVaiTro },
    api,
    homNay: serverToday(),
    duongDan: '/tong-quan',
    triNho: {},
  }
}

/** Toàn bộ chữ của câu trả lời (để kiểm nội dung). */
const chu = (kq: KetQua) =>
  kq.traLoi.khoi
    .map((k: Khoi) => {
      switch (k.loai) {
        case 'van-ban':
        case 'nhan':
        case 'luu-y':
          return k.noiDung
        case 'buoc':
          return k.buoc.join('\n')
        case 'bang':
          return [
            k.cot.map((c) => c.ten).join(' | '),
            ...k.dong.map((d) => d.join(' | ')),
            k.ghiChu ?? '',
          ].join('\n')
        case 'thong-so':
          return k.muc.map((m) => `${m.nhan}: ${m.giaTri}`).join('\n')
        case 'lien-ket':
          return k.muc.map((m) => `[${m.nhan}](${m.duongDan})`).join(' ')
      }
    })
    .join('\n')

const lienKet = (kq: KetQua) =>
  kq.traLoi.khoi.flatMap((k) => (k.loai === 'lien-ket' ? k.muc.map((m) => m.duongDan) : []))

/** Hỏi lần lượt nhiều câu, giữ trí nhớ như khung chat. */
async function troChuyen(env: MoiTruong, cau: string[]): Promise<KetQua[]> {
  let triNho: TriNho = {}
  const out: KetQua[] = []
  for (const c of cau) {
    const kq = await hoi(c, { ...env, triNho })
    triNho = kq.triNho
    out.push(kq)
  }
  return out
}

/** Bọc API đếm số lần gọi (kiểm "từ chối không gọi API"). */
function demGoi() {
  const dem = { n: 0 }
  const api = Object.fromEntries(
    Object.entries(troLyApi).map(([k, f]) => [
      k,
      (...a: unknown[]) => {
        dem.n++
        return (f as (...x: unknown[]) => unknown)(...a)
      },
    ]),
  ) as unknown as TroLyApi
  return { api, dem }
}

describe('Trợ lý — thu ngân', () => {
  it('hỏi giá theo nhiều cách viết → đúng giá bán của mặt hàng', async () => {
    const env = await moiTruong('THU_NGAN')
    const sp = await troLyApi.sanPham('SP000580')
    for (const c of [
      'giá coca lon 330ml',
      'coca cola lon 330ml bao nhiêu tiền',
      'gia nuoc ngot coca lon 330ml',
      'Coca-Cola lon 330ml bán mấy tiền',
    ]) {
      const kq = await hoi(c, env)
      expect(kq.yDinh, c).toBe('sp-gia')
      expect(chu(kq), c).toContain(sp.tenSanPham)
      expect(chu(kq), c).toContain(formatVnd(sp.giaBan))
    }
  })

  it('từ chối giá vốn / lợi nhuận / hướng dẫn nhập hàng — không gọi API', async () => {
    const { api, dem } = demGoi()
    const env = await moiTruong('THU_NGAN', api)
    for (const [c, yDinh] of [
      ['giá vốn coca lon 330ml', 'sp-gia-von'],
      ['tháng này lãi bao nhiêu', 'sl-loi-nhuan'],
      ['làm sao để nhập hàng', 'hd-nhap-hang'],
      ['nên nhập hàng gì', 'ai-nhap-hang'],
    ] as const) {
      const kq = await hoi(c, env)
      expect(kq.yDinh, c).toBe(yDinh)
      expect(chu(kq), c).toMatch(/cần quyền/)
      expect(chu(kq), c).toContain('Thu ngân')
    }
    expect(dem.n).toBe(0)
  })

  it('hỏi tiếp: "còn pepsi?" giữ ý hỏi giá; "nó còn hạn không" giữ mặt hàng', async () => {
    const env = await moiTruong('THU_NGAN')
    const pepsi = await troLyApi.sanPham('SP000348')
    const [a, b, c] = await troChuyen(env, ['giá coca lon 330ml', 'còn pepsi lon 330ml?', 'nó còn hạn không'])
    expect(a?.yDinh).toBe('sp-gia')
    expect(b?.yDinh).toBe('sp-gia')
    expect(chu(b as KetQua)).toContain(pepsi.tenSanPham)
    expect(chu(b as KetQua)).toContain(formatVnd(pepsi.giaBan))
    expect(c?.yDinh).toBe('sp-hsd')
    expect(chu(c as KetQua)).toContain(pepsi.tenSanPham)
  })

  it('không thấy nút mở màn hình cần quyền khác (Hóa đơn cần quyền bán — có; Sổ quỹ — không)', async () => {
    const env = await moiTruong('THU_NGAN')
    const tra = await hoi('khách trả hàng thế nào', env)
    expect(tra.yDinh).toBe('hd-tra-hang')
    expect(lienKet(tra)).toContain('/giao-dich/tra-hang')
    const kc = await hoi('kết ca thế nào', env)
    expect(kc.yDinh).toBe('hd-mo-ket-ca')
    for (const l of lienKet(kc)) expect(l).not.toBe('/so-quy')
  })

  it('câu "tôi có quyền gì" liệt kê đúng quyền của vai trò', async () => {
    const env = await moiTruong('THU_NGAN')
    const kq = await hoi('tôi có quyền gì', env)
    expect(kq.yDinh).toBe('tc-quyen')
    expect(chu(kq)).toContain('Thu ngân')
    expect(chu(kq)).not.toMatch(/giá vốn/i)
  })
})

describe('Trợ lý — thủ kho', () => {
  it('xem giá vốn + biên lãi (có GIA_VON_XEM)', async () => {
    const env = await moiTruong('THU_KHO')
    const kq = await hoi('giá vốn coca lon 330ml', env)
    expect(kq.yDinh).toBe('sp-gia-von')
    expect(chu(kq)).not.toMatch(/cần quyền/)
    expect(chu(kq)).toMatch(/Giá vốn/)
  })

  it('không bán hàng → hỏi khuyến mại bị từ chối', async () => {
    const env = await moiTruong('THU_KHO')
    const kq = await hoi('đang có khuyến mãi gì', env)
    expect(kq.yDinh).toBe('sp-km')
    expect(chu(kq)).toMatch(/cần quyền/)
  })

  it('danh sách lô sắp hết hạn lấy từ API lô hàng', async () => {
    const env = await moiTruong('THU_KHO')
    const kq = await hoi('hàng nào sắp hết hạn', env)
    expect(kq.yDinh).toBe('ds-sap-het-han')
    const lo = await troLyApi.loHangList({ hanDung: 'SAP_HET_HAN', conTon: true, pageSize: 1 })
    if (lo.meta.total) expect(chu(kq)).toContain(String(lo.meta.total))
    else expect(chu(kq)).toMatch(/Không có/)
  })
})

describe('Trợ lý — quản lý', () => {
  it('chỉ gõ tên hàng → thẻ mặt hàng; gõ sai một chút → gợi ý "có phải"', async () => {
    const env = await moiTruong('QUAN_LY')
    const the = await hoi('Nước ngọt có gas Coca-Cola lon 330ml', env)
    expect(the.yDinh).toBe('sp-thong-tin')
    expect(the.traLoi.sanPham?.maSKU).toBe('SP000580')
    const sai = await hoi('giá pepsii lon', env)
    expect(sai.yDinh).toBe('sp-gia')
    expect(chu(sai) + (sai.traLoi.goiY ?? []).join('\n')).toMatch(/Pepsi/)
  })

  it('câu số liệu chưa trả lời trực tiếp (C2) → chỉ màn hình có số liệu', async () => {
    const env = await moiTruong('QUAN_LY')
    const kq = await hoi('doanh thu hôm nay bao nhiêu', env)
    expect(kq.yDinh).toBe('sl-doanh-thu')
    expect(lienKet(kq)).toContain('/bao-cao/cuoi-ngay')
  })

  it('không hiểu → nói thật + gợi ý; câu ngoài cửa hàng → từ chối lịch sự', async () => {
    const env = await moiTruong('QUAN_LY')
    const k = await hoi('asdfgh qwerty', env)
    expect(k.yDinh).toBeUndefined()
    expect(k.traLoi.goiY?.length).toBeGreaterThan(0)
    const n = await hoi('giá vàng hôm nay', env)
    expect(n.yDinh).toBe('tc-ngoai-pham-vi')
  })

  it('mất mạng: câu hỏi số liệu báo mất mạng, câu hướng dẫn vẫn trả lời', async () => {
    const loiMang = () => Promise.reject(new TypeError('Failed to fetch'))
    const api: TroLyApi = {
      sanPhamList: loiMang,
      sanPham: loiMang,
      loHangList: loiMang,
      khuyenMaiDangApDung: loiMang,
      danhMuc: loiMang,
    }
    const env = await moiTruong('QUAN_LY', api)
    const so = await hoi('giá coca lon 330ml', env)
    expect(chu(so)).toMatch(/mất mạng/i)
    const hd = await hoi('phím tắt khi bán hàng', env)
    expect(hd.yDinh).toBe('hd-phim-tat')
    expect(chu(hd)).toContain('F9')
  })
})

describe('Trợ lý — 403 từ máy chủ', () => {
  it('máy chủ từ chối → báo không có quyền, không lộ dữ liệu', async () => {
    const env = await moiTruong('QUAN_LY')
    const { ApiError } = await import('../api/client.ts')
    const cam = () => Promise.reject(new ApiError(403, 'KHONG_CO_QUYEN', 'Không có quyền'))
    const kq = await hoi('giá coca lon 330ml', { ...env, api: { ...troLyApi, sanPhamList: cam } })
    expect(chu(kq)).toMatch(/không cho vai trò/)
  })
})

vi.setConfig({ testTimeout: 20_000 })
