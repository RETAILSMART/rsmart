/**
 * Lớp dữ liệu của tầng nghiệp vụ dùng chung (src/nghiep-vu: handlers + services) — CHẠY Ở HAI NƠI (Phase 5):
 * - Trình duyệt / Vitest: bộ điều khiển trong bộ nhớ (memoryDriver.ts — dữ liệu demo từ database/seed + localStorage).
 * - Backend Node: bộ điều khiển MongoDB (backend/src/mongoDriver.ts) đăng ký bằng `setDataDriver` lúc khởi động.
 * Hàm nghiệp vụ không biết mình chạy ở đâu: chỉ gọi `collection()` / `find()` (đọc) và `transaction()` (ghi, hàm ĐỒNG BỘ
 * trên một bản chụp — lỗi thì không ghi gì, như session.withTransaction của MongoDB).
 */
import { addDecimal, compareDecimal } from '../domain/decimal.ts'
import type { CollectionMap, CollectionName } from './records.ts'

export type Doc = { _id: string }

export interface Tx {
  /** Dữ liệu hiện tại kèm thay đổi đang chờ của chính giao dịch này. */
  all<N extends CollectionName>(name: N): ReadonlyArray<CollectionMap[N]>
  /** Thêm mới hoặc thay thế (theo _id). Document được sao chép tại thời điểm gọi. */
  put<N extends CollectionName>(name: N, doc: CollectionMap[N]): void
}

/**
 * Điều kiện đọc trên field CHUỖI (cấp 1 hoặc đường dẫn "a.b") — MongoDB dùng được index:
 * chuỗi/null = bằng · mảng = thuộc tập · `{ gte, lte }` = khoảng (ngày `YYYY-MM-DD` so sánh như chuỗi) ·
 * `{ sign: '+' | '-' }` = field số (số nguyên / số thập phân) dương / âm.
 * Mọi điều kiện trong một ScopeFilter cùng thỏa (AND); mảng ScopeFilter = thỏa một trong số đó (OR).
 */
export type ScopeValue =
  | string
  | null
  | readonly string[]
  | { readonly gte?: string; readonly lte?: string }
  | { readonly sign: '+' | '-' }
export type ScopeFilter = Readonly<Record<string, ScopeValue>>
export type ScopeWhere = ScopeFilter | readonly ScopeFilter[]

/**
 * Phạm vi nạp của một collection trong giao dịch — dùng cho collection lớn dần (hóa đơn, phiếu trả, sổ quỹ, ca):
 * giao dịch chỉ thấy document thỏa `where` (+ document chính nó vừa ghi). `where: []` = không nạp gì, chỉ ghi thêm.
 * Bộ nhớ (bản demo) lọc ĐÚNG như MongoDB → bộ test của web bắt được dịch vụ đọc ngoài phạm vi đã khai báo.
 */
/** Một nhóm của groupSum: khóa nhóm (giá trị chuỗi) + tổng từng field dạng chuỗi thập phân CHÍNH XÁC. */
export interface GroupRow {
  key: Record<string, string | null>
  sums: Record<string, string>
}

export interface TxScope {
  name: CollectionName
  where: ScopeWhere
}
export type TxCollections = ReadonlyArray<CollectionName | TxScope>

/** Chỉ ghi thêm vào collection (không đọc document cũ nào) — VD phiếu thu sinh kèm hóa đơn. */
export const chiGhi = (name: CollectionName): TxScope => ({ name, where: [] })

function fieldValue(doc: unknown, path: string): unknown {
  let cur: unknown = doc
  for (const k of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[k]
  }
  return cur
}

export function matchesFilter(doc: unknown, filter: ScopeFilter): boolean {
  return Object.entries(filter).every(([k, cond]) => {
    const v = fieldValue(doc, k)
    if (cond === null || typeof cond === 'string') return (v ?? null) === cond
    if (Array.isArray(cond)) return typeof v === 'string' && cond.includes(v)
    if ('sign' in cond) {
      const s = typeof v === 'number' ? Math.sign(v) : typeof v === 'string' ? compareDecimal(v, '0') : 0
      return cond.sign === '+' ? s > 0 : s < 0
    }
    const range = cond as { gte?: string; lte?: string }
    return (
      typeof v === 'string' &&
      (range.gte === undefined || v >= range.gte) &&
      (range.lte === undefined || v <= range.lte)
    )
  })
}

export function matchesScope(doc: unknown, where: ScopeWhere): boolean {
  return Array.isArray(where)
    ? (where as readonly ScopeFilter[]).some((f) => matchesFilter(doc, f))
    : matchesFilter(doc, where as ScopeFilter)
}

/** Gộp khai báo (một collection khai báo nhiều lần → OR; có khai báo không phạm vi → nạp cả collection). */
export function normalizeScopes(names: TxCollections): Map<CollectionName, ScopeFilter[] | null> {
  const out = new Map<CollectionName, ScopeFilter[] | null>()
  for (const entry of names) {
    const name = typeof entry === 'string' ? entry : entry.name
    if (typeof entry === 'string' || out.get(name) === null) {
      out.set(name, null)
      continue
    }
    const list = Array.isArray(entry.where)
      ? [...(entry.where as ScopeFilter[])]
      : [entry.where as ScopeFilter]
    out.set(name, [...(out.get(name) ?? []), ...list])
  }
  return out
}

export interface DataDriver {
  /** Dữ liệu hiện tại của một collection (CHỈ ĐỌC — mọi thay đổi phải qua transaction). */
  collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>>
  /** Document thỏa điều kiện (CHỈ ĐỌC). Vắng → lọc trên `collection()`. Dùng cho collection lớn dần. */
  find?<N extends CollectionName>(name: N, where: ScopeWhere): Promise<Array<CollectionMap[N]>>
  /** Cộng theo nhóm (VD xuất nhập tồn theo mặt hàng × loại giao dịch). Vắng → cộng trên `find()`. */
  groupSum?(
    name: CollectionName,
    where: ScopeWhere,
    by: readonly string[],
    fields: readonly string[],
  ): Promise<GroupRow[]>
  /** Tổng một field số nguyên của các document thỏa điều kiện (VD tồn quỹ đầu kỳ). Vắng → cộng trên `find()`. */
  sum?(name: CollectionName, where: ScopeWhere, field: string): Promise<number>
  /** `names`: các collection (hoặc phạm vi) giao dịch sẽ đọc/ghi — được nạp trước. `fn` phải ĐỒNG BỘ. */
  transaction<T>(names: TxCollections, fn: (tx: Tx) => T): Promise<T>
  /** Bản demo: bỏ mọi thay đổi, quay về dữ liệu gốc. */
  reset?(): void
  /** Test: bỏ dữ liệu trong bộ nhớ, giữ thay đổi đã lưu (mô phỏng tải lại trang). */
  reloadForTest?(): void
}

let driver: DataDriver | null = null
let pendingDefault: Promise<DataDriver> | null = null

/** Backend gọi lúc khởi động (trước request đầu tiên); trình duyệt/Vitest dùng bộ nhớ mặc định. */
export function setDataDriver(d: DataDriver): void {
  driver = d
}

async function current(): Promise<DataDriver> {
  if (driver) return driver
  pendingDefault ??= import('./memoryDriver.ts').then((m) => (driver ??= m.memoryDriver))
  return pendingDefault
}

export async function collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>> {
  return (await current()).collection(name)
}

/** Đọc có điều kiện — dùng cho collection lớn dần: backend truy vấn theo index thay vì đọc cả collection. */
export async function find<N extends CollectionName>(
  name: N,
  where: ScopeWhere,
): Promise<Array<CollectionMap[N]>> {
  const d = await current()
  if (d.find) return d.find(name, where)
  return (await d.collection(name)).filter((doc) => matchesScope(doc, where))
}

/** Tổng field số nguyên (tiền VND) trên các document thỏa điều kiện — backend cộng bằng aggregation. */
export async function sum(name: CollectionName, where: ScopeWhere, field: string): Promise<number> {
  const d = await current()
  if (d.sum) return d.sum(name, where, field)
  return (await find(name, where)).reduce((s, doc) => s + Number(fieldValue(doc, field) ?? 0), 0)
}

/**
 * Cộng theo nhóm trên các document thỏa điều kiện — backend: aggregation MongoDB (Decimal128 cộng chính xác), bản demo:
 * cộng chuỗi thập phân. Tổng trả về dạng chuỗi (số nguyên tiền: `Number(...)`).
 */
export async function groupSum(
  name: CollectionName,
  where: ScopeWhere,
  by: readonly string[],
  fields: readonly string[],
): Promise<GroupRow[]> {
  const d = await current()
  if (d.groupSum) return d.groupSum(name, where, by, fields)
  const groups = new Map<string, GroupRow>()
  for (const doc of await find(name, where)) {
    const key = Object.fromEntries(
      by.map((k) => [k, (fieldValue(doc, k) as string | null | undefined) ?? null]),
    )
    const id = JSON.stringify(by.map((k) => key[k]))
    const g = groups.get(id) ?? { key, sums: Object.fromEntries(fields.map((f) => [f, '0'])) }
    for (const f of fields) g.sums[f] = addDecimal(g.sums[f] as string, String(fieldValue(doc, f) ?? 0))
    groups.set(id, g)
  }
  return [...groups.values()]
}

export async function transaction<T>(names: TxCollections, fn: (tx: Tx) => T): Promise<T> {
  return (await current()).transaction(names, fn)
}

/** Bỏ mọi thay đổi, quay về dữ liệu demo gốc (database/seed) — chỉ bản demo. */
export function resetDemoData(): void {
  driver?.reset?.()
}

/** Chỉ dùng trong test: bỏ dữ liệu trong bộ nhớ nhưng GIỮ thay đổi đã lưu (mô phỏng tải lại trang). */
export function reloadFromStorageForTest(): void {
  driver?.reloadForTest?.()
}

/**
 * Tx trên một nguồn đọc (mảng document đã nạp) + vùng đệm thay đổi. Dùng chung cho bộ điều khiển bộ nhớ và MongoDB:
 * cùng một ngữ nghĩa đọc-thấy-thay-đổi-của-mình, put sao chép document.
 */
export function stageTx(source: (name: CollectionName) => Doc[]): {
  tx: Tx
  staged: Map<CollectionName, Map<string, Doc>>
} {
  const staged = new Map<CollectionName, Map<string, Doc>>()
  const tx: Tx = {
    all(name) {
      const docs = source(name)
      const mine = staged.get(name)
      if (!mine?.size) return docs as never
      const existing = new Set(docs.map((d) => d._id))
      return [
        ...docs.map((d) => mine.get(d._id) ?? d),
        ...[...mine.values()].filter((d) => !existing.has(d._id)),
      ] as never
    },
    put(name, doc) {
      source(name)
      const d = doc as unknown as Doc
      if (typeof d._id !== 'string' || !d._id) throw new Error(`Document thiếu _id (${name})`)
      let mine = staged.get(name)
      if (!mine) staged.set(name, (mine = new Map()))
      mine.set(d._id, structuredClone(d))
    },
  }
  return { tx, staged }
}

/** _id kiểu ObjectId (24 ký tự hex: 8 hex thời gian + 16 hex ngẫu nhiên). */
export function newObjectId(now: Date = new Date()): string {
  const time = Math.floor(now.getTime() / 1000)
    .toString(16)
    .padStart(8, '0')
  const random = crypto.getRandomValues(new Uint8Array(8))
  return time + [...random].map((b) => b.toString(16).padStart(2, '0')).join('')
}
