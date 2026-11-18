/**
 * Lịch sử bán MÔ PHỎNG (RSMART_DEMO_HISTORY, mặc định bật) — lỗi 18/11/2026: sau `init-db --ban-that` ngày khởi tạo = hôm nay,
 * khoảng 90 ngày cần lấy vượt cuối file nguồn (31/08/2026) → buildDemoHistory ném lỗi → Tổng quan, AI › Dự báo trả 500.
 * Nay: chế độ bán thật (không còn mặt hàng MO_PHONG) không dựng lịch sử mô phỏng; dựng lỗi thì bỏ qua, API vẫn trả dữ liệu.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chuyenSangBanThat } from '../src/banThat.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let cookie: string
const prevFlag = process.env.RSMART_DEMO_HISTORY

beforeAll(async () => {
  process.env.RSMART_DEMO_HISTORY = 'true' // như máy chủ thật: bật mặc định
  be = await startBackend('rsmart_test_lich_su_mo_phong', { frozenAi: true })
  cookie = await login(be.app, 'chu_cua_hang')
})
afterAll(async () => {
  process.env.RSMART_DEMO_HISTORY = prevFlag
  await be?.close()
})

const get = (url: string) => be.app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { cookie } })
const doanhThu30Ngay = async () => {
  const res = await get('/bao-cao/tong-quan')
  expect(res.statusCode, res.body).toBe(200)
  return (res.json().data.doanhThu30Ngay as Array<{ doanhThu: number }>).reduce((s, d) => s + d.doanhThu, 0)
}
const setNgayKhoiTao = (ngay: string) =>
  be.db.collection('Cau_hinh').updateOne({}, { $set: { ngayKhoiTao: ngay } })

describe('Lịch sử bán mô phỏng', () => {
  it('dữ liệu demo: Tổng quan có doanh thu mô phỏng', async () => {
    expect(await doanhThu30Ngay()).toBeGreaterThan(0)
  })

  it('ngày khởi tạo vượt khoảng của file nguồn → bỏ qua lịch sử, Tổng quan và AI › Dự báo vẫn trả 200', async () => {
    await setNgayKhoiTao('2026-11-20')
    expect(await doanhThu30Ngay()).toBe(0)
    const duBao = await get('/ai/du-bao')
    expect(duBao.statusCode, duBao.body).toBe(200)
    await setNgayKhoiTao('2026-11-12') // đổi lại → dựng lại (không giữ kết quả cũ)
    expect(await doanhThu30Ngay()).toBeGreaterThan(0)
  })

  it('chế độ bán thật: không trình bày doanh số mô phỏng, Tổng quan trả 200', async () => {
    await chuyenSangBanThat(be.db, be.client, { now: new Date('2026-11-13T01:00:00Z') })
    await setNgayKhoiTao('2026-11-12') // khoảng ngày vẫn hợp lệ — tắt là do chế độ bán thật, không phải do lỗi
    expect(await doanhThu30Ngay()).toBe(0)
    const duBao = await get('/ai/du-bao')
    expect(duBao.statusCode, duBao.body).toBe(200)
  })
})
