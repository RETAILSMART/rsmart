/**
 * Trợ lý RSMart · C3 — Claude API dự phòng trên backend thật (MongoDB), với client Claude GIẢ (không gọi mạng):
 * công cụ chỉ đọc chạy bằng phiên người hỏi (đúng quyền), chỉ đưa công cụ người hỏi được dùng, không gửi tên người hỏi
 * và số điện thoại, bỏ trường cá nhân khỏi kết quả, giới hạn lượt / ngày và / phút, chặn khác nguồn, lỗi Claude → thông
 * báo tiếng Việt, tắt khi không có khóa.
 */
import type Anthropic from '@anthropic-ai/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serverToday } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import { cheSoDienThoai, lamSach } from '../src/troLy/anDanh.ts'
import {
  GioiHanLuot,
  loadTroLyConfig,
  SO_VONG_TOI_DA,
  taoTroLyClaude,
  type TaoTinNhan,
  type TroLyClaudeConfig,
} from '../src/troLy/claude.ts'
import { chayCongCu, congCuTheoTen } from '../src/troLy/congCu.ts'
import { login, startBackend, type TestBackend } from './harness.ts'

type Params = Anthropic.MessageCreateParamsNonStreaming

/** Phản hồi giả của Messages API. */
function phanHoi(p: Params, content: Anthropic.ContentBlock[], n: number): Anthropic.Message {
  return {
    id: `msg_${n}`,
    type: 'message',
    role: 'assistant',
    model: p.model,
    content,
    stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as Anthropic.Message
}
const chu = (text: string) => ({ type: 'text', text, citations: null }) as unknown as Anthropic.ContentBlock
const goiCC = (id: string, name: string, input: Record<string, unknown>) =>
  ({ type: 'tool_use', id, name, input, caller: { type: 'direct' } }) as unknown as Anthropic.ContentBlock

const CFG: TroLyClaudeConfig = {
  apiKey: 'khoa-gia',
  bat: true,
  model: 'claude-haiku-5-5',
  gioiHanNgay: 200,
  gioiHanPhutMoiNguoi: 5,
}

let be: TestBackend
/** Kịch bản của Claude giả cho từng lượt gọi (lượt vượt quá dùng bước cuối); ghi lại mọi yêu cầu gửi đi. */
let kichBan: Array<(p: Params) => Anthropic.ContentBlock[]> = []
let yeuCau: Params[] = []
const taoTinNhan: TaoTinNhan = async (p) => {
  yeuCau.push(structuredClone(p))
  const buoc = kichBan[Math.min(yeuCau.length - 1, kichBan.length - 1)] as (
    p: Params,
  ) => Anthropic.ContentBlock[]
  return phanHoi(p, buoc(p), yeuCau.length)
}
const troLy = taoTroLyClaude(CFG, { taoTinNhan })
let cookieChu = ''
let cookieThuNgan = ''

beforeAll(async () => {
  be = await startBackend('rsmart_test_tro_ly', { troLy })
  cookieChu = await login(be.app, 'chu_cua_hang')
  cookieThuNgan = await login(be.app, 'thu_ngan_1')
})
afterAll(async () => be?.close())

const hoi = (cookie: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  be.app.inject({ method: 'POST', url: '/api/v1/tro-ly/hoi', headers: { cookie, ...headers }, payload })

describe('C3 — trạng thái và đăng nhập', () => {
  it('chưa đăng nhập → 401; đăng nhập → trạng thái có lượt còn lại', async () => {
    const r0 = await be.app.inject({ method: 'GET', url: '/api/v1/tro-ly/trang-thai' })
    expect(r0.statusCode).toBe(401)
    const r1 = await be.app.inject({
      method: 'GET',
      url: '/api/v1/tro-ly/trang-thai',
      headers: { cookie: cookieThuNgan },
    })
    expect(r1.statusCode).toBe(200)
    expect(r1.json()).toMatchObject({
      data: { claude: { bat: true, model: 'claude-haiku-5-5', gioiHanNgay: 200 } },
    })
    const r2 = await hoi('', { cauHoi: 'doanh thu' })
    expect(r2.statusCode).toBe(401)
  })

  it('không có khóa / tắt → bat=false, hỏi → 503', async () => {
    expect(loadTroLyConfig({ ANTHROPIC_API_KEY: '' }).bat).toBe(false)
    expect(loadTroLyConfig({ ANTHROPIC_API_KEY: 'k', RSMART_TRO_LY_CLAUDE: 'off' }).bat).toBe(false)
    expect(loadTroLyConfig({ ANTHROPIC_API_KEY: 'k' })).toMatchObject({
      bat: true,
      model: 'claude-haiku-5-5',
    })
    const tat = taoTroLyClaude({ ...CFG, apiKey: null, bat: false })
    expect(tat.bat).toBe(false)
    await expect(
      tat.hoi(
        { maNguoiDung: 'x', tenVaiTro: 'Thu ngân', quyen: [] },
        { cauHoi: 'a', lichSu: [], duongDan: '/' },
        async () => ({
          status: 200,
          body: null,
        }),
      ),
    ).rejects.toMatchObject({ status: 503, code: 'TRO_LY_CLAUDE_TAT' })
  })

  it('chặn yêu cầu từ trang khác nguồn, câu hỏi rỗng / quá dài', async () => {
    expect((await hoi(cookieChu, { cauHoi: 'x' }, { origin: 'https://ke-gian.example' })).statusCode).toBe(
      403,
    )
    expect((await hoi(cookieChu, { cauHoi: '   ' })).statusCode).toBe(400)
    expect((await hoi(cookieChu, { cauHoi: 'a'.repeat(501) })).statusCode).toBe(400)
  })
})

describe('C3 — công cụ chỉ đọc theo quyền người hỏi', () => {
  it('chủ cửa hàng: Claude gọi báo cáo bán hàng → số đúng của API, không gửi tên / SĐT, có nút mở màn hình', async () => {
    const homNay = serverToday()
    yeuCau = []
    kichBan = [
      () => [goiCC('t1', 'bao_cao_ban_hang', { tuNgay: homNay, denNgay: homNay })],
      () => [chu('Hôm nay bán được **...** (gồm dữ liệu mô phỏng).')],
    ]
    const r = await hoi(cookieChu, {
      cauHoi: 'tính giúp tổng tiền hôm nay, gọi lại cho tôi số 0905 123 456',
      lichSu: [
        { vai: 'tro-ly', noiDung: 'tin đầu của trợ lý bị bỏ' },
        { vai: 'nguoi', noiDung: 'giá coca bao nhiêu' },
        { vai: 'tro-ly', noiDung: 'Coca lon 10.000 ₫' },
      ],
      duongDan: '/bao-cao/ban-hang',
    })
    expect(r.statusCode).toBe(200)
    const data = r.json().data
    expect(data.traLoi).toContain('Hôm nay bán được')
    expect(data.congCu).toEqual(['bao_cao_ban_hang'])
    expect(data.manHinh).toEqual([{ nhan: 'Báo cáo bán hàng', duongDan: '/bao-cao/ban-hang' }])
    expect(data.conLaiHomNay).toBeLessThan(200)

    expect(yeuCau).toHaveLength(2)
    const dau = yeuCau[0] as Params
    expect(dau.model).toBe('claude-haiku-5-5')
    expect(dau).not.toHaveProperty('temperature')
    expect(dau.output_config).toEqual({ effort: 'low' })
    const ten = (dau.tools ?? []).map((t) => (t as Anthropic.Tool).name)
    expect(ten).toContain('bao_cao_ban_hang')
    expect(ten).toContain('ai_de_xuat')
    for (const t of dau.tools ?? []) expect((t as Anthropic.Tool).strict).toBe(true)
    const sys = JSON.stringify(dau.system)
    expect(sys).toContain('Chủ cửa hàng')
    expect(sys).not.toMatch(/chu_cua_hang/)
    const tin = JSON.stringify(dau.messages)
    expect(tin).not.toContain('0905 123 456')
    expect(tin).toContain('[số điện thoại]')
    expect(tin).not.toContain('tin đầu của trợ lý bị bỏ')
    expect((dau.messages[0] as Anthropic.MessageParam).role).toBe('user')

    // kết quả công cụ = đúng số của API báo cáo (cùng phiên)
    const api = await be.app.inject({
      method: 'GET',
      url: `/api/v1/bao-cao/ban-hang?tuNgay=${homNay}&denNgay=${homNay}&nhom=ngay`,
      headers: { cookie: cookieChu },
    })
    const tongApi = api.json().data.tongHop
    const ketQua = ((yeuCau[1] as Params).messages.at(-1)?.content as Anthropic.ToolResultBlockParam[])[0]
    expect(ketQua?.is_error).toBeUndefined()
    const tongCongCu = JSON.parse(String(ketQua?.content)).data.tongHop
    expect(tongCongCu.doanhThuThuan).toBe(tongApi.doanhThuThuan)
    expect(tongCongCu.laiGop).toBe(tongApi.laiGop)
  })

  it('thu ngân: không được đưa công cụ báo cáo / AI / sổ quỹ; Claude gọi bừa → "Công cụ không có."', async () => {
    yeuCau = []
    kichBan = [
      () => [goiCC('t1', 'bao_cao_ban_hang', { tuNgay: '2026-11-01', denNgay: '2026-11-13' })],
      () => [chu('Vai trò của bạn chưa có quyền xem doanh thu.')],
    ]
    const r = await hoi(cookieThuNgan, { cauHoi: 'tháng này lời lỗ sao rồi' })
    expect(r.statusCode).toBe(200)
    const ten = ((yeuCau[0] as Params).tools ?? []).map((t) => (t as Anthropic.Tool).name)
    expect(ten).not.toContain('bao_cao_ban_hang')
    expect(ten).not.toContain('ai_de_xuat')
    expect(ten).not.toContain('so_quy')
    expect(ten).not.toContain('cong_no_nha_cung_cap')
    expect(ten).toContain('tim_hang_hoa')
    const kq = ((yeuCau[1] as Params).messages.at(-1)?.content as Anthropic.ToolResultBlockParam[])[0]
    expect(kq).toMatchObject({ is_error: true, content: 'Công cụ không có.' })
    expect(r.json().data.manHinh).toEqual([])
    // bài hướng dẫn trong prompt: chỉ bài thu ngân xem được
    const sys = JSON.stringify((yeuCau[0] as Params).system)
    expect(sys).toContain('Bán hàng tại quầy thế nào?')
    expect(sys).not.toContain('/thiet-lap/sao-luu')
  })

  it('thu ngân xem hàng: giá vốn bị máy chủ ẩn trong kết quả công cụ (theo quyền)', async () => {
    const goiThuNgan = async (duongDan: string, query?: Record<string, unknown>) => {
      const qs = new URLSearchParams(
        Object.entries(query ?? {}).flatMap(([k, v]) =>
          v === undefined || v === null ? [] : [[k, String(v)]],
        ),
      )
      const res = await be.app.inject({
        method: 'GET',
        url: `/api/v1${duongDan}?${qs}`,
        headers: { cookie: cookieThuNgan },
      })
      return { status: res.statusCode, body: res.json() as unknown }
    }
    const tim = await chayCongCu(
      congCuTheoTen('tim_hang_hoa')!,
      { tuKhoa: 'coca', tonKho: null, hanDung: null },
      goiThuNgan,
    )
    expect(tim.loi).toBe(false)
    expect(tim.noiDung).not.toMatch(/giaVon/)
    const so = await chayCongCu(
      congCuTheoTen('bao_cao_ban_hang')!,
      { tuNgay: '2026-11-01', denNgay: '2026-11-13' },
      goiThuNgan,
    )
    expect(so).toMatchObject({ loi: true })
    expect(so.noiDung).toContain('KHÔNG CÓ QUYỀN')
  })

  it('vòng cuối buộc trả lời bằng chữ (tool_choice none) khi Claude cứ gọi công cụ', async () => {
    yeuCau = []
    kichBan = [
      (p) => (p.tool_choice?.type === 'none' ? [chu('Xong.')] : [goiCC('t', 'khuyen_mai_dang_ap_dung', {})]),
    ]
    const r = await hoi(cookieChu, { cauHoi: 'có khuyến mại gì' })
    expect(r.statusCode).toBe(200)
    expect(yeuCau).toHaveLength(SO_VONG_TOI_DA)
    expect(yeuCau.at(-1)?.tool_choice).toEqual({ type: 'none' })
    expect(r.json().data.traLoi).toBe('Xong.')
  })

  it('lỗi gọi Claude → 502 thông báo tiếng Việt, không lộ khóa', async () => {
    const loi = taoTroLyClaude(CFG, {
      taoTinNhan: async () => {
        throw new Error('sk-ant-bi-mat')
      },
    })
    const be2 = await startBackend('rsmart_test_tro_ly_loi', { troLy: loi })
    try {
      const c = await login(be2.app, 'quan_ly')
      const r = await be2.app.inject({
        method: 'POST',
        url: '/api/v1/tro-ly/hoi',
        headers: { cookie: c },
        payload: { cauHoi: 'abc' },
      })
      expect(r.statusCode).toBe(502)
      expect(r.json().error.code).toBe('TRO_LY_CLAUDE_LOI')
      expect(r.body).not.toContain('sk-ant')
    } finally {
      await be2.close()
    }
  })
})

describe('C3 — giới hạn lượt và ẩn danh', () => {
  it('tối đa N câu / ngày (cả cửa hàng), 5 câu / phút / người; sang ngày mới đếm lại', () => {
    const g = new GioiHanLuot(3, 2)
    g.giu('a', '2026-12-06', 0)
    g.giu('a', '2026-12-06', 1000)
    expect(() => g.giu('a', '2026-12-06', 2000)).toThrow(/nhanh quá/)
    g.giu('b', '2026-12-06', 2000)
    expect(g.conLai('2026-12-06')).toBe(0)
    expect(() => g.giu('c', '2026-12-06', 3000)).toThrow(/hết 3 lượt/)
    expect(g.conLai('2026-12-07')).toBe(3)
    g.giu('c', '2026-12-07', 90_000)
    expect(g.conLai('2026-12-07')).toBe(2)
  })

  it('bỏ trường cá nhân, che số điện thoại, rút gọn danh sách dài', () => {
    const sach = lamSach({
      maHoaDon: 'HD000123',
      tenKhachHang: 'Nguyễn Văn A',
      soDienThoai: '0905123456',
      nguoiTao: { hoTen: 'Thu ngân B' },
      ghiChu: 'khách dặn gọi 0905 123 456',
      moTa: 'liên hệ +84 905 123 456',
      maSKU: 'SP000201',
      lo: 'LH202611_0001',
      dong: Array.from({ length: 20 }, (_, i) => i),
    }) as Record<string, unknown>
    expect(sach).not.toHaveProperty('tenKhachHang')
    expect(sach).not.toHaveProperty('soDienThoai')
    expect(sach).not.toHaveProperty('nguoiTao')
    expect(sach).not.toHaveProperty('ghiChu')
    expect(sach.moTa).toBe('liên hệ [số điện thoại]')
    expect(sach.maHoaDon).toBe('HD000123')
    expect(sach.maSKU).toBe('SP000201')
    expect(sach.lo).toBe('LH202611_0001')
    expect((sach.dong as unknown[]).length).toBe(16)
    expect(cheSoDienThoai('gọi 0905.123.456 nhé')).toBe('gọi [số điện thoại] nhé')
    expect(cheSoDienThoai('doanh thu 1.705.183.090 ₫')).toBe('doanh thu 1.705.183.090 ₫')
  })
})

describe('C3 — lưu khóa Claude', () => {
  it('ghi / thay / xóa dòng ANTHROPIC_API_KEY, giữ dòng khác, quyền 600', async () => {
    const { mkdtempSync, readFileSync, statSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const { ghiKhoaClaude, khoaHopLe } = await import('../src/troLy/khoa.ts')
    const f = path.join(mkdtempSync(path.join(tmpdir(), 'rsmart-khoa-')), '.env.local')
    writeFileSync(f, 'RSMART_SESSION_SECRET=abc\n')
    ghiKhoaClaude(f, 'sk-ant-khoa-thu-1234567890')
    ghiKhoaClaude(f, 'sk-ant-khoa-thu-0987654321')
    const s = readFileSync(f, 'utf8')
    expect(s.match(/ANTHROPIC_API_KEY=/g)).toHaveLength(1)
    expect(s).toContain('ANTHROPIC_API_KEY=sk-ant-khoa-thu-0987654321')
    expect(s).toContain('RSMART_SESSION_SECRET=abc')
    expect(statSync(f).mode & 0o777).toBe(0o600)
    ghiKhoaClaude(f, null)
    expect(readFileSync(f, 'utf8')).toBe('RSMART_SESSION_SECRET=abc\n')
    expect(khoaHopLe('sk-ant-api03-abcDEF_123-xyz7890')).toBe(true)
    expect(khoaHopLe('khoa co khoang trang')).toBe(false)
  })
})
