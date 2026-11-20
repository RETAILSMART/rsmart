/**
 * Bộ điều khiển dữ liệu TRONG BỘ NHỚ (bản demo trên trình duyệt, test Vitest) — backend Node dùng bộ MongoDB
 * (backend/src/mongoDriver.ts) qua cùng giao diện `DataDriver` của db.ts.
 * - Đọc: nạp lười từng collection từ src/nghiep-vu/fixtures (sinh bởi `npm run fixtures`), bản sao làm việc riêng
 *   (không sửa dữ liệu gốc của module).
 * - Ghi: chỉ qua `transaction()` — hàm nghiệp vụ chạy đồng bộ trên dữ liệu hiện tại + thay đổi đang chờ; ném lỗi
 *   thì KHÔNG ghi gì (mô phỏng session.withTransaction của MongoDB). JavaScript đơn luồng + hàm đồng bộ
 *   ⇒ các giao dịch không xen kẽ nhau.
 * - Lưu: bản mới nhất của mọi document đã đổi được lưu trong localStorage → tải lại trang vẫn còn.
 *   Seed thay đổi (sha khác) thì bỏ thay đổi cũ. Không lưu được (hết dung lượng, chế độ ẩn danh) → vẫn chạy trong phiên.
 */
import {
  type DataDriver,
  type Doc,
  type TxCollections,
  matchesScope,
  normalizeScopes,
  stageTx,
} from './db.ts'
import { COLLECTIONS_KHONG_CO_SEED, type CollectionMap, type CollectionName } from './records.ts'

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
    throw new Error(`Chưa có dữ liệu demo "${name}". Chạy: cd frontend && npm run fixtures`)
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

function collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>> {
  let pending = live.get(name)
  if (!pending) {
    pending = loadCollection(name)
    live.set(name, pending)
    pending.catch(() => live.delete(name))
  }
  return pending as unknown as Promise<Array<CollectionMap[N]>>
}

async function transaction<T>(
  names: TxCollections,
  fn: Parameters<DataDriver['transaction']>[1],
): Promise<T> {
  // arrays: dữ liệu đầy đủ (để commit); views: phần giao dịch được thấy — lọc theo phạm vi ĐÚNG như MongoDB
  const arrays = new Map<CollectionName, Doc[]>()
  const views = new Map<CollectionName, Doc[]>()
  for (const [name, where] of normalizeScopes(names)) {
    const docs = (await collection(name)) as unknown as Doc[]
    arrays.set(name, docs)
    views.set(name, where === null ? docs : docs.filter((d) => matchesScope(d, where)))
  }
  await loadChanges()
  const { tx, staged } = stageTx((name) => {
    const docs = views.get(name)
    if (!docs) throw new Error(`Giao dịch chưa khai báo collection ${name}`)
    return docs
  })
  const result = fn(tx) as T // ném lỗi → thoát, staged bị bỏ
  if (result instanceof Promise) throw new Error('Hàm giao dịch phải đồng bộ')

  // Commit: áp vào dữ liệu đang chạy + ghi nhận thay đổi để lưu
  const pending = changes as Changes
  for (const [name, mine] of staged) {
    const docs = arrays.get(name) as Doc[]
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
function reset(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // bỏ qua
  }
  changes = null
  live.clear()
}

/** Chỉ dùng trong test: bỏ dữ liệu trong bộ nhớ nhưng GIỮ thay đổi đã lưu (mô phỏng tải lại trang). */
function reloadForTest(): void {
  changes = null
  live.clear()
}

export const memoryDriver: DataDriver = {
  collection: collection as DataDriver['collection'],
  transaction: transaction as DataDriver['transaction'],
  reset,
  reloadForTest,
}
