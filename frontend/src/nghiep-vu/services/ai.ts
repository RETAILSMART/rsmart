/**
 * AI Center (plan.md 2.20, CLAUDE.md §11–12): đọc envelope AI, quy đổi về dữ liệu cửa hàng hiện tại, duyệt / từ chối đề
 * xuất. AI KHÔNG ghi gì (INV-01, INV-03): mọi hành động thật (tạo đơn đặt hàng nháp, KM nháp) do lớp này thực hiện SAU
 * khi người có quyền AI_DUYET duyệt, kèm bản ghi AI_phan_hoi + Audit_log.
 *
 * Envelope hiện có sinh ngày 12/11 từ dữ liệu của hệ thống cũ: mã SKU cũ (SP_201 → SP000201 qua San_pham.maSKUCu),
 * tên hàng cũ (còn nhãn WinMart) → luôn lấy tên/đơn vị/NCC theo dữ liệu cửa hàng hiện tại. 18 cặp mã cũ đã gộp thành
 * một mặt hàng → giữ đề xuất ưu tiên cao hơn, ghi lại mã bị gộp.
 */
import {
  AI_LOAI_CANH_BAO_PHU,
  type AiCanhBaoTonKho,
  type AiDeXuatGiamGia,
  type AiDeXuatNhap,
  type AiEnvelopeMeta,
  type AiHieuQuaKm,
  type AiLoaiCanhBaoPhu,
  type AiPhanHoi,
  type DonViHienThi,
} from '../../api/types.ts'
import { addDays, isOlderThanHours, isValidLocalDate } from '../../domain/date.ts'
import {
  compareDecimal,
  fractionDigits,
  isDecimalString,
  isPositiveDecimal,
  normalizeDecimal,
} from '../../domain/decimal.ts'
import { availableQuantity, isLotSellable } from '../../domain/fefo.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { RawEnvelope } from '../extraData.ts'
import type {
  AiPhanHoiRecord,
  CollectionName,
  DonViTinhRecord,
  KhuyenMaiRecord,
  LoHangRecord,
  NccSanPhamRecord,
  NguoiDungRecord,
  NhaCungCapRecord,
  SanPhamRecord,
  TonKhoRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, invalid } from './core.ts'
import { KHUYEN_MAI_COLLECTIONS, saveKhuyenMai } from './khuyenMai.ts'
import { MUA_HANG_COLLECTIONS, createDatHangNhap } from './muaHang.ts'
import { isAi04ActionableStatus } from '../../domain/aiProposals.ts'

// ---------------------------------------------------------------- dữ liệu tham chiếu
export interface AiRefData {
  sanPham: readonly SanPhamRecord[]
  donVi: readonly DonViTinhRecord[]
  tonKho: readonly TonKhoRecord[]
  loHang: readonly LoHangRecord[]
  ncc: readonly NhaCungCapRecord[]
  nccSanPham: readonly NccSanPhamRecord[]
  phanHoi: readonly AiPhanHoiRecord[]
  nguoiDung: readonly NguoiDungRecord[]
  khuyenMai: readonly KhuyenMaiRecord[]
  today: string
  soNgayNgungBanTruocHSD: number
}

export const AI_REF_COLLECTIONS: readonly CollectionName[] = [
  'San_pham',
  'Don_vi_tinh',
  'Ton_kho',
  'Lo_hang',
  'Nha_cung_cap',
  'NCC_San_pham',
  'AI_phan_hoi',
  'Nguoi_dung',
  'Khuyen_mai',
]

export const AI_DUYET_COLLECTIONS: readonly CollectionName[] = [
  ...new Set<CollectionName>([
    ...MUA_HANG_COLLECTIONS,
    ...KHUYEN_MAI_COLLECTIONS,
    ...AI_REF_COLLECTIONS,
    'Cau_hinh',
  ]),
]

export function refIndex(d: AiRefData) {
  const product = new Map(d.sanPham.map((s) => [s.maSKU, s]))
  const oldToNew = new Map<string, string>()
  for (const s of d.sanPham) for (const c of s.maSKUCu) oldToNew.set(c, s.maSKU)
  const unit = new Map(d.donVi.map((u) => [u.maDonVi, u]))
  const ton = new Map(d.tonKho.map((t) => [t.maSKU, t]))
  const lots = new Map<string, LoHangRecord[]>()
  for (const l of d.loHang) lots.set(l.maSKU, [...(lots.get(l.maSKU) ?? []), l])
  const ncc = new Map(d.ncc.map((n) => [n.maNhaCungCap, n]))
  const users = new Map(d.nguoiDung.map((u) => [u.maNguoiDung, u.hoTen]))
  const newCode = (old: unknown): string | null => {
    if (typeof old !== 'string') return null
    if (/^SP\d{6}$/.test(old)) return product.has(old) ? old : null
    return oldToNew.get(old) ?? null
  }
  const donVi = (maSKU: string | null): DonViHienThi | null => {
    const sp = maSKU ? product.get(maSKU) : undefined
    const u = sp ? unit.get(sp.maDonVi) : undefined
    return u
      ? {
          maDonVi: u.maDonVi,
          tenDonVi: u.tenDonVi,
          choPhepSoLe: u.choPhepSoLe,
          soChuSoThapPhan: u.soChuSoThapPhan,
        }
      : null
  }
  const coTheBan = (maSKU: string | null) =>
    maSKU
      ? availableQuantity(lots.get(maSKU) ?? [], ton.get(maSKU)?.soLuongDaGiuCho ?? '0', d.today, {
          soNgayNgungBanTruocHSD: d.soNgayNgungBanTruocHSD,
        })
      : null
  return { product, oldToNew, unit, ton, lots, ncc, users, newCode, donVi, coTheBan }
}

/** Bỏ phần nặng khỏi summary gửi kèm mọi màn AI (lịch sử khởi động 28 ngày × mặt hàng, lịch mùa vụ — có API riêng). */
function slimSummary(s: Record<string, unknown>): Record<string, unknown> {
  if (!('recentHistory' in s) && !('seasonality' in s)) return s
  const rest = { ...s }
  delete rest.recentHistory
  const seasonality = rest.seasonality
  delete rest.seasonality
  const se = seasonality as { apDung?: boolean; lyDo?: string | null } | null | undefined
  return se ? { ...rest, seasonality: { apDung: se.apDung ?? false, lyDo: se.lyDo ?? null } } : rest
}

export function envelopeMeta(env: RawEnvelope, soGio: number, now: string): AiEnvelopeMeta {
  return {
    moduleId: env.moduleId,
    moduleName: env.moduleName,
    contractVersion: env.contractVersion,
    generatedAt: env.generatedAt,
    evaluationDate: env.evaluationDate,
    dataAsOf: env.dataAsOf,
    modelVersion: env.modelVersion,
    datasetVersion: env.datasetVersion,
    provenance: env.provenance,
    isSynthetic: env.isSynthetic,
    decisionPolicy: env.decisionPolicy,
    warnings: env.warnings,
    summary: slimSummary(env.summary),
    recordCount: env.recordCount,
    stale: isOlderThanHours(env.generatedAt, new Date(now), soGio),
    soGioCanhBao: soGio,
  }
}

/**
 * Thời điểm chạy AI ở dạng chuẩn (ISO UTC, mili giây). Envelope ghi `…05:33:19.418385+00:00` (micro giây, +00:00);
 * MongoDB lưu kiểu Date (mili giây) → so sánh / lưu phản hồi luôn theo dạng chuẩn, nếu không phản hồi đã duyệt sẽ không
 * khớp lại với lần chạy khi đọc từ MongoDB (Phase 5 · B5).
 */
export const canonicalRun = (generatedAt: string): string => new Date(generatedAt).toISOString()

/** Phản hồi mới nhất cho (module, bản ghi, lần chạy). */
export function latestFeedback(
  d: Pick<AiRefData, 'phanHoi'>,
  moduleId: AiPhanHoiRecord['moduleId'],
  generatedAt: string,
): Map<string, AiPhanHoiRecord> {
  const out = new Map<string, AiPhanHoiRecord>()
  const run = canonicalRun(generatedAt)
  for (const p of d.phanHoi) {
    if (p.moduleId !== moduleId || canonicalRun(p.generatedAt) !== run) continue
    const cur = out.get(p.maBanGhi)
    if (!cur || cur.thoiDiem <= p.thoiDiem) out.set(p.maBanGhi, p)
  }
  return out
}

const feedbackView = (p: AiPhanHoiRecord | undefined, users: Map<string, string>): AiPhanHoi | null =>
  p
    ? {
        hanhDong: p.hanhDong,
        lyDo: p.lyDo,
        maChungTuTao: p.maChungTuTao,
        maNguoiDung: p.maNguoiDung,
        tenNguoiDung: users.get(p.maNguoiDung) ?? p.maNguoiDung,
        thoiDiem: p.thoiDiem,
        giaTriCuoi: p.giaTriCuoi,
      }
    : null

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)
/** Tỷ lệ 0–1 → chuỗi % 2 chữ số thập phân (làm tròn xuống, không bao giờ báo cao hơn thực tế). */
const pct = (v: unknown) => (Math.floor(num(v) * 10_000) / 100).toFixed(2).replace(/\.?0+$/, '')
/** Số lượng AI (số thực) → chuỗi thập phân tối đa 3 chữ số. */
const qtyStr = (v: unknown) => normalizeDecimal((Math.round(num(v) * 1000) / 1000).toFixed(3))

/** Gộp bản ghi theo mã mới: giữ bản ghi ưu tiên cao hơn (priorityRank nhỏ hơn). */
function dedupe<T extends { maSKU: string | null; priorityRank: number; maBanGhi: string }>(
  rows: T[],
): Array<T & { gopTuMaCu: string[] }> {
  const best = new Map<string, T & { gopTuMaCu: string[] }>()
  const out: Array<T & { gopTuMaCu: string[] }> = []
  for (const r of rows) {
    if (!r.maSKU) {
      out.push({ ...r, gopTuMaCu: [] })
      continue
    }
    const cur = best.get(r.maSKU)
    if (!cur) best.set(r.maSKU, { ...r, gopTuMaCu: [] })
    else if (r.priorityRank < cur.priorityRank)
      best.set(r.maSKU, { ...r, gopTuMaCu: [...cur.gopTuMaCu, cur.maBanGhi] })
    else cur.gopTuMaCu.push(r.maBanGhi)
  }
  return [...out, ...best.values()].sort((a, b) => a.priorityRank - b.priorityRank)
}

// ---------------------------------------------------------------- AI-02
/** Envelope cũ (< 1.4) không có riskMethod: mức đã đánh giá là theo trung bình. */
function riskMethodOf(r: Record<string, unknown>): AiCanhBaoTonKho['riskMethod'] {
  const m = str(r.riskMethod)
  if (m === 'PROBABILISTIC_AI01' || m === 'DETERMINISTIC_MEAN' || m === 'KHONG_AP_DUNG') return m
  return ['STOCKOUT_RISK', 'LOW_STOCK', 'NORMAL'].includes(str(r.alertLevel))
    ? 'DETERMINISTIC_MEAN'
    : 'KHONG_AP_DUNG'
}

const POLICIES = ['QUANTILE_ORDER_UP_TO', 'NEWSVENDOR', 'BUFFER_DAYS', 'KHONG_AP_DUNG'] as const
function policyOf(r: Record<string, unknown>): AiDeXuatNhap['policy'] {
  const p = str(r.policy) as AiDeXuatNhap['policy']
  if (POLICIES.includes(p)) return p
  return str(r.priority) === 'INSUFFICIENT_DATA' ? 'KHONG_AP_DUNG' : 'BUFFER_DAYS' // envelope cũ (< 1.4)
}

export function canhBaoRows(env: RawEnvelope, d: AiRefData): AiCanhBaoTonKho[] {
  const ix = refIndex(d)
  return dedupe(
    env.records.map((r) => {
      const maSKU = ix.newCode(r.sku)
      return {
        maBanGhi: str(r.sku),
        maSKU,
        tenSanPham: (maSKU && ix.product.get(maSKU)?.tenSanPham) || str(r.skuName),
        donVi: ix.donVi(maSKU),
        alertLevel: str(r.alertLevel) as AiCanhBaoTonKho['alertLevel'],
        priorityRank: num(r.priorityRank),
        currentAvailableStock: num(r.currentAvailableStock),
        stockoutDay: numOrNull(r.stockoutDay),
        runwayDays: numOrNull(r.runwayDays),
        total7dDemand: num(r.total7dDemand),
        expiredQty7d: num(r.expiredQty7d),
        incomingQty7d: num(r.incomingQty7d),
        leadTimeDays: numOrNull(r.leadTimeDays),
        leadTimeStatus: str(r.leadTimeStatus),
        riskReason: str(r.riskReason),
        recommendation: str(r.recommendation),
        coTheBanHienTai: ix.coTheBan(maSKU),
        riskMethod: riskMethodOf(r),
        protectionDays: numOrNull(r.protectionDays),
        stockoutProbability: numOrNull(r.stockoutProbability),
        stockoutProbabilityCycle: numOrNull(r.stockoutProbabilityCycle),
        khachHoi7Ngay: num(r.lostSalesCount7d),
        canhBaoPhu: (Array.isArray(r.secondaryAlerts) ? (r.secondaryAlerts as unknown[]) : []).flatMap(
          (a) => {
            const x = (a ?? {}) as Record<string, unknown>
            const loai = str(x.type) as AiLoaiCanhBaoPhu
            return AI_LOAI_CANH_BAO_PHU.includes(loai) ? [{ loai, chiTiet: str(x.detail) }] : []
          },
        ),
      }
    }),
  ).map(({ gopTuMaCu: _g, ...rest }) => (void _g, rest))
}

// ---------------------------------------------------------------- AI-04

export function deXuatNhapRows(env: RawEnvelope, d: AiRefData, withCost: boolean): AiDeXuatNhap[] {
  const ix = refIndex(d)
  const fb = latestFeedback(d, 'AI-04', env.generatedAt)
  const mainNcc = new Map(
    d.nccSanPham.filter((r) => r.laNhaCungCapChinh).map((r) => [r.maSKU, r.maNhaCungCap]),
  )
  return dedupe(
    env.records.map((r): AiDeXuatNhap => {
      const maSKU = ix.newCode(r.sku)
      const sp = maSKU ? ix.product.get(maSKU) : undefined
      const maNcc =
        (typeof r.supplierId === 'string' && ix.ncc.has(r.supplierId) ? r.supplierId : null) ??
        (maSKU ? (mainNcc.get(maSKU) ?? null) : null)
      const row: AiDeXuatNhap = {
        maBanGhi: str(r.sku),
        maSKU,
        tenSanPham: sp?.tenSanPham ?? str(r.skuName),
        donVi: ix.donVi(maSKU),
        priority: str(r.priority) as AiDeXuatNhap['priority'],
        status: str(r.status) as AiDeXuatNhap['status'],
        priorityRank: num(r.priorityRank),
        currentAvailableStock: num(r.currentAvailableStock),
        expectedStockAtArrival: num(r.expectedStockAtArrival),
        runwayDays: numOrNull(r.runwayDays),
        leadTimeDays: numOrNull(r.leadTimeDays),
        leadTimeStatus: str(r.leadTimeStatus),
        dailyAvgDemand: num(r.dailyAvgDemand),
        safetyStock: num(r.safetyStock),
        reorderPoint: num(r.reorderPoint),
        targetMaxStock: num(r.targetMaxStock),
        recommendedOrderQty: qtyStr(r.recommendedOrderQty),
        expectedDeliveryDate: strOrNull(r.expectedDeliveryDate),
        maNhaCungCap: maNcc,
        tenNhaCungCap: maNcc ? (ix.ncc.get(maNcc)?.tenNhaCungCap ?? maNcc) : null,
        supplierSelectionReason: strOrNull(r.supplierSelectionReason),
        reason: str(r.reason),
        policy: policyOf(r),
        abcXyz: strOrNull(r.abcXyz),
        abcXyzSource: str(r.abcXyzSource) || 'CHUA_PHAN_LOAI',
        serviceLevel: numOrNull(r.serviceLevel),
        reviewPeriodDays: numOrNull(r.reviewPeriodDays) ?? 7,
        stockoutProbabilityBeforeArrival: numOrNull(r.stockoutProbabilityBeforeArrival),
        khachHoi7Ngay: num(r.lostSalesCount7d),
        ...purchaseUnitOf(r, d),
        gopTuMaCu: [],
        phanHoi: feedbackView(fb.get(str(r.sku)), ix.users),
      }
      if (withCost) {
        row.priorityScoreVnd = Math.round(num(r.priorityScoreVnd))
        const nccRow = d.nccSanPham.find((x) => x.maNhaCungCap === maNcc && x.maSKU === maSKU)
        row.donGiaDuKien = nccRow?.giaNhapGanNhat ?? sp?.giaVonThamKhao ?? null
        row.estimatedOrderCost = Math.round(num(r.estimatedOrderCost))
      }
      return row
    }),
  )
}

/** Đơn vị NCC giao (NCC_San_pham.maDonViNhap) khi khác đơn vị cơ bản — để quản lý đối chiếu với báo giá NCC. */
function purchaseUnitOf(r: Record<string, unknown>, d: AiRefData) {
  const code = strOrNull(r.purchaseUnit)
  const factor = numOrNull(r.purchaseUnitFactor) ?? 1
  if (!code || factor === 1) return { donViNhap: null, soLuongTheoDonViNhap: null }
  const unit = d.donVi.find((u) => u.maDonVi === code)
  return { donViNhap: unit?.tenDonVi ?? code, soLuongTheoDonViNhap: qtyStr(r.purchaseQty) }
}

export const isActionable = (r: Pick<AiDeXuatNhap, 'status' | 'phanHoi' | 'maSKU'>) =>
  isAi04ActionableStatus(r.status) && !r.phanHoi && Boolean(r.maSKU)

// ---------------------------------------------------------------- AI-03
export function deXuatGiamGiaRows(env: RawEnvelope, d: AiRefData, withCost: boolean): AiDeXuatGiamGia[] {
  const ix = refIndex(d)
  const fb = latestFeedback(d, 'AI-03', env.generatedAt)
  const lotBy = new Map(d.loHang.map((l) => [l.maLoHang, l]))
  return env.records.map((r) => {
    const maSKU = ix.newCode(r.sku)
    const sp = maSKU ? ix.product.get(maSKU) : undefined
    const lot = lotBy.get(str(r.batchId))
    const recordType = recordTypeOf(r)
    const row: AiDeXuatGiamGia = {
      maBanGhi: ai03Key(r),
      recordType,
      maSKU,
      tenSanPham: sp?.tenSanPham ?? str(r.skuName),
      maLoHang: str(r.batchId) || null,
      hanSuDung: strOrNull(r.expiryDate),
      daysUntilExpiry: numOrNull(r.daysUntilExpiry),
      availableQuantity: num(r.availableQuantity),
      tonLoHienTai: lot ? lot.soLuongTon : null,
      allocatedDemand: num(r.allocatedDemand),
      inventoryPressureRatio: num(r.inventoryPressureRatio),
      originalPrice: Math.round(num(r.originalPrice)),
      giaBanHienTai: sp?.giaBan ?? null,
      maxSafeDiscountPct: pct(r.maxSafeDiscount),
      proposedDiscountPct: pct(r.proposedDiscount),
      discountedPrice: Math.round(num(r.discountedPrice)),
      riskLevel: str(r.riskLevel),
      status: str(r.status),
      reason: str(r.reason),
      phanHoi: feedbackView(fb.get(ai03Key(r)), ix.users),
      method: str(r.method) || 'HEURISTIC_IPR',
      elasticityUsed: numOrNull(r.elasticityUsed),
      elasticitySource: strOrNull(r.elasticitySource),
      confidence: str(r.confidence) || 'LOW',
      expectedSellThrough: numOrNull(r.expectedSellThrough),
      expectedSellThroughNoDiscount: numOrNull(r.expectedSellThroughNoDiscount),
      expectedWasteUnits: numOrNull(r.expectedWasteUnits),
      expectedWasteUnitsNoDiscount: numOrNull(r.expectedWasteUnitsNoDiscount),
      runwayDaysBefore: numOrNull(r.runwayDaysBefore),
      runwayDaysAfter: numOrNull(r.runwayDaysAfter),
      promoStart: strOrNull(r.promoStart),
      promoEnd: strOrNull(r.promoEnd),
      khungGio:
        recordType === 'GOLDEN_HOUR' && strOrNull(r.timeWindowFrom) && strOrNull(r.timeWindowTo)
          ? { tu: str(r.timeWindowFrom), den: str(r.timeWindowTo) }
          : null,
    }
    if (withCost) {
      row.unitCost = Math.round(num(r.unitCost))
      row.effectiveGrossMarginPct = pct(r.effectiveGrossMargin)
      row.expectedGrossProfitImpact = numOrNull(r.expectedGrossProfitImpact)
      row.freedCapitalVnd = numOrNull(r.freedCapitalVnd)
    }
    return row
  })
}

/** Khóa đề xuất AI-03: recordKey (envelope ≥ 1.5) — mã lô với đề xuất theo lô, mã hàng với tồn chậm; bản cũ: mã lô. */
export const ai03Key = (r: Record<string, unknown>) => str(r.recordKey) || str(r.batchId)

function recordTypeOf(r: Record<string, unknown>): AiDeXuatGiamGia['recordType'] {
  const t = str(r.recordType)
  return t === 'GOLDEN_HOUR' || t === 'SLOW_MOVING' ? t : 'NEAR_EXPIRY'
}

// ---------------------------------------------------------------- AI-05
export function hieuQuaKmRows(env: RawEnvelope, d: AiRefData): AiHieuQuaKm[] {
  const known = new Set(d.khuyenMai.map((k) => k.maKhuyenMai))
  return env.records.map((r) => {
    const metric = (k: string) =>
      r[k] && typeof r[k] === 'object' ? (r[k] as Record<string, unknown>) : null
    return {
      maBanGhi: str(r.promotionId),
      promotionId: str(r.promotionId),
      baselineMethod: strOrNull(r.baselineMethod),
      counterfactualUnits: numOrNull(r.counterfactualUnits),
      incrementalGrossProfitCf: numOrNull(r.incrementalGrossProfitCf),
      cannibalizationGrossProfit: numOrNull(r.cannibalizationGrossProfit),
      pullForwardGrossProfit: numOrNull(r.pullForwardGrossProfit),
      giftCost: numOrNull(r.giftCost),
      netIncrementalGrossProfit: numOrNull(r.netIncrementalGrossProfit),
      netCiLow: numOrNull(r.netCiLow),
      netCiHigh: numOrNull(r.netCiHigh),
      placeboWindows: numOrNull(r.placeboWindows) ?? 0,
      conclusionBasis: strOrNull(r.conclusionBasis),
      promotionName: str(r.promotionName),
      coTrongCuaHang: known.has(str(r.promotionId)),
      scenarioType: str(r.scenarioType),
      startDate: str(r.startDate),
      endDate: str(r.endDate),
      durationDays: num(r.durationDays),
      salesUpliftPct: numOrNull(r.salesUpliftPct),
      gpUpliftPct: numOrNull(r.gpUpliftPct),
      incrementalSalesUnits: numOrNull(r.incrementalSalesUnits),
      incrementalGrossProfit: numOrNull(r.incrementalGrossProfit),
      postPromoDipPct: numOrNull(r.postPromoDipPct),
      sellThroughRate: numOrNull(r.sellThroughRate),
      growthTier: strOrNull(r.growthTier),
      financialSafety: str(r.financialSafety),
      outcomeStatus: str(r.outcomeStatus),
      confidenceLevel: str(r.confidenceLevel),
      duringRevenue: numOrNull(metric('duringMetrics')?.netRevenue),
      baselineRevenue: numOrNull(metric('baselineMetrics')?.netRevenue),
      evaluationNotes: Array.isArray(r.evaluationNotes) ? r.evaluationNotes.map(String) : [],
    }
  })
}

// ---------------------------------------------------------------- Ghi: duyệt / từ chối
function refFromTx(tx: Tx, ctx: ServiceContext): AiRefData {
  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  return {
    sanPham: tx.all('San_pham'),
    donVi: tx.all('Don_vi_tinh'),
    tonKho: tx.all('Ton_kho'),
    loHang: tx.all('Lo_hang'),
    ncc: tx.all('Nha_cung_cap'),
    nccSanPham: tx.all('NCC_San_pham'),
    phanHoi: tx.all('AI_phan_hoi'),
    nguoiDung: tx.all('Nguoi_dung'),
    khuyenMai: tx.all('Khuyen_mai'),
    today: ctx.today,
    soNgayNgungBanTruocHSD: cfg?.tonKho.soNgayNgungBanTruocHSD ?? 0,
  }
}

function assertSameRun(env: RawEnvelope, generatedAt: string) {
  if (canonicalRun(env.generatedAt) !== canonicalRun(generatedAt)) {
    throw new BusinessError(
      409,
      'DE_XUAT_DA_CU',
      'AI vừa chạy lại — danh sách đề xuất đã thay đổi, tải lại trang rồi duyệt lại',
    )
  }
}

function feedback(
  tx: Tx,
  ctx: ServiceContext,
  env: RawEnvelope,
  e: Pick<AiPhanHoiRecord, 'maBanGhi' | 'hanhDong' | 'giaTriDeXuat' | 'giaTriCuoi' | 'lyDo' | 'maChungTuTao'>,
) {
  tx.put('AI_phan_hoi', {
    _id: newObjectId(new Date(ctx.now)),
    moduleId: env.moduleId,
    generatedAt: canonicalRun(env.generatedAt),
    modelVersion: env.modelVersion,
    maNguoiDung: ctx.maNguoiDung,
    thoiDiem: ctx.now,
    ...e,
  })
}

/** Duyệt đề xuất nhập (AI-04) → mỗi NCC một đơn đặt hàng NHÁP (chưa gửi; quản lý xem lại rồi gửi). */
export function duyetDeXuatNhap(
  tx: Tx,
  ctx: ServiceContext,
  env: RawEnvelope,
  input: {
    generatedAt: string
    chiTiet: Array<{ maBanGhi: string; soLuong: string }>
    ghiChu: string | null
  },
) {
  assertSameRun(env, input.generatedAt)
  if (!input.chiTiet.length) throw invalid('Chọn ít nhất 1 đề xuất để duyệt')
  const d = refFromTx(tx, ctx)
  const rows = new Map(deXuatNhapRows(env, d, true).map((r) => [r.maBanGhi, r]))
  const units = new Map(d.donVi.map((u) => [u.maDonVi, u]))
  const errors: Record<string, string> = {}
  const groups = new Map<string, Array<{ row: AiDeXuatNhap; soLuong: string }>>()
  const seen = new Set<string>()
  input.chiTiet.forEach((c, i) => {
    const path = `chiTiet.${i}`
    const row = rows.get(c.maBanGhi)
    if (!row) return void (errors[path] = `Không có đề xuất ${c.maBanGhi} (có thể đã gộp với mã khác)`)
    if (seen.has(c.maBanGhi)) return void (errors[path] = 'Đề xuất bị lặp')
    seen.add(c.maBanGhi)
    if (row.phanHoi) return void (errors[path] = `Đề xuất ${row.tenSanPham} đã được xử lý`)
    if (!isAi04ActionableStatus(row.status))
      return void (errors[path] = `${row.tenSanPham}: AI không đề xuất nhập`)
    if (!row.maSKU) return void (errors[path] = `${row.maBanGhi} không còn trong danh mục hàng`)
    const sp = d.sanPham.find((s) => s.maSKU === row.maSKU)
    if (!sp?.dangKinhDoanh) return void (errors[path] = `${row.tenSanPham} đã ngừng kinh doanh`)
    const unit = units.get(sp.maDonVi)
    if (!isDecimalString(c.soLuong) || !isPositiveDecimal(c.soLuong))
      errors[`${path}.soLuong`] = 'Số lượng > 0'
    else if (unit && !isQuantityValidForUnit(c.soLuong, unit))
      errors[`${path}.soLuong`] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : 'Số nguyên'
    if (!row.maNhaCungCap)
      return void (errors[path] = `${row.tenSanPham}: chưa có nhà cung cấp — thêm ở Đối tác → NCC`)
    const ncc = d.ncc.find((n) => n.maNhaCungCap === row.maNhaCungCap)
    if (!ncc?.dangHopTac) errors[path] = `${row.tenNhaCungCap} đã ngừng hợp tác`
    if (!errors[path] && !errors[`${path}.soLuong`])
      groups.set(row.maNhaCungCap, [
        ...(groups.get(row.maNhaCungCap) ?? []),
        { row, soLuong: normalizeDecimal(c.soLuong) },
      ])
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} đề xuất chưa duyệt được`, { truongLoi: errors })
  const donNhap: Array<{ maDatHangNhap: string; maNhaCungCap: string; soDong: number }> = []
  for (const [maNhaCungCap, items] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const giao = items
      .map((x) => x.row.expectedDeliveryDate)
      .filter((x): x is string => Boolean(x && isValidLocalDate(x)))
      .sort()
    const lastGiao = giao.at(-1)
    const po = createDatHangNhap(tx, ctx, {
      maNhaCungCap,
      ngayDuKienGiao: lastGiao && lastGiao >= ctx.today ? lastGiao : null,
      chiTiet: items.map(({ row, soLuong }) => {
        const sp = d.sanPham.find((s) => s.maSKU === row.maSKU) as SanPhamRecord
        return {
          maSKU: sp.maSKU,
          maDonVi: sp.maDonVi,
          soLuong,
          donGiaDuKien: row.donGiaDuKien ?? sp.giaVonThamKhao,
        }
      }),
      ghiChu: input.ghiChu?.trim() || `Tạo từ đề xuất AI-04 chạy lúc ${env.generatedAt}`,
      trangThai: 'NHAP',
    })
    tx.put('Dat_hang_nhap', { ...po, nguonDeXuat: 'AI-04', maDeXuatAI: `AI-04@${env.generatedAt}` })
    for (const { row, soLuong } of items) {
      const sua = compareDecimal(soLuong, row.recommendedOrderQty) !== 0
      feedback(tx, ctx, env, {
        maBanGhi: row.maBanGhi,
        hanhDong: sua ? 'SUA' : 'DUYET',
        giaTriDeXuat: { soLuong: row.recommendedOrderQty, maNhaCungCap },
        giaTriCuoi: sua ? { soLuong } : null,
        lyDo: null,
        maChungTuTao: po.maDatHangNhap,
      })
    }
    donNhap.push({ maDatHangNhap: po.maDatHangNhap, maNhaCungCap, soDong: items.length })
  }
  audit(tx, ctx, {
    hanhDong: 'DUYET_DE_XUAT_NHAP_HANG', // AI-04 (mã hành động chỉ chữ hoa + _ theo schema Audit_log)
    collection: 'AI_phan_hoi',
    ma: env.generatedAt,
    sau: { soDeXuat: input.chiTiet.length, donNhap: donNhap.map((x) => x.maDatHangNhap) },
  })
  return { donNhap }
}

/** Duyệt đề xuất giảm giá (AI-03) → KM NHÁP: lô cận hạn / giờ vàng chỉ cho lô đó (giờ vàng kèm khung giờ), tồn chậm cho cả mặt hàng (quản lý kích hoạt ở Khuyến mại). */
export function duyetDeXuatGiamGia(
  tx: Tx,
  ctx: ServiceContext,
  env: RawEnvelope,
  input: { generatedAt: string; maBanGhi: string; phanTramGiam: string },
) {
  assertSameRun(env, input.generatedAt)
  const d = refFromTx(tx, ctx)
  const row = deXuatGiamGiaRows(env, d, true).find((r) => r.maBanGhi === input.maBanGhi)
  if (!row) throw new BusinessError(404, 'KHONG_TIM_THAY_DE_XUAT', `Không có đề xuất ${input.maBanGhi}`)
  const doiTuong = row.maLoHang ? `lô ${row.maLoHang}` : `mặt hàng ${row.maSKU ?? row.maBanGhi}`
  if (row.phanHoi) throw new BusinessError(409, 'DE_XUAT_DA_XU_LY', `Đề xuất ${doiTuong} đã được xử lý`)
  const sp = row.maSKU ? d.sanPham.find((s) => s.maSKU === row.maSKU) : undefined
  const tuNgay = ctx.today
  let denNgay: string
  if (row.recordType === 'SLOW_MOVING') {
    // Tồn chậm (S5): KM cho cả mặt hàng, chạy tới ngày AI đề xuất (mặc định 30 ngày)
    if (!sp?.dangKinhDoanh)
      throw new BusinessError(
        409,
        'LO_KHONG_CON_BAN',
        `${row.tenSanPham} đã ngừng kinh doanh — không cần giảm giá nữa`,
      )
    denNgay = row.promoEnd && row.promoEnd > ctx.today ? row.promoEnd : addDays(ctx.today, 29)
  } else {
    const lot = d.loHang.find((l) => l.maLoHang === row.maLoHang)
    const rules = { soNgayNgungBanTruocHSD: d.soNgayNgungBanTruocHSD }
    if (
      !lot ||
      !row.maSKU ||
      lot.maSKU !== row.maSKU ||
      !isLotSellable(lot, ctx.today, rules) ||
      !row.hanSuDung
    ) {
      throw new BusinessError(
        409,
        'LO_KHONG_CON_BAN',
        `Lô ${row.maLoHang} đã hết hàng hoặc hết hạn — không cần giảm giá nữa`,
      )
    }
    // Lô còn bán được tới hết ngày HSD − N − 1
    const lastDay = addDays(row.hanSuDung, -(d.soNgayNgungBanTruocHSD + 1))
    denNgay = lastDay > ctx.today ? lastDay : ctx.today
  }
  const p = input.phanTramGiam
  const maxSafe = row.maxSafeDiscountPct
  if (!isDecimalString(p) || !isPositiveDecimal(p) || fractionDigits(p) > 2)
    throw invalid('Mức giảm > 0, tối đa 2 chữ số thập phân', {
      truongLoi: { phanTramGiam: '% giảm không hợp lệ' },
    })
  if (compareDecimal(p, maxSafe) > 0)
    throw invalid(`Không vượt trần an toàn ${maxSafe}% của ${doiTuong}`, {
      truongLoi: { phanTramGiam: `Tối đa ${maxSafe}%` },
    })
  const san = sp as SanPhamRecord
  const ten =
    row.recordType === 'GOLDEN_HOUR'
      ? `Giờ vàng giảm ${normalizeDecimal(p)}% lô ${row.maLoHang}`
      : row.recordType === 'SLOW_MOVING'
        ? `Giảm ${normalizeDecimal(p)}% xả tồn ${san.maSKU}`
        : `Giảm ${normalizeDecimal(p)}% lô cận hạn ${row.maLoHang}`
  // FB-10: tên ngắn (giỏ hàng & hóa đơn in đã có tên hàng); tên hàng nằm ở mô tả
  const km = saveKhuyenMai(tx, ctx, null, {
    tenKhuyenMai: ten,
    moTa: `${san.tenSanPham} (${san.maSKU}). Đề xuất AI-03 (${env.generatedAt}): ${row.reason}`.slice(0, 500),
    hinhThuc: 'GIAM_GIA_HANG',
    apDungCho: {
      loai: 'SAN_PHAM',
      maDanhMuc: [],
      baoGomDanhMucCon: false,
      maDanhMucLoaiTru: [],
      maSKU: [san.maSKU],
    },
    dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
    uuDai: {
      phanTramGiam: normalizeDecimal(p),
      soTienGiam: null,
      giamToiDaMoiDong: null,
      giamToiDaHoaDon: null,
      hangTang: null,
    },
    tuNgay,
    denNgay,
    // Giờ vàng (S5): khung giờ AI đề xuất — quản lý sửa trong KM nháp trước khi kích hoạt
    lichApDung: { thuTrongTuan: null, khungGio: row.khungGio ? [row.khungGio] : null },
    nhomKhachHangApDung: null,
    choPhepCongDon: false,
    uuTien: 200,
    gioiHanLuotMoiKhach: null,
    tongLuotToiDa: null,
    kichHoat: false,
  })
  const doc: KhuyenMaiRecord = {
    ...km,
    ...(row.maLoHang ? { maLoHangApDung: [row.maLoHang] } : {}),
    nguonDeXuat: 'AI-03',
    maDeXuatAI: `AI-03@${env.generatedAt}#${row.maBanGhi}`,
  }
  tx.put('Khuyen_mai', doc)
  const sua = compareDecimal(normalizeDecimal(p), row.proposedDiscountPct) !== 0
  feedback(tx, ctx, env, {
    maBanGhi: row.maBanGhi,
    hanhDong: sua ? 'SUA' : 'DUYET',
    giaTriDeXuat: { phanTramGiam: row.proposedDiscountPct, giaSauGiam: row.discountedPrice },
    giaTriCuoi: sua ? { phanTramGiam: normalizeDecimal(p) } : null,
    lyDo: null,
    maChungTuTao: doc.maKhuyenMai,
  })
  audit(tx, ctx, {
    hanhDong: 'DUYET_DE_XUAT_GIAM_GIA', // AI-03
    collection: 'Khuyen_mai',
    ma: doc.maKhuyenMai,
    sau: { loai: row.recordType, maLoHang: row.maLoHang, maSKU: san.maSKU, phanTramGiam: p },
  })
  return doc
}

/** Từ chối đề xuất (bắt buộc lý do — tín hiệu để hiệu chỉnh AI, CLAUDE.md §14 S6). */
export function tuChoiDeXuat(
  tx: Tx,
  ctx: ServiceContext,
  env: RawEnvelope,
  input: { generatedAt: string; maBanGhi: string[]; lyDo: string },
) {
  assertSameRun(env, input.generatedAt)
  if (env.moduleId !== 'AI-03' && env.moduleId !== 'AI-04')
    throw invalid('Chỉ đề xuất nhập hàng (AI-04) và giảm giá (AI-03) cần duyệt / từ chối')
  const lyDo = input.lyDo.trim()
  if (lyDo.length < 3)
    throw invalid('Ghi lý do từ chối (để AI học)', { truongLoi: { lyDo: 'Ít nhất 3 ký tự' } })
  if (!input.maBanGhi.length) throw invalid('Chọn đề xuất cần từ chối')
  const d = refFromTx(tx, ctx)
  const fb = latestFeedback(d, env.moduleId, env.generatedAt)
  const keyOf = (r: Record<string, unknown>) => (env.moduleId === 'AI-03' ? ai03Key(r) : str(r.sku))
  const keys = new Set(env.records.map(keyOf))
  for (const ma of input.maBanGhi) {
    if (!keys.has(ma)) throw new BusinessError(404, 'KHONG_TIM_THAY_DE_XUAT', `Không có đề xuất ${ma}`)
    if (fb.get(ma)) throw new BusinessError(409, 'DE_XUAT_DA_XU_LY', `Đề xuất ${ma} đã được xử lý`)
    const raw = env.records.find((r) => keyOf(r) === ma) ?? {}
    feedback(tx, ctx, env, {
      maBanGhi: ma,
      hanhDong: 'TU_CHOI',
      giaTriDeXuat:
        env.moduleId === 'AI-03'
          ? { phanTramGiam: pct(raw.proposedDiscount) }
          : { soLuong: qtyStr(raw.recommendedOrderQty) },
      giaTriCuoi: null,
      lyDo,
      maChungTuTao: null,
    })
  }
  audit(tx, ctx, {
    // Mã hành động chỉ chữ hoa + _ (schema Audit_log) — module ghi trong `sau`
    hanhDong: env.moduleId === 'AI-03' ? 'TU_CHOI_DE_XUAT_GIAM_GIA' : 'TU_CHOI_DE_XUAT_NHAP_HANG',
    collection: 'AI_phan_hoi',
    ma: env.generatedAt,
    sau: { moduleId: env.moduleId, soDeXuat: input.maBanGhi.length, lyDo },
  })
}
