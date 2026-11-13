/**
 * "Database" của API giả lập: nạp lười từng collection từ src/mocks/fixtures (sinh bởi `npm run fixtures`).
 * Chỉ collection nào được gọi mới được tải → trang đầu không phải tải cả 2,3 MB dữ liệu.
 */
import type { CollectionMap, CollectionName } from './records.ts'

const loaders = import.meta.glob<unknown[]>('./fixtures/*.json', { import: 'default' })
const cache = new Map<CollectionName, Promise<unknown[]>>()

export function collection<N extends CollectionName>(name: N): Promise<Array<CollectionMap[N]>> {
  let pending = cache.get(name)
  if (!pending) {
    const load = loaders[`./fixtures/${name}.json`]
    if (!load) {
      return Promise.reject(new Error(`Chưa có dữ liệu demo "${name}". Chạy: cd web && npm run fixtures`))
    }
    pending = load()
    cache.set(name, pending)
  }
  return pending as Promise<Array<CollectionMap[N]>>
}
