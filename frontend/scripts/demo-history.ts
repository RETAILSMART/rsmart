/**
 * Lịch sử bán MÔ PHỎNG cho Tổng quan / Báo cáo / AI Center (chủ dự án duyệt 14/11/2026).
 * Nguồn: ai/data/processed/vietnam_retail/sku_daily_sales.csv.gz (dữ liệu tổng hợp synthetic_mini_store_v2,
 * 691 SKU × 608 ngày, 2025-01-01 → 2026-08-31) — chính dữ liệu AI-01 đã học.
 *
 * 1) `Lich_su_ban_mo_phong`: 90 ngày TRƯỚC ngày khởi tạo hệ thống (Cau_hinh.ngayKhoiTao), dời ngày +77 (11 tuần →
 *    giữ đúng thứ trong tuần). Chỉ là tổng bán theo ngày × mặt hàng: KHÔNG phải hóa đơn, không đụng tồn kho / sổ kho /
 *    sổ quỹ. Giao diện luôn gắn nhãn "mô phỏng".
 * 2) `Lich_su_ban_ai01`: 28 ngày cuối của dữ liệu (đúng ngày gốc, không dời) để vẽ cạnh dự báo AI-01 (gốc 31/08/2026).
 * Mã cũ (SP_201) quy về mã mới (SP000201) qua San_pham.maSKUCu; 2 mã cũ đã gộp thì cộng số lượng.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

export const HISTORY_SOURCE = path.resolve(
  import.meta.dirname,
  '../../ai/data/processed/vietnam_retail/sku_daily_sales.csv.gz',
)
export const SHIFT_DAYS = 77
const HISTORY_DAYS = 90
const AI01_DAYS = 28

const DAY = 86_400_000
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)

/** "14.0" → "14", "1.250" → "1.25" (chuỗi thập phân như hợp đồng API). */
function qty(raw: string): string {
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error(`Số lượng không hợp lệ trong CSV: ${raw}`)
  return raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw
}

/** round(qty × giá), 0,5 lên — số nguyên (giá VND nguyên, qty ≤ 3 chữ số thập phân). */
function amount(q: string, price: number): number {
  const [i, f = ''] = q.split('.')
  const scale = 10n ** BigInt(f.length)
  const units = BigInt(`${i}${f}`)
  return Number((2n * units * BigInt(price) + scale) / (2n * scale))
}

export interface HistoryFixtures {
  moPhong: {
    nguon: string
    doiNgay: number
    tuNgay: string
    denNgay: string
    ngay: Array<{ ngay: string; dong: Array<[string, string, number]> }>
  }
  ai01: { tuNgay: string; denNgay: string; sku: Record<string, number[]> }
}

export function buildDemoHistory(
  ngayKhoiTao: string,
  oldToNew: ReadonlyMap<string, string>,
  source = HISTORY_SOURCE,
): HistoryFixtures {
  const csv = gunzipSync(readFileSync(source)).toString('utf8')
  const lines = csv.split('\n')
  const header = (lines[0] ?? '').split(',')
  const col = (name: string) => {
    const i = header.indexOf(name)
    if (i < 0) throw new Error(`CSV thiếu cột ${name}`)
    return i
  }
  const [iDate, iSku, iUnits, iPrice] = [col('date'), col('sku'), col('sales_units'), col('price_vnd')]
  const denNgay = addDays(ngayKhoiTao, -1)
  const tuNgay = addDays(denNgay, -(HISTORY_DAYS - 1))
  const srcFrom = addDays(tuNgay, -SHIFT_DAYS)
  const srcTo = addDays(denNgay, -SHIFT_DAYS)
  let lastDate = ''
  const byDay = new Map<string, Map<string, { q: string[]; doanhThu: number }>>()
  const ai01Rows: Array<[string, string, string]> = []
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]
    if (!line) continue
    const c = line.split(',')
    const date = c[iDate] as string
    if (date > lastDate) lastDate = date
    const maSKU = oldToNew.get(c[iSku] as string)
    if (!maSKU) continue
    const q = qty(c[iUnits] as string)
    ai01Rows.push([date, maSKU, q])
    if (date < srcFrom || date > srcTo || q === '0') continue
    const day = addDays(date, SHIFT_DAYS)
    let m = byDay.get(day)
    if (!m) byDay.set(day, (m = new Map()))
    const cur = m.get(maSKU) ?? { q: [], doanhThu: 0 }
    cur.q.push(q)
    cur.doanhThu += amount(q, Number(c[iPrice]))
    m.set(maSKU, cur)
  }
  if (srcTo > lastDate) throw new Error(`Dữ liệu bán chỉ tới ${lastDate}, cần tới ${srcTo}`)
  const sumQty = (xs: string[]) => {
    const scale = Math.max(...xs.map((x) => (x.split('.')[1] ?? '').length))
    const total = xs.reduce((s, x) => {
      const [i, f = ''] = x.split('.')
      return s + BigInt(`${i}${f.padEnd(scale, '0')}`)
    }, 0n)
    const str = total.toString().padStart(scale + 1, '0')
    return scale ? qty(`${str.slice(0, -scale)}.${str.slice(-scale)}`) : str
  }
  const ngay: HistoryFixtures['moPhong']['ngay'] = []
  for (let d = tuNgay; d <= denNgay; d = addDays(d, 1)) {
    const m = byDay.get(d) ?? new Map()
    ngay.push({
      ngay: d,
      dong: [...m.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([maSKU, v]): [string, string, number] => [maSKU, sumQty(v.q), v.doanhThu]),
    })
  }
  // 28 ngày cuối dữ liệu gốc (mảng dày, 0 nếu không bán) cho trang dự báo AI-01
  const aiTo = lastDate
  const aiFrom = addDays(aiTo, -(AI01_DAYS - 1))
  const sku: Record<string, number[]> = {}
  for (const [date, maSKU, q] of ai01Rows) {
    if (date < aiFrom || date > aiTo) continue
    const arr = (sku[maSKU] ??= Array.from({ length: AI01_DAYS }, () => 0))
    const i = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${aiFrom}T00:00:00Z`)) / DAY)
    arr[i] = Math.round(((arr[i] ?? 0) + Number(q)) * 1000) / 1000
  }
  return {
    moPhong: {
      nguon: 'ai/data/processed/vietnam_retail/sku_daily_sales.csv.gz',
      doiNgay: SHIFT_DAYS,
      tuNgay,
      denNgay,
      ngay,
    },
    ai01: {
      tuNgay: aiFrom,
      denNgay: aiTo,
      sku: Object.fromEntries(Object.entries(sku).sort(([a], [b]) => a.localeCompare(b))),
    },
  }
}
