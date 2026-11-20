/** Phase 6 · S4 — envelope AI-02 / AI-04 bản 1.4 dựng từ bộ đầu ra cố định 12/11 (dùng chung cho test API và giao diện). */
import { type AiModule, type RawEnvelope, setExtraDataSource } from '../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../nghiep-vu/extraFixtures.ts'

export type R = Record<string, unknown>

/** Envelope 1.4 dựng từ bộ đầu ra cố định 12/11: 3 bản ghi đầu mang trường S4. */
export async function useS4Envelopes() {
  const e2 = structuredClone((await fixtureExtraSource.envelope('AI-02')) as RawEnvelope)
  e2.contractVersion = '1.4'
  const r2 = e2.records as R[]
  Object.assign(r2[0] as R, {
    alertLevel: 'STOCKOUT_RISK',
    riskMethod: 'PROBABILISTIC_AI01',
    protectionDays: 3,
    stockoutProbability: 0.45,
    stockoutProbabilityCycle: 0.8,
    secondaryAlerts: [
      { type: 'NEAR_EXPIRY', detail: '1 lô còn ≤ 7 ngày hạn dùng (5 SP, sớm nhất 2026-11-15) — xem AI-03.' },
      { type: 'KHONG_BIET', detail: 'bị bỏ qua' },
    ],
  })
  Object.assign(r2[1] as R, {
    riskMethod: 'PROBABILISTIC_AI01',
    alertLevel: 'NORMAL',
    protectionDays: 3,
    stockoutProbability: 0.01,
    stockoutProbabilityCycle: 0.05,
    secondaryAlerts: [{ type: 'DEAD_STOCK', detail: 'Không bán được 41 ngày gần nhất, còn tồn 12.' }],
  })
  const e4 = structuredClone((await fixtureExtraSource.envelope('AI-04')) as RawEnvelope)
  e4.contractVersion = '1.4'
  const actionable = (e4.records as R[]).filter((r) => r.status === 'RECOMMENDED')
  Object.assign(actionable[0] as R, {
    policy: 'QUANTILE_ORDER_UP_TO',
    abcXyz: 'AX',
    abcXyzSource: 'RSMART_HOA_DON',
    serviceLevel: 0.98,
    reviewPeriodDays: 7,
    stockoutProbabilityBeforeArrival: 0.42,
    priorityScoreVnd: 125_400,
    purchaseUnit: 'THUNG',
    purchaseUnitFactor: 12,
    purchaseQty: 2,
  })
  Object.assign(actionable[1] as R, {
    policy: 'NEWSVENDOR',
    abcXyz: 'BY',
    abcXyzSource: 'RSMART_HOA_DON',
    serviceLevel: 0.3,
    criticalRatio: 0.3,
    reviewPeriodDays: 1,
    stockoutProbabilityBeforeArrival: 0.1,
    priorityScoreVnd: 8_000,
    purchaseUnit: 'GOI',
    purchaseUnitFactor: 1,
    purchaseQty: 5,
  })
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (m: AiModule) =>
      m === 'AI-02'
        ? Promise.resolve(e2)
        : m === 'AI-04'
          ? Promise.resolve(e4)
          : fixtureExtraSource.envelope(m),
  })
  return { e2, e4, first: actionable[0] as R, second: actionable[1] as R }
}
