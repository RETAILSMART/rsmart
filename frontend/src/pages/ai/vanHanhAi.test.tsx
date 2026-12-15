/** Phase 6 · S6 — màn Vận hành AI: công tắc hiện / ngầm từng module, so đề xuất ngầm với thực tế; chuông báo lỗi chạy AI. */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { fakeRunner, useS6Sources } from '../../test/aiS6Sources.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

const MONITORING = {
  generatedAt: '2026-11-13T19:10:00.000Z',
  dataAsOf: '2026-11-12',
  shadow: {
    'AI-02': { daysEvaluated: 20, recall: 0.85, precision: 0.6, gatePassed: true },
    'AI-03': { lotsEvaluated: 0, maeUnits: null, biasPct: null },
    'AI-04': { urgentEvaluated: 5, urgentStockoutRate: 0.4 },
  },
  forecastWeekly: [{ week: '2026-11-02', points: 1200, wape: 48.5 }],
  drift: { status: 'CHUA_DU_DU_LIEU', minDays: 84, realDays: 40, features: {} },
  retrain: {
    realDays: 40,
    minDays: 90,
    due: false,
    activeModel: 'lgb_retailsmart_sku_21d_v4.joblib',
    candidate: null,
  },
  alerts: [],
}

describe('Vận hành AI (S6)', () => {
  it('chế độ ngầm mặc định khi bán thật, số so sánh, bật hiện từng module', async () => {
    await useS6Sources({ realData: true, monitoring: MONITORING, runner: fakeRunner() })
    renderApp('/ai/van-hanh')
    const row = (await screen.findByText('Cảnh báo tồn kho')).closest('tr') as HTMLElement
    expect(within(row).getByText(/bắt được 85% lần hết hàng thật/)).toBeInTheDocument()
    expect(within(row).getByText('mặc định (chưa ai chọn)')).toBeInTheDocument()
    const sw = within(row).getByRole('switch', { name: 'Hiện đề xuất Cảnh báo tồn kho' })
    expect(sw).not.toBeChecked()
    await userEvent.click(sw)
    expect(await screen.findByText('Đã bật hiện đề xuất')).toBeInTheDocument()
    expect(screen.getByText('02:00 (giờ VN)')).toBeInTheDocument()
    expect(screen.getByText('Hóa đơn thật: 40/90 ngày — chưa đến hạn.')).toBeInTheDocument()
  })

  it('máy chủ Render (AI chạy trên máy cửa hàng — DMC-31): hiện lịch máy cửa hàng, không lộ lệnh kỹ thuật, không có nút chạy', async () => {
    const runner = fakeRunner()
    const status = runner.status
    runner.status = () => ({ ...status(), noiChay: 'MAY_CUA_HANG' as const })
    await useS6Sources({ realData: true, monitoring: MONITORING, runner })
    renderApp('/ai/van-hanh')
    expect(await screen.findByText('02:00 (giờ VN) · trên máy tính tại cửa hàng')).toBeInTheDocument()
    expect(
      screen.getByText(/AI tự chạy lúc 2 giờ sáng mỗi ngày trên máy tính tại cửa hàng/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/npm run|cd backend/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chạy AI ngay' })).not.toBeInTheDocument()
  })

  it('màn đề xuất nhập khi chạy ngầm: nhãn chạy ngầm, không có ô duyệt', async () => {
    await useS6Sources({ realData: true })
    renderApp('/ai/de-xuat-nhap-hang')
    expect(await screen.findByText('Đang chạy ngầm — đề xuất chưa hiện cho nhân viên')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Duyệt & tạo đơn nháp/ })).not.toBeInTheDocument()
  })

  it('chuông thông báo hiện lượt chạy AI lỗi', async () => {
    await useS6Sources({ status: { ok: false, modules: { 'AI-02': { ok: false } } } })
    renderApp('/hang-hoa')
    // đợi dữ liệu chuông tải xong (số trên chuông gồm cảnh báo vận hành) rồi mới mở
    await userEvent.click(await screen.findByRole('button', { name: /Thông báo: [1-9]/ }, { timeout: 4000 }))
    expect(await screen.findByText(/Lần chạy AI gần nhất bị lỗi \(cảnh báo tồn kho\)/)).toBeInTheDocument()
  })
})
