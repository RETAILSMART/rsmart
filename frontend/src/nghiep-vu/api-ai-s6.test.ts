/**
 * Phase 6 · S6 — chủ dự án chốt 18/11/2026: đề xuất AI-02/03/04 chạy NGẦM (mặc định khi AI đã chạy trên hóa đơn thật)
 * tới khi quản lý bật từng module; máy chủ chạy AI + nút "Chạy AI ngay"; mô hình huấn luyện lại chỉ bật được khi đạt
 * ≥ 8 tuần; cảnh báo vận hành lên chuông.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { AiDeXuatNhapNhom, AiTongQuan, AiVanHanh, CauHinh, ItemResponse } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { fakeRunner, useS6Sources } from '../test/aiS6Sources.ts'
import { collection } from './db.ts'
import { setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

const tongQuan = async () => (await apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan')).data
const vanHanh = async () => (await apiGet<ItemResponse<AiVanHanh>>('/ai/van-hanh')).data
const genAt = async () =>
  ((await fixtureExtraSource.envelope('AI-03')) as { generatedAt: string }).generatedAt
const approve03 = async () =>
  apiSend('POST', '/ai/de-xuat/AI-03/duyet', {
    generatedAt: await genAt(),
    maBanGhi: 'LH202610_0609',
    phanTramGiam: '10',
  })

describe('Chế độ ngầm / hiện (S6)', () => {
  it('dữ liệu mô phỏng (bản demo): mặc định HIỆN — duyệt bình thường', async () => {
    await useS6Sources({})
    const t = await tongQuan()
    expect(t.cheDo['AI-03']).toEqual({ cheDo: 'HIEN', macDinh: true })
    await expect(approve03()).resolves.toBeTruthy()
  })

  it('AI đã chạy trên hóa đơn thật: mặc định NGẦM — khóa duyệt, nhân viên không thấy, chuông không đếm', async () => {
    await useS6Sources({ realData: true })
    const t = await tongQuan()
    expect(t.cheDo).toEqual({
      'AI-02': { cheDo: 'NGAM', macDinh: true },
      'AI-03': { cheDo: 'NGAM', macDinh: true },
      'AI-04': { cheDo: 'NGAM', macDinh: true },
    })
    expect([t.choDuyet.giamGia, t.choDuyet.nhapHang, t.canhBaoUuTien]).toEqual([0, 0, 0])
    await expect(approve03()).rejects.toMatchObject({ code: 'AI_DANG_CHAY_NGAM' })
    // chủ cửa hàng (người duyệt AI) vẫn xem để so với thực tế
    const owner = await apiGet<ItemResponse<AiDeXuatNhapNhom[]>>('/ai/de-xuat-nhap-hang', { cheDo: 'tat-ca' })
    expect(owner.data.length).toBeGreaterThan(0)
    setDemoVaiTro('THU_KHO')
    const staff = await apiGet<ItemResponse<AiDeXuatNhapNhom[]>>('/ai/de-xuat-nhap-hang', { cheDo: 'tat-ca' })
    expect(staff.data).toEqual([])
  })

  it('S8 khởi động (mô phỏng + < 28 ngày hóa đơn): mặc định NGẦM như khi chạy trên hóa đơn thật', async () => {
    await useS6Sources({ khoiDong: true })
    const t = await tongQuan()
    expect(t.cheDo['AI-02']).toEqual({ cheDo: 'NGAM', macDinh: true })
    expect(t.cheDo['AI-04']).toEqual({ cheDo: 'NGAM', macDinh: true })
    await expect(approve03()).rejects.toMatchObject({ code: 'AI_DANG_CHAY_NGAM' })
    await apiSend('PUT', '/cau-hinh/che-do-ai', { module: 'AI-03', cheDo: 'HIEN' })
    await expect(approve03()).resolves.toBeTruthy() // quản lý vẫn bật được từng module
  })

  it('quản lý bật HIỆN cho AI-03 → duyệt được; có nhật ký; thủ kho không đổi được', async () => {
    await useS6Sources({ realData: true })
    const cfg = (
      await apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/che-do-ai', { module: 'AI-03', cheDo: 'HIEN' })
    ).data
    expect(cfg.ai.cheDoHienThi).toEqual({ ai03: 'HIEN' })
    expect((await tongQuan()).cheDo['AI-03']).toEqual({ cheDo: 'HIEN', macDinh: false })
    await expect(approve03()).resolves.toBeTruthy()
    const log = (await collection('Audit_log')).find((a) => a.hanhDong === 'DOI_CHE_DO_AI')
    expect(log?.sau).toEqual({ module: 'AI-03', cheDo: 'HIEN' })
    setDemoVaiTro('THU_KHO')
    await expect(
      apiSend('PUT', '/cau-hinh/che-do-ai', { module: 'AI-03', cheDo: 'NGAM' }),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('Vận hành AI (S6)', () => {
  it('bản demo: không có bộ chạy AI → "Chạy AI ngay" báo không chạy được', async () => {
    await useS6Sources({})
    expect((await vanHanh()).luotChay).toBeNull()
    await expect(apiSend('POST', '/ai/chay', { loai: 'HANG_NGAY' })).rejects.toMatchObject({
      code: 'AI_KHONG_CHAY_DUOC',
    })
  })

  it('máy chủ: chạy ngay → đang chạy; lượt thứ hai bị từ chối', async () => {
    const runner = fakeRunner()
    await useS6Sources({ runner })
    await apiSend('POST', '/ai/chay', { loai: 'HANG_NGAY' })
    expect(runner.calls).toHaveLength(1)
    expect(runner.calls[0]).toMatch(/^HANG_NGAY:/)
    expect((await vanHanh()).luotChay?.dangChay).toBe(true)
    await expect(apiSend('POST', '/ai/chay', { loai: 'HANG_NGAY' })).rejects.toMatchObject({
      code: 'AI_DANG_CHAY',
    })
  })

  it('kết quả chạy lỗi + cảnh báo theo dõi → chuông; tỷ lệ chấp nhận từ phản hồi', async () => {
    await useS6Sources({
      status: {
        ok: false,
        finishedAt: '2026-11-13T19:05:00Z',
        modules: { 'AI-01': { ok: true }, 'AI-02': { ok: false, error: 'X' } },
      },
      monitoring: { alerts: [{ code: 'AI_DATA_DRIFT', level: 'CAO', message: 'Dữ liệu lệch lớn' }] },
    })
    const t = await tongQuan()
    expect(t.canhBaoVanHanh.map((a) => a.ma)).toEqual(['AI_RUN_FAILED', 'AI_DATA_DRIFT'])
    expect(t.canhBaoVanHanh[0]?.noiDung).toContain('cảnh báo tồn kho')
    await approve03()
    const v = await vanHanh()
    expect(v.ketQuaChayCuoi?.modules['AI-02']).toEqual({ ok: false, error: 'X' })
    const c03 = v.chapNhan.find((c) => c.moduleId === 'AI-03')
    expect(c03).toMatchObject({ duyet: 1, tyLeChapNhan: 1 })
    setDemoVaiTro('THU_KHO')
    expect((await tongQuan()).canhBaoVanHanh).toEqual([]) // chỉ người duyệt AI nhận cảnh báo vận hành
  })

  it('mô hình huấn luyện lại: chỉ bật được ứng viên lớp AI báo đạt; về mặc định bằng null', async () => {
    const file = 'lgb_retailsmart_sku_21d_v5_hd20270301.joblib'
    await useS6Sources({ monitoring: { retrain: { candidate: { file, eligible: false } } } })
    await expect(apiSend('PUT', '/cau-hinh/mo-hinh-du-bao', { moHinhDuBao: file })).rejects.toMatchObject({
      code: 'MO_HINH_CHUA_DAT_DIEU_KIEN',
    })
    await useS6Sources({ monitoring: { retrain: { candidate: { file, eligible: true } } } })
    const on = (
      await apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mo-hinh-du-bao', { moHinhDuBao: file })
    ).data
    expect(on.ai.moHinhDuBao).toBe(file)
    expect((await vanHanh()).moHinhDuBao).toBe(file)
    const off = (
      await apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mo-hinh-du-bao', { moHinhDuBao: null })
    ).data
    expect(off.ai.moHinhDuBao).toBeNull()
  })
})
