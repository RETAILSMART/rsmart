/**
 * Lớp dữ liệu của tầng nghiệp vụ dùng chung (src/mocks: handlers + services) — CHẠY Ở HAI NƠI (Phase 5):
 * - Trình duyệt / Vitest: bộ điều khiển trong bộ nhớ (memoryDriver.ts — dữ liệu demo từ database/seed + localStorage).
 * - Backend Node: bộ điều khiển MongoDB (backend/src/mongoDriver.ts) đăng ký bằng `setDataDriver` lúc khởi động.
 * Hàm nghiệp vụ không biết mình chạy ở đâu: chỉ gọi `collection()` / `find()` (đọc) và `transaction()` (ghi, hàm ĐỒNG BỘ
 * trên một bản chụp — lỗi thì không ghi gì, như session.withTransaction của MongoDB).
 */
import type { CollectionMap, CollectionName } from './records.ts'

export type Doc = { _id: string }

export interface Tx {
  /** Dữ liệu hiện tại kèm thay đổi đang chờ của chính giao dịch này. */
  all<N extends CollectionName>(name: N): ReadonlyArray<CollectionMap[N]>
  /** Thêm mới hoặc thay thế (theo _id). Document được sao chép tại thời điểm gọi. */
  put<N extends CollectionName>(name: N, doc: CollectionMap[N]): void
}

/** Điều kiện bằng trên field cấp 1 (VD `{ maCuaHang, maSKU }`) — MongoDB dùng được index. */
export type EqualityFilter = Readonly<Record<string, string>>

export interface DataDriver {
  /** Dữ liệu hiện tại của một collection (CHỈ ĐỌC — mọi thay đổi phải qua transaction). */
  collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>>
  /** Document thỏa điều kiện (CHỈ ĐỌC). Vắng → lọc trên `collection()`. Dùng cho collection lớn dần (The_kho). */
  find?<N extends CollectionName>(name: N, filter: EqualityFilter): Promise<Array<CollectionMap[N]>>
  /** `names`: các collection giao dịch sẽ đọc/ghi (được nạp trước). `fn` phải ĐỒNG BỘ. */
  transaction<T>(names: readonly CollectionName[], fn: (tx: Tx) => T): Promise<T>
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

/** Đọc có điều kiện bằng — dùng cho collection lớn dần (sổ kho): backend truy vấn theo index thay vì đọc cả collection. */
export async function find<N extends CollectionName>(
  name: N,
  filter: EqualityFilter,
): Promise<Array<CollectionMap[N]>> {
  const d = await current()
  if (d.find) return d.find(name, filter)
  const entries = Object.entries(filter)
  return (await d.collection(name)).filter((doc) =>
    entries.every(([k, v]) => (doc as unknown as Record<string, unknown>)[k] === v),
  )
}

export async function transaction<T>(names: readonly CollectionName[], fn: (tx: Tx) => T): Promise<T> {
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
