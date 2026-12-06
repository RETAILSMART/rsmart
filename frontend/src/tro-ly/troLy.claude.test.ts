/**
 * Trợ lý RSMart · C3 — Claude chỉ là DỰ PHÒNG: câu bộ hiểu câu đã hiểu không bao giờ gửi Claude; câu chưa hiểu (hoặc
 * "Hỏi Claude: …") mới gửi, kèm lịch sử gần đây; nút mở màn hình vẫn lọc theo quyền; lỗi / hết lượt / mất mạng → nói rõ;
 * máy chủ không bật Claude → hành vi C1/C2 giữ nguyên.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiGet, ApiError } from '../api/client.ts'
import type { ItemResponse, Quyen, TaiKhoanHienTai } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { serverToday } from '../nghiep-vu/handlers/http.ts'
import { troLyApi } from './api.ts'
import {
  type ClaudeApi,
  docTrangThaiClaude,
  khoiTuClaude,
  tachTienToClaude,
  type TraLoiClaude,
  vanBanTraLoi,
} from './claude.ts'
import { hoi, type KetQua, type MoiTruong } from './engine.ts'

afterEach(() => resetDemoSession())

const TRA_LOI: TraLoiClaude = {
  traLoi: 'Tuần này bán chạy nhất là **Nước khoáng**.\n\n- Doanh thu 1.200.000 ₫\n- Gồm dữ liệu mô phỏng',
  manHinh: [
    { nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' },
    { nhan: 'Hàng hóa', duongDan: '/hang-hoa' },
  ],
  congCu: ['bao_cao_hang_hoa'],
  conLaiHomNay: 12,
}

function claudeGia(tl: TraLoiClaude | Error = TRA_LOI) {
  const hoiFn = vi.fn<ClaudeApi['hoi']>(async () => {
    if (tl instanceof Error) throw tl
    return tl
  })
  return { api: { hoi: hoiFn } satisfies ClaudeApi, hoiFn }
}

async function moiTruong(maVaiTro: string, claude?: ClaudeApi): Promise<MoiTruong> {
  setDemoVaiTro(maVaiTro)
  const tk = (await apiGet<ItemResponse<TaiKhoanHienTai>>('/tai-khoan/hien-tai')).data
  const quyen = new Set<Quyen>(tk.vaiTro.quyen)
  return {
    can: (q) => quyen.has(q),
    taiKhoan: { hoTen: tk.nguoiDung.hoTen, tenVaiTro: tk.vaiTro.tenVaiTro, maVaiTro: tk.vaiTro.maVaiTro },
    api: troLyApi,
    homNay: serverToday(),
    duongDan: '/tong-quan',
    triNho: {},
    claude,
    lichSuGanDay: [
      { vai: 'nguoi', noiDung: 'giá coca' },
      { vai: 'tro-ly', noiDung: 'Coca lon 10.000 ₫' },
    ],
  }
}

const chu = (kq: KetQua) =>
  kq.traLoi.khoi
    .map((k) =>
      'noiDung' in k ? k.noiDung : k.loai === 'lien-ket' ? k.muc.map((m) => m.duongDan).join(' ') : '',
    )
    .join('\n')
const lienKet = (kq: KetQua) =>
  kq.traLoi.khoi.flatMap((k) => (k.loai === 'lien-ket' ? k.muc.map((m) => m.duongDan) : []))

const KHONG_HIEU = 'asdfgh qwerty zxcv'

describe('C3 — Claude dự phòng trong bộ điều phối', () => {
  it('câu đã hiểu (doanh thu, giá hàng, hướng dẫn) KHÔNG gửi Claude', async () => {
    const { api, hoiFn } = claudeGia()
    const env = await moiTruong('CHU_CUA_HANG', api)
    for (const c of ['doanh thu hôm nay', 'giá coca bao nhiêu', 'kết ca thế nào', 'nên nhập hàng gì']) {
      const kq = await hoi(c, env)
      expect(kq.yDinh, c).toBeDefined()
      expect(kq.yDinh).not.toBe('claude')
    }
    expect(hoiFn).not.toHaveBeenCalled()
  })

  it('câu chưa hiểu → hỏi Claude kèm lịch sử + màn hình; trả lời có nhãn nguồn, nút mở màn hình', async () => {
    const { api, hoiFn } = claudeGia()
    const env = await moiTruong('CHU_CUA_HANG', api)
    const kq = await hoi(KHONG_HIEU, env)
    expect(hoiFn).toHaveBeenCalledWith({
      cauHoi: KHONG_HIEU,
      lichSu: env.lichSuGanDay,
      duongDan: '/tong-quan',
    })
    expect(kq.yDinh).toBe('claude')
    const t = chu(kq)
    expect(t).toContain('Tuần này bán chạy nhất là **Nước khoáng**.')
    expect(t).toContain('Claude (AI ngoài) trả lời')
    expect(t).toContain('còn 12 lượt hôm nay')
    expect(lienKet(kq)).toEqual(['/bao-cao/hang-hoa', '/hang-hoa'])
  })

  it('thu ngân: nút mở màn hình báo cáo bị lọc theo quyền (menu)', async () => {
    const { api } = claudeGia()
    const kq = await hoi(KHONG_HIEU, await moiTruong('THU_NGAN', api))
    expect(lienKet(kq)).not.toContain('/bao-cao/hang-hoa')
  })

  it('"Hỏi Claude: …" hỏi thẳng Claude kể cả câu bộ hiểu câu hiểu được; chưa bật → nói rõ', async () => {
    const { api, hoiFn } = claudeGia()
    const kq = await hoi('hỏi claude: doanh thu hôm nay', await moiTruong('CHU_CUA_HANG', api))
    expect(hoiFn).toHaveBeenCalledWith(expect.objectContaining({ cauHoi: 'doanh thu hôm nay' }))
    expect(kq.yDinh).toBe('claude')
    const rong = await hoi('Hỏi Claude:', await moiTruong('CHU_CUA_HANG', api))
    expect(chu(rong)).toContain('Bạn muốn hỏi Claude điều gì?')
    const tat = await hoi('Hỏi Claude: doanh thu', await moiTruong('CHU_CUA_HANG'))
    expect(chu(tat)).toContain('chưa bật')
  })

  it('"Ý bạn là…?" có thêm lựa chọn hỏi Claude (chỉ khi máy chủ bật)', async () => {
    const { api } = claudeGia()
    const env = await moiTruong('CHU_CUA_HANG', api)
    const envTat = await moiTruong('CHU_CUA_HANG')
    let thay = false
    for (const c of ['tiền', 'phiếu']) {
      const kq = await hoi(c, env)
      if (!chu(kq).includes('chưa chắc ý bạn')) continue
      thay = true
      expect(kq.traLoi.goiY).toContain(`Hỏi Claude: ${c}`)
      const kqTat = await hoi(c, envTat)
      expect(kqTat.traLoi.goiY?.some((g) => g.startsWith('Hỏi Claude'))).toBe(false)
      break
    }
    expect(thay).toBe(true)
  })

  it('Claude lỗi / hết lượt / mất mạng → câu "chưa hiểu" kèm lý do; không bật → như C1', async () => {
    const hetLuot = claudeGia(new ApiError(429, 'TRO_LY_HET_LUOT', 'Hôm nay đã dùng hết 200 lượt hỏi Claude'))
    const kq = await hoi(KHONG_HIEU, await moiTruong('CHU_CUA_HANG', hetLuot.api))
    expect(chu(kq)).toContain('Chưa hỏi được Claude: Hôm nay đã dùng hết 200 lượt')
    expect(chu(kq)).toContain('mình chưa hiểu câu này')
    const matMang = claudeGia(new TypeError('Failed to fetch'))
    const kq2 = await hoi(KHONG_HIEU, await moiTruong('CHU_CUA_HANG', matMang.api))
    expect(chu(kq2)).toContain('mất mạng')
    const kq3 = await hoi(KHONG_HIEU, await moiTruong('CHU_CUA_HANG'))
    expect(chu(kq3)).not.toContain('Claude')
    expect(chu(kq3)).toContain('mình chưa hiểu câu này')
  })
})

describe('C3 — tiện ích', () => {
  it('tách tiền tố "Hỏi Claude"', () => {
    expect(tachTienToClaude('Hỏi Claude: giá coca')).toBe('giá coca')
    expect(tachTienToClaude('hoi claude giá coca')).toBe('giá coca')
    expect(tachTienToClaude('  HỎI CLAUDE - tồn kho')).toBe('tồn kho')
    expect(tachTienToClaude('hỏi claude')).toBe('')
    expect(tachTienToClaude('claude là gì')).toBeNull()
  })

  it('câu trả lời → khối; lịch sử → chữ thường (không ** , bảng tối đa 5 dòng)', () => {
    const k = khoiTuClaude({ ...TRA_LOI, manHinh: [], conLaiHomNay: 150 })
    expect(k.map((x) => x.loai)).toEqual(['van-ban', 'van-ban', 'nhan'])
    expect(JSON.stringify(k)).not.toContain('lượt hôm nay')
    const s = vanBanTraLoi({
      khoi: [
        { loai: 'van-ban', noiDung: 'Doanh thu **hôm nay**' },
        { loai: 'thong-so', muc: [{ nhan: 'Doanh thu thuần', giaTri: '**1.000 ₫**' }] },
        { loai: 'bang', cot: [{ ten: 'Hàng' }], dong: Array.from({ length: 9 }, (_, i) => [`H${i}`]) },
        { loai: 'lien-ket', muc: [{ nhan: 'Mở', duongDan: '/x' }] },
      ],
    })
    expect(s).toBe('Doanh thu hôm nay\nDoanh thu thuần: 1.000 ₫\nHàng\nH0\nH1\nH2\nH3\nH4')
  })

  it('bản kiểm thử (không có API trạng thái) → Claude chưa bật', async () => {
    setDemoVaiTro('CHU_CUA_HANG')
    expect(await docTrangThaiClaude()).toMatchObject({ bat: false })
  })
})
