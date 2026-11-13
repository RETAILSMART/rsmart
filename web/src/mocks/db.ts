/**
 * "Database" của API giả lập.
 * - Đọc: nạp lười từng collection từ src/mocks/fixtures (sinh bởi `npm run fixtures`), bản sao làm việc riêng
 *   (không sửa dữ liệu gốc của module).
 * - Ghi: chỉ qua `transaction()` — hàm nghiệp vụ chạy đồng bộ trên dữ liệu hiện tại + thay đổi đang chờ; ném lỗi
 *   thì KHÔNG ghi gì (mô phỏng session.withTransaction của MongoDB). JavaScript đơn luồng + hàm đồng bộ
 *   ⇒ các giao dịch không xen kẽ nhau.
 * - Lưu: bản mới nhất của mọi document đã đổi được lưu trong localStorage → tải lại trang vẫn còn.
 *   Seed thay đổi (sha khác) thì bỏ thay đổi cũ. Không lưu được (hết dung lượng, chế độ ẩn danh) → vẫn chạy trong phiên.
 */
import { COLLECTIONS_KHONG_CO_SEED, type CollectionMap, type CollectionName } from './records.ts'

type Doc = { _id: string }
type Changes = Partial<Record<CollectionName, Record<string, Doc>>>

const loaders = import.meta.glob<unknown>('./fixtures/*.json', { import: 'default' })
const STORAGE_KEY = 'rsmart.demo.thayDoi.v1'

interface StoredChanges {
  nguon: string
  thayDoi: Changes
}

let changes: Changes | null = null
let sourceHash: string | null = null
let persistWarned = false
const live = new Map<CollectionName, Promise<Doc[]>>()

async function loadChanges(): Promise<Changes> {
  if (changes) return changes
  const manifestLoader = loaders['./fixtures/manifest.json']
  const manifest = manifestLoader ? ((await manifestLoader()) as { sha256Nguon?: string }) : {}
  sourceHash = manifest.sha256Nguon ?? 'khong-ro'
  let stored: StoredChanges | null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    stored = raw ? (JSON.parse(raw) as StoredChanges) : null
  } catch {
    stored = null
  }
  changes = stored && stored.nguon === sourceHash && stored.thayDoi ? stored.thayDoi : {}
  return changes
}

function persist(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ nguon: sourceHash, thayDoi: changes }))
  } catch {
    if (!persistWarned) {
      persistWarned = true
      console.warn(
        'Không lưu được thay đổi dữ liệu demo vào trình duyệt — thay đổi chỉ còn đến khi tải lại trang.',
      )
    }
  }
}

async function loadCollection(name: CollectionName): Promise<Doc[]> {
  const load = loaders[`./fixtures/${name}.json`]
  if (!load && !COLLECTIONS_KHONG_CO_SEED.has(name)) {
    throw new Error(`Chưa có dữ liệu demo "${name}". Chạy: cd web && npm run fixtures`)
  }
  const [pristine, pending] = await Promise.all([load ? load() : [], loadChanges()])
  const docs = structuredClone(pristine) as Doc[]
  const changed = pending[name]
  if (changed) {
    const index = new Map(docs.map((d, i) => [d._id, i]))
    for (const doc of Object.values(changed)) {
      const i = index.get(doc._id)
      if (i === undefined) docs.push(structuredClone(doc))
      else docs[i] = structuredClone(doc)
    }
  }
  return docs
}

/** Dữ liệu hiện tại của một collection (CHỈ ĐỌC — mọi thay đổi phải qua transaction). */
export function collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>> {
  let pending = live.get(name)
  if (!pending) {
    pending = loadCollection(name)
    live.set(name, pending)
    pending.catch(() => live.delete(name))
  }
  return pending as unknown as Promise<Array<CollectionMap[N]>>
}

export interface Tx {
  /** Dữ liệu hiện tại kèm thay đổi đang chờ của chính giao dịch này. */
  all<N extends CollectionName>(name: N): ReadonlyArray<CollectionMap[N]>
  /** Thêm mới hoặc thay thế (theo _id). Document được sao chép tại thời điểm gọi. */
  put<N extends CollectionName>(name: N, doc: CollectionMap[N]): void
}

/**
 * Chạy một giao dịch ghi. `fn` phải ĐỒNG BỘ; trả kết quả hoặc ném lỗi (lỗi → không ghi gì).
 * `names`: các collection giao dịch sẽ đọc/ghi (được nạp trước).
 */
export async function transaction<T>(names: readonly CollectionName[], fn: (tx: Tx) => T): Promise<T> {
  const arrays = new Map<CollectionName, Doc[]>()
  for (const name of names) arrays.set(name, await collection(name))
  await loadChanges()
  const staged = new Map<CollectionName, Map<string, Doc>>()
  const source = (name: CollectionName): Doc[] => {
    const docs = arrays.get(name)
    if (!docs) throw new Error(`Giao dịch chưa khai báo collection ${name}`)
    return docs
  }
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
  const result = fn(tx) // ném lỗi → thoát, staged bị bỏ
  if (result instanceof Promise) throw new Error('Hàm giao dịch phải đồng bộ')

  // Commit: áp vào dữ liệu đang chạy + ghi nhận thay đổi để lưu
  const pending = changes as Changes
  for (const [name, mine] of staged) {
    const docs = source(name)
    const index = new Map(docs.map((d, i) => [d._id, i]))
    const bucket = (pending[name] ??= {})
    for (const doc of mine.values()) {
      const i = index.get(doc._id)
      if (i === undefined) docs.push(doc)
      else docs[i] = doc
      bucket[doc._id] = doc
    }
  }
  if (staged.size) persist()
  return result
}

/** Bỏ mọi thay đổi, quay về dữ liệu demo gốc (database/seed). */
export function resetDemoData(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // bỏ qua
  }
  changes = null
  live.clear()
}

/** _id kiểu ObjectId (24 ký tự hex: 8 hex thời gian + 16 hex ngẫu nhiên). */
export function newObjectId(now: Date = new Date()): string {
  const time = Math.floor(now.getTime() / 1000)
    .toString(16)
    .padStart(8, '0')
  const random = crypto.getRandomValues(new Uint8Array(8))
  return time + [...random].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Chỉ dùng trong test: bỏ dữ liệu trong bộ nhớ nhưng GIỮ thay đổi đã lưu (mô phỏng tải lại trang). */
export function reloadFromStorageForTest(): void {
  changes = null
  live.clear()
}
