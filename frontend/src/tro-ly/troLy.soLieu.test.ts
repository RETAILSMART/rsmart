/**
 * Trợ lý RSMart — đợt C2 (số liệu kinh doanh + AI) chạy trên API giả lập thật. Mỗi con số trợ lý nói được đối chiếu với
 * chính API báo cáo mà màn hình dùng (cùng khoảng ngày) — trợ lý không tự tính số khác màn hình.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../api/client.ts'
import type { ItemResponse, Quyen, TaiKhoanHienTai } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { addDays } from '../domain/date.ts'
import { formatVnd } from '../domain/money.ts'
import { serverToday } from '../nghiep-vu/handlers/http.ts'
import { type TroLyApi, troLyApi } from './api.ts'
import { hoi, type KetQua, type MoiTruong } from './engine.ts'
import { docKhoangNgay, kyTruoc, noiTuongLai } from './thoiGian.ts'
import { tokenize } from './nlu/normalize.ts'
import type { Khoi } from './types.ts'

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

const tu = (q: string) => tokenize(q)

describe('Trợ lý — đọc khoảng thời gian', () => {
  const H = '2026-12-06' // Chủ nhật
  it('hôm nay / hôm qua / tuần / tháng / số ngày / ngày cụ thể', () => {
    const k = (q: string) => {
      const r = docKhoangNgay(tu(q), H, 'hom-nay')
      return [r.tuNgay, r.denNgay]
    }
    expect(k('doanh thu')).toEqual([H, H])
    expect(k('doanh thu hom qua')).toEqual(['2026-12-05', '2026-12-05'])
    expect(k('tuần này bán được bao nhiêu')).toEqual(['2026-11-30', H])
    expect(k('tuần trước')).toEqual(['2026-11-23', '2026-11-29'])
    expect(k('tháng này')).toEqual(['2026-12-01', H])
    expect(k('tháng trước')).toEqual(['2026-11-01', '2026-11-30'])
    expect(k('tháng 11')).toEqual(['2026-11-01', '2026-11-30'])
    expect(k('tháng 12')).toEqual(['2026-12-01', H]) // không vượt hôm nay
    expect(k('7 ngày qua')).toEqual(['2026-11-30', H])
    expect(k('30 ngày gần đây')).toEqual(['2026-11-07', H])
    expect(k('ngày 12/11')).toEqual(['2026-11-12', '2026-11-12'])
    expect(k('từ 1/11 đến 10/11')).toEqual(['2026-11-01', '2026-11-10'])
    expect(k('25/12')).toEqual(['2025-12-25', '2025-12-25']) // chưa tới → năm trước
    expect(k('năm nay')).toEqual(['2026-01-01', H])
  })

  it('mặc định theo câu hỏi, kỳ trước cùng độ dài, câu nói tương lai', () => {
    expect(docKhoangNgay(tu('bán chạy'), H, '7-ngay').coNoi).toBe(false)
    const t = docKhoangNgay(tu('tuần này'), H, 'hom-nay')
    expect([kyTruoc(t).tuNgay, kyTruoc(t).denNgay]).toEqual(['2026-11-23', '2026-11-29'])
    expect(noiTuongLai(tu('ngày mai bán được bao nhiêu'))).toBe(true)
    expect(noiTuongLai(tu('đang có khuyến mãi gì'))).toBe(false)
  })
})

describe('Trợ lý — số liệu kinh doanh (khớp API báo cáo)', () => {
  it('doanh thu hôm qua / tháng này của quản lý = báo cáo bán hàng; có lãi gộp', async () => {
    const env = await moiTruong('QUAN_LY')
    const homQua = addDays(env.homNay, -1)
    const bc = (await troLyApi.baoCaoBanHang({ tuNgay: homQua, denNgay: homQua })).tongHop
    const kq = await hoi('doanh thu hôm qua bao nhiêu', env)
    expect(kq.yDinh).toBe('sl-doanh-thu')
    expect(chu(kq)).toContain(formatVnd(bc.doanhThuThuan))
    expect(chu(kq)).toContain('Lãi gộp')

    const thang = docKhoangNgay(tu('tháng này'), env.homNay, 'hom-nay')
    const bcThang = (await troLyApi.baoCaoBanHang({ tuNgay: thang.tuNgay, denNgay: thang.denNgay })).tongHop
    const kq2 = await hoi('thang nay ban duoc bn tien', env)
    expect(kq2.yDinh).toBe('sl-doanh-thu')
    expect(chu(kq2)).toContain(formatVnd(bcThang.doanhThuThuan))
    if (bcThang.coMoPhong) expect(chu(kq2)).toContain('mô phỏng')
  })

  it('thu ngân: doanh thu / lợi nhuận bị từ chối (không có quyền xem báo cáo)', async () => {
    const env = await moiTruong('THU_NGAN')
    for (const c of [
      'doanh thu hôm nay',
      'lãi tháng này',
      'hàng nào bán chạy nhất',
      'quỹ tiền mặt còn bao nhiêu',
    ])
      expect(chu(await hoi(c, env)), c).toMatch(/cần quyền/)
  })

  it('lợi nhuận tuần này: lãi gộp + biên, top mặt hàng lãi nhiều nhất = báo cáo hàng hóa', async () => {
    const env = await moiTruong('CHU_CUA_HANG')
    const k = docKhoangNgay(tu('tuần này'), env.homNay, 'hom-nay')
    const [bc, top] = await Promise.all([
      troLyApi.baoCaoBanHang({ tuNgay: k.tuNgay, denNgay: k.denNgay }),
      troLyApi.baoCaoHangHoa({ tuNgay: k.tuNgay, denNgay: k.denNgay, orderBy: 'laiGop', pageSize: 5 }),
    ])
    const kq = await hoi('lợi nhuận tuần này', env)
    expect(kq.yDinh).toBe('sl-loi-nhuan')
    expect(chu(kq)).toContain(formatVnd(bc.tongHop.laiGop ?? -1))
    if (top.data[0]) expect(chu(kq)).toContain(top.data[0].tenSanPham)
  })

  it('bán chạy 7 ngày = báo cáo hàng hóa theo doanh thu; bán chậm có số hàng không bán', async () => {
    const env = await moiTruong('QUAN_LY')
    const k = docKhoangNgay([], env.homNay, '7-ngay')
    const top = await troLyApi.baoCaoHangHoa({
      tuNgay: k.tuNgay,
      denNgay: k.denNgay,
      orderBy: 'doanhThu',
      pageSize: 10,
    })
    const kq = await hoi('top 10 hàng bán chạy', env)
    expect(kq.yDinh).toBe('sl-ban-chay')
    if (top.data[0]) expect(chu(kq)).toContain(top.data[0].tenSanPham)
    const cham = await hoi('hàng nào bán chậm', env)
    expect(cham.yDinh).toBe('sl-ban-cham')
    expect(chu(cham)).toMatch(/không bán được cái nào/)
  })

  it('công nợ nhà cung cấp = tổng của danh sách nhà cung cấp; thu ngân bị từ chối', async () => {
    const env = await moiTruong('THU_KHO')
    const r = await troLyApi.nhaCungCapList({ conNo: true, pageSize: 100 })
    const kq = await hoi('đang nợ ncc bao nhiêu tiền', env)
    expect(kq.yDinh).toBe('sl-cong-no-ncc')
    expect(chu(kq)).toContain(r.meta.tongHop.soConNo ? formatVnd(r.meta.tongHop.tongCongNo) : 'không nợ')
    expect(chu(await hoi('đang nợ ncc bao nhiêu tiền', await moiTruong('THU_NGAN')))).toMatch(/cần quyền/)
  })

  it('sổ quỹ hôm nay = sổ quỹ theo từng quỹ', async () => {
    const env = await moiTruong('QUAN_LY')
    const tm = await troLyApi.soQuy({
      loaiQuy: 'TIEN_MAT',
      tuNgay: env.homNay,
      denNgay: env.homNay,
      trangThai: 'HOAN_THANH',
      pageSize: 1,
    })
    const kq = await hoi('tồn quỹ tiền mặt bao nhiêu', env)
    expect(kq.yDinh).toBe('sl-so-quy')
    expect(chu(kq)).toContain(formatVnd(tm.meta.tongHop.tonCuoiKy))
  })

  it('ca của thu ngân: chưa mở ca → hướng dẫn; mở ca → số của ca', async () => {
    const env = await moiTruong('THU_NGAN')
    const chua = await hoi('ca này bán được bao nhiêu', env)
    expect(chua.yDinh).toBe('sl-ca')
    expect(chu(chua)).toMatch(/chưa mở ca/)
    await apiSend('POST', '/ca-lam-viec', { tienDauCa: 500_000, ghiChu: null })
    const co = await hoi('tiền trong két bao nhiêu', env)
    expect(co.yDinh).toBe('sl-ca')
    expect(chu(co)).toContain(formatVnd(500_000))
  })

  it('đơn đặt quá hẹn và khách hỏi hết hàng khớp API nhắc việc / báo cáo', async () => {
    const env = await moiTruong('QUAN_LY')
    const nv = await troLyApi.datHangNhacViec()
    const dh = await hoi('có đơn đặt nào quá hẹn không', env)
    expect(dh.yDinh).toBe('sl-dat-hang')
    expect(chu(dh)).toContain(`Quá giờ hẹn: ${nv.quaHen} đơn`)
    const k = docKhoangNgay(tu('tuần này'), env.homNay, 'hom-nay')
    const kh = await troLyApi.khachHoi({ tuNgay: k.tuNgay, denNgay: k.denNgay })
    const r = await hoi('tuần này khách hỏi những món nào mà hết', env)
    expect(r.yDinh).toBe('sl-khach-hoi')
    expect(chu(r)).toContain(`**${kh.tongLan}** lần`)
  })

  it('hỏi doanh thu ngày mai → chỉ sang dự báo', async () => {
    const env = await moiTruong('QUAN_LY')
    const kq = await hoi('ngày mai doanh thu bao nhiêu', env)
    expect(kq.yDinh).toBe('sl-doanh-thu')
    expect(chu(kq)).toContain('/ai/du-bao')
  })
})

describe('Trợ lý — AI (envelope chỉ đọc)', () => {
  it('đề xuất nhập hàng = danh sách AI-04 chờ duyệt, có thời điểm AI chạy + nhãn mô phỏng', async () => {
    const env = await moiTruong('QUAN_LY')
    const r = await troLyApi.aiDeXuatNhap()
    const n = r.data.flatMap((g) => g.records).length
    const kq = await hoi('nên nhập hàng gì', env)
    expect(kq.yDinh).toBe('ai-nhap-hang')
    expect(chu(kq)).toMatch(/Cập nhật .* · số bán tới/)
    if (n) expect(chu(kq)).toContain(`**${n}** mặt hàng`)
    if (r.meta.envelope.isSynthetic) expect(chu(kq)).toContain('Số liệu ước tính')
  })

  it('đề xuất giảm giá, cảnh báo tồn, hiệu quả KM, vận hành AI trả lời không lỗi', async () => {
    const env = await moiTruong('CHU_CUA_HANG')
    for (const [c, id] of [
      ['nên giảm giá lô nào', 'ai-giam-gia'],
      ['món nào có nguy cơ hết hàng', 'ai-canh-bao'],
      ['khuyến mãi vừa rồi có lãi không', 'ai-hieu-qua-km'],
      ['ai chạy lần cuối lúc nào', 'ai-van-hanh'],
    ] as const) {
      const kq = await hoi(c, env)
      expect(kq.yDinh, c).toBe(id)
      expect(chu(kq), c).not.toMatch(/Chưa lấy được số liệu|Có lỗi/)
      // Trả lời ngắn, lời thường — không lộ cảnh báo kỹ thuật của lớp AI (chủ dự án yêu cầu 11/12/2026)
      expect(chu(kq), c).not.toMatch(
        /\b(R10-\d+|F-\d{2}|INV-\d{2})\b|Cau_hinh@|RSMART_MONGO|CHO_PHE_DUYET|P90|AI chỉ đề xuất/,
      )
    }
    const cb = await troLyApi.aiCanhBao({ mucDo: 'STOCKOUT_RISK', pageSize: 1 })
    expect(chu(await hoi('rủi ro hết hàng', env))).toContain(
      `Nguy cơ hết hàng: ${cb.meta.tongHop.STOCKOUT_RISK ?? 0} mặt hàng`,
    )
  })

  it('dự báo một mặt hàng và dự báo chung theo nhóm', async () => {
    const env = await moiTruong('QUAN_LY')
    const sp = await hoi('dự báo coca lon 330ml tuần tới', env)
    expect(sp.yDinh).toBe('ai-du-bao-sp')
    expect(chu(sp)).toContain('Nước ngọt có gas Coca-Cola lon 330ml')
    const chung = await hoi('dự báo bán 7 ngày tới', env)
    expect(chung.yDinh).toBe('ai-du-bao-sp')
    expect(chu(chung)).toMatch(/Nhóm hàng/)
  })

  it('thu ngân không có quyền AI → từ chối; module chạy ngầm → nói rõ, không bịa đề xuất', async () => {
    expect(chu(await hoi('nên nhập hàng gì', await moiTruong('THU_NGAN')))).toMatch(/cần quyền/)
    await moiTruong('QUAN_LY')
    const that = await troLyApi.aiDeXuatNhap()
    const api: TroLyApi = {
      ...troLyApi,
      aiDeXuatNhap: async () => ({
        data: [],
        meta: { ...that.meta, cheDo: { cheDo: 'NGAM', macDinh: true } },
      }),
    }
    const kq = await hoi('nên nhập hàng gì', await moiTruong('THU_KHO', api))
    expect(chu(kq)).toMatch(/chạy ngầm/)
  })
})
