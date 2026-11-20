/** Phase 6 · S9 — AI-01 có lịch mùa vụ (summary.seasonality sinh bởi lớp AI trên bộ hóa đơn mẫu, gốc 13/11/2026). */
import { type AiModule, type RawEnvelope, setExtraDataSource } from '../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../nghiep-vu/extraFixtures.ts'
import seasonality from './aiS9Seasonality.json'

export async function useS9Seasonality() {
  const e1 = structuredClone((await fixtureExtraSource.envelope('AI-01')) as RawEnvelope)
  e1.summary = { ...e1.summary, seasonality: structuredClone(seasonality) }
  e1.generatedAt = '2026-11-12T10:00:00.000000+00:00' // trước mọi giờ của ngày demo 13/11 (giờ VN) → sửa bảng luôn "sau lượt chạy"
  setExtraDataSource({
    ...fixtureExtraSource,
    envelope: (m: AiModule) => (m === 'AI-01' ? Promise.resolve(e1) : fixtureExtraSource.envelope(m)),
  })
}
