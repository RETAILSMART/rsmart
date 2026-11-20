/**
 * Phase 6 · S4 — màn Cảnh báo tồn kho hiện khả năng hết hàng + cảnh báo phụ (lọc được); màn Đề xuất nhập hiện nhóm ABC-XYZ,
 * mức phục vụ / hàng tươi, khả năng hết trước khi về, lãi có thể mất theo NCC.
 */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { resetDemoSession } from '../../auth/demoSession.ts'
import { setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { useS4Envelopes } from '../../test/aiS4Envelopes.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

describe('AI-02 / AI-04 sau S4', () => {
  it('Cảnh báo tồn kho: khả năng hết hàng theo cửa sổ, nhãn cảnh báo phụ, lọc theo cảnh báo phụ', async () => {
    await useS4Envelopes()
    renderApp('/ai/canh-bao-ton-kho')
    expect(await screen.findByText('45% / 3 ngày')).toBeInTheDocument()
    expect(screen.getByText('80% / 10 ngày')).toBeInTheDocument()
    expect(screen.getByText('Lô sắp hết hạn')).toBeInTheDocument()
    expect(screen.getByText('Không bán được 30 ngày')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Lọc cảnh báo phụ' }))
    await userEvent.click(await screen.findByTitle('Không bán được 30 ngày (1)'))
    expect(await screen.findByText('1% / 3 ngày')).toBeInTheDocument()
    expect(screen.queryByText('45% / 3 ngày')).not.toBeInTheDocument()
  })

  it('Đề xuất nhập: nhóm AX 98%, hàng tươi, khả năng hết trước khi về, số theo đơn vị nhập, lãi có thể mất', async () => {
    await useS4Envelopes()
    renderApp('/ai/de-xuat-nhap-hang')
    const ax = await screen.findByText(/· nhóm AX 98%/)
    const row = ax.closest('tr') as HTMLElement
    expect(within(row).getByText('42% có thể hết')).toBeInTheDocument()
    expect(within(row).getByText(/AI: 2 /)).toBeInTheDocument()
    expect(within(row).getByText(/mất lãi ~125\.400/)).toBeInTheDocument()
    expect(await screen.findByText(/hàng tươi \(tỷ lệ 30%\)/)).toBeInTheDocument()
    expect(screen.getAllByText(/Lãi có thể mất:/).length).toBeGreaterThan(0)
  })
})
