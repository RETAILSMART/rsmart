/**
 * Bài hướng dẫn + câu gợi ý của Trợ lý khớp giao diện thật:
 * - mọi nút "Mở màn hình" trỏ tới màn hình có trong menu;
 * - người được đọc bài (đủ quyền của bài) mở được màn hình chính của bài;
 * - câu gợi ý và câu "Ý bạn là…?" (tiêu đề ý định) được hiểu đúng ý định đã khai báo.
 */
import { describe, expect, it } from 'vitest'
import type { Quyen } from '../api/types.ts'
import { NAV_LEAVES, POS_NAV } from '../app/navigation.ts'
import { NGUONG_CHAC, TAT_CA_Y_DINH, layBoHieuCau, yDinhTheoId } from './engine.ts'
import { TAT_CA_GOI_Y, goiYChoManHinh } from './goiY.ts'
import { CHO_TRONG, phanTich } from './nlu/matcher.ts'
import type { Khoi } from './types.ts'
import { BAI_HUONG_DAN } from './yDinh/huongDan.ts'

const LEAVES = new Map([...NAV_LEAVES, ...POS_NAV].map((l) => [l.path, l]))
const top = (q: string) => layBoHieuCau().xepHang(phanTich(q))[0]

/** Liên kết trong câu trả lời tĩnh (hướng dẫn + "sắp có"). */
async function lienKet(id: string): Promise<Array<{ nhan: string; duongDan: string }>> {
  const yd = yDinhTheoId(id)
  if (!yd || yd.nhom !== 'huong-dan') return []
  const tl = await yd.traLoi({} as never)
  return tl.khoi.flatMap((k: Khoi) => (k.loai === 'lien-ket' ? k.muc : []))
}

describe('Trợ lý — bài hướng dẫn', () => {
  it('có ≥ 30 bài, id không trùng', () => {
    expect(BAI_HUONG_DAN.length).toBeGreaterThanOrEqual(30)
    expect(new Set(BAI_HUONG_DAN.map((b) => b.id)).size).toBe(BAI_HUONG_DAN.length)
  })

  it('mọi nút "Mở màn hình" trỏ tới màn hình có trong menu', async () => {
    const sai: string[] = []
    for (const yd of TAT_CA_Y_DINH)
      for (const l of await lienKet(yd.id))
        if (!LEAVES.has(l.duongDan.split('?')[0] as string)) sai.push(`${yd.id} → ${l.duongDan}`)
    expect(sai).toEqual([])
  })

  // Màn hình phụ (vd. bài trả hàng nhắc tới Hóa đơn) cần quyền khác thì bị ẩn lúc trả lời — kiểm ở troLy.engine.test.ts
  it('đủ quyền của bài thì mở được màn hình chính (nút đầu tiên) của bài', async () => {
    const sai: string[] = []
    for (const yd of TAT_CA_Y_DINH) {
      const quyen = new Set<Quyen>(yd.quyen ?? [])
      for (const l of (await lienKet(yd.id)).slice(0, 1)) {
        const leaf = LEAVES.get(l.duongDan.split('?')[0] as string)
        if (leaf?.quyen && !quyen.has(leaf.quyen)) sai.push(`${yd.id} → ${l.duongDan} cần ${leaf.quyen}`)
      }
    }
    expect(sai).toEqual([])
  })

  it('bài nào cũng có nội dung (bước làm hoặc mở đầu)', () => {
    for (const b of BAI_HUONG_DAN) expect(b.buoc?.length || b.moDau, b.id).toBeTruthy()
  })
})

describe('Trợ lý — câu gợi ý', () => {
  const HANG_MAU = [
    'Nước ngọt có gas Coca-Cola lon 330ml',
    'Sữa tươi tiệt trùng Vinamilk có đường 180ml',
    'Mì Hảo Hảo tôm chua cay',
  ]

  it('mọi câu gợi ý được hiểu đúng ý định đã khai báo (kể cả khi thay tên hàng thật)', () => {
    const sai: string[] = []
    for (const g of TAT_CA_GOI_Y) {
      const cauThu = g.cau.includes(CHO_TRONG) ? HANG_MAU.map((h) => g.cau.replace(CHO_TRONG, h)) : [g.cau]
      for (const c of cauThu) {
        const t = top(c)
        const yd = yDinhTheoId(g.yDinh)
        if (!yd) sai.push(`${c}: không có ý định ${g.yDinh}`)
        else if (!t || t.id !== g.yDinh || t.diem < NGUONG_CHAC)
          sai.push(`"${c}" → ${t?.id} (${t?.diem.toFixed(2)}), cần ${g.yDinh}`)
      }
    }
    expect(sai).toEqual([])
  })

  it('tiêu đề mọi ý định ("Ý bạn là…?") được hiểu thành chính ý định đó', () => {
    const sai: string[] = []
    for (const yd of TAT_CA_Y_DINH) {
      if (yd.nhom === 'tro-chuyen' && yd.id === 'tc-ngoai-pham-vi') continue
      const t = top(yd.tieuDe)
      if (!t || t.id !== yd.id || t.diem < NGUONG_CHAC)
        sai.push(`"${yd.tieuDe}" → ${t?.id} (${t?.diem.toFixed(2)}), cần ${yd.id}`)
    }
    expect(sai).toEqual([])
  })

  it('lọc theo quyền: thu ngân không thấy câu nhập hàng, thấy phím tắt ở POS', () => {
    const thuNgan = new Set<Quyen>([
      'HANG_HOA_XEM',
      'BAN_HANG',
      'GIAM_GIA_DONG',
      'TRA_HANG',
      'KHACH_HANG_QUAN_LY',
      'KET_CA',
    ])
    const can = (q: Quyen) => thuNgan.has(q)
    const pos = goiYChoManHinh('/ban-hang', can, 'Nước ngọt Pepsi lon 330ml')
    expect(pos[0]).toBe('Phím tắt khi bán hàng')
    expect(pos).toContain('Giá Nước ngọt Pepsi lon 330ml?')
    expect(goiYChoManHinh('/tong-quan', can, undefined)).not.toContain('Doanh thu hôm nay?')
    expect(goiYChoManHinh('/tong-quan', can, undefined)).not.toContain('Nên nhập hàng gì?')
    expect(goiYChoManHinh('/tong-quan', () => true, undefined)).toContain('Doanh thu hôm nay?')
    expect(goiYChoManHinh('/giao-dich/nhap-hang', () => true, undefined)).toContain('Nhập hàng thế nào?')
    // chưa có hàng mẫu → bỏ câu có tên hàng
    expect(goiYChoManHinh('/ban-hang', can, undefined).some((c) => c.startsWith('Giá '))).toBe(false)
    expect(goiYChoManHinh('/ban-hang', can, 'x').length).toBeLessThanOrEqual(6)
  })
})
