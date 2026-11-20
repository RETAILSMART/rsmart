/**
 * Phase 6 · S5 — envelope AI-03 / AI-05 bản 1.5 dựng từ bộ đầu ra cố định 12/11: thêm đề xuất giờ vàng (lô bánh mì
 * LH202610_0052) và tồn chậm (cả mặt hàng SP000001), cùng lãi ròng + khoảng tin cậy cho một KM.
 */
import { type AiModule, type RawEnvelope, setExtraDataSource } from '../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../nghiep-vu/extraFixtures.ts'

type R = Record<string, unknown>

export async function useS5Envelopes() {
  const e3 = structuredClone((await fixtureExtraSource.envelope('AI-03')) as RawEnvelope)
  e3.contractVersion = '1.5'
  const lot = e3.records[0] as R
  Object.assign(lot, {
    recordType: 'NEAR_EXPIRY',
    recordKey: lot.batchId,
    method: 'EXPECTED_VALUE',
    elasticityUsed: -1.8,
    elasticitySource: 'ELASTICITY_PRIOR_CONFIG',
    elasticityWeight: 0,
    confidence: 'LOW',
    expectedSellThrough: 19.5,
    expectedSellThroughNoDiscount: 15.2,
    expectedWasteUnits: 1.5,
    expectedWasteUnitsNoDiscount: 5.8,
    expectedGrossProfitImpact: 85_000,
    promoStart: '2026-11-13',
    promoEnd: '2026-11-16',
  })
  const golden: R = {
    ...lot,
    sku: 'SP000070',
    batchId: 'LH202610_0052',
    recordKey: 'LH202610_0052',
    recordType: 'GOLDEN_HOUR',
    skuName: 'Bánh mì',
    expiryDate: '2026-11-14',
    daysUntilExpiry: 1,
    availableQuantity: 12,
    expectedSellThrough: 8,
    expectedSellThroughNoDiscount: 3,
    expectedWasteUnits: 4,
    expectedWasteUnitsNoDiscount: 9,
    timeWindowFrom: '20:00',
    timeWindowTo: '23:59',
    demandShareSource: 'CONFIGURED',
    promoEnd: '2026-11-13',
  }
  const slow: R = {
    ...lot,
    sku: 'SP000001',
    batchId: '',
    recordKey: 'SP000001',
    recordType: 'SLOW_MOVING',
    method: 'TARGET_RUNWAY',
    skuName: 'Bánh La Gustosa nhân kem hương dừa',
    expiryDate: null,
    daysUntilExpiry: null,
    availableQuantity: 300,
    originalPrice: 22000,
    unitCost: 15000,
    maxSafeDiscount: 0.2823,
    proposedDiscount: 0.15,
    discountedPrice: 18700,
    expectedSellThrough: 95,
    expectedSellThroughNoDiscount: 60,
    expectedWasteUnits: null,
    expectedWasteUnitsNoDiscount: null,
    runwayDaysBefore: 150,
    runwayDaysAfter: 58,
    expectedGrossProfitImpact: -12_000,
    freedCapitalVnd: 525_000,
    promoStart: '2026-11-13',
    promoEnd: '2026-12-12',
  }
  e3.records = [lot, golden, slow]
  const e5 = structuredClone((await fixtureExtraSource.envelope('AI-05')) as RawEnvelope)
  e5.contractVersion = '1.5'
  Object.assign(e5.records[0] as R, {
    outcomeStatus: 'INCONCLUSIVE',
    baselineMethod: 'BASELINE_MA14',
    counterfactualUnits: 120,
    incrementalGrossProfitCf: 300_000,
    cannibalizationGrossProfit: 40_000,
    pullForwardGrossProfit: 60_000,
    giftCost: 0,
    netIncrementalGrossProfit: 200_000,
    netCiLow: -50_000,
    netCiHigh: 450_000,
    placeboWindows: 42,
    conclusionBasis: 'CI95_PLACEBO',
  })
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (m: AiModule) =>
      m === 'AI-03'
        ? Promise.resolve(e3)
        : m === 'AI-05'
          ? Promise.resolve(e5)
          : fixtureExtraSource.envelope(m),
  })
  return { e3, e5, lot, golden, slow }
}
