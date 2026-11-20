import { describe, expect, it } from 'vitest'
import type { AiDeXuatNhap } from '../api/types.ts'
import { canAct } from '../pages/ai/aiRules.ts'
import type { RawEnvelope } from './extraData.ts'
import { loadRef } from './handlers/ai.ts'
import { deXuatNhapRows, isActionable } from './services/ai.ts'

/**
 * Phase 6 · S1 — đầu ra AI theo luật nghiêm (F-04) và mã hàng mới (DMC-17). Bộ test giao diện khác dùng bộ đầu ra cố
 * định 12/11 (scripts/ai-frozen); ở đây dựng envelope 1.1 giống ai/outputs hiện hành để kiểm cách giao diện đọc nó.
 */
function strictAi04(): RawEnvelope {
  const base = {
    priorityRank: 6,
    currentPhysicalStock: 49,
    currentAvailableStock: 49,
    expectedStockAtArrival: 0,
    runwayDays: 0,
    leadTimeDays: 1,
    leadTimeStatus: 'ESTIMATED',
    dailyAvgDemand: 0,
    safetyStock: 0,
    reorderPoint: 0,
    targetMaxStock: 0,
    recommendedOrderQty: 0,
    estimatedOrderCost: 0,
    expectedDeliveryDate: '2026-11-17',
    supplierId: 'NCC034',
    supplierSelectionReason: null,
    shelfLifeDays: 144,
    shelfLifeStatus: 'MEASURED_FROM_LOTS',
  }
  return {
    contractVersion: '1.1',
    moduleId: 'AI-04',
    generatedAt: '2026-11-16T10:00:00.000Z',
    records: [
      {
        ...base,
        sku: 'SP000001', // mã mới (AI đọc DB rsmart) — không còn SP_01
        skuName: 'Bánh La Gustosa nhân kem hương dừa',
        priority: 'INSUFFICIENT_DATA',
        status: 'INSUFFICIENT_DATA',
        reason: 'Chưa đủ dữ liệu: Dự báo AI-01 dựa trên dữ liệu bán tới 2026-08-31, cũ 77 ngày (F-04).',
      },
    ],
  } as unknown as RawEnvelope
}

describe('Đầu ra AI theo luật nghiêm (S1)', () => {
  it('AI-04 "Thiếu dữ liệu" với mã hàng mới: đọc đúng mặt hàng, không duyệt được, không vào "Cần nhập"', async () => {
    const [row] = deXuatNhapRows(strictAi04(), await loadRef(), true) as [AiDeXuatNhap]
    expect(row).toMatchObject({
      maBanGhi: 'SP000001',
      maSKU: 'SP000001',
      tenSanPham: 'Bánh La Gustosa nhân kem hương dừa',
      priority: 'INSUFFICIENT_DATA',
      status: 'INSUFFICIENT_DATA',
      maNhaCungCap: 'NCC034',
    })
    expect(isActionable(row)).toBe(false)
    expect(canAct(row)).toBe(false)
  })
})
