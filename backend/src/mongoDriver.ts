/**
 * Bộ điều khiển dữ liệu MongoDB cho tầng nghiệp vụ dùng chung (frontend/src/nghiep-vu/db.ts › DataDriver).
 *
 * - `collection(name)`: đọc toàn bộ collection (thứ tự tự nhiên = thứ tự nạp, giống dữ liệu demo), đổi BSON → thuần.
 * - `find(name, where)` / `sum(name, where, field)`: đọc / cộng có điều kiện (theo index) — cho collection lớn dần.
 * - `transaction(names, fn)`: MỘT giao dịch MongoDB (session.withTransaction, readConcern snapshot, writeConcern majority —
 *   CLAUDE.md INV-07). Nạp bản chụp các collection khai báo, chạy hàm nghiệp vụ ĐỒNG BỘ, ghi lại mọi document đã đổi
 *   (replaceOne theo _id). Xung đột ghi đồng thời → MongoDB báo TransientTransactionError → withTransaction chạy lại hàm
 *   trên dữ liệu mới. Lỗi nghiệp vụ → hủy giao dịch, không ghi gì.
 * - Giao dịch có PHẠM VI (Phase 5 · B4): collection khai báo kèm `where` chỉ nạp document thỏa điều kiện (hóa đơn theo
 *   idempotencyKey / khách, phiếu trả theo hóa đơn gốc…) → thời gian thanh toán không tăng theo số hóa đơn đã có. An toàn
 *   đồng thời vẫn giữ: document bị hai giao dịch cùng sửa → xung đột → chạy lại; trùng khóa duy nhất (VD hai lần gửi cùng
 *   idempotencyKey) → chạy lại MỘT lần, lần sau dịch vụ thấy bản ghi kia.
 * - Sổ kho và nhật ký (`The_kho`, `Audit_log`) chỉ GHI THÊM: không nạp cả collection vào giao dịch (lớn dần theo thời
 *   gian); đọc toàn bộ hai collection này trong giao dịch báo lỗi ngay thay vì âm thầm chậm (khai báo phạm vi để đọc).
 */
import {
  type AnyBulkWriteOperation,
  type ClientSession,
  type Db,
  type Document,
  type Filter,
  type MongoClient,
  MongoServerError,
  type ObjectId,
} from 'mongodb'
import {
  type DataDriver,
  type Doc,
  type ScopeFilter,
  type ScopeWhere,
  type Tx,
  normalizeScopes,
  stageTx,
} from '../../frontend/src/nghiep-vu/db.ts'
import type { CollectionName } from '../../frontend/src/nghiep-vu/records.ts'
import { BusinessError } from '../../frontend/src/nghiep-vu/services/core.ts'
import { fromBson, loadSchemas, toBson } from './bson.ts'

export const APPEND_ONLY: ReadonlySet<CollectionName> = new Set(['The_kho', 'Audit_log'])

const NO_DOCS: Doc[] = []

/** Điều kiện của tầng nghiệp vụ → bộ lọc MongoDB (giá trị là chuỗi → khớp BSON string, dùng được index). */
function toMongoFilter(f: ScopeFilter): Filter<Document> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(f)) {
    if (v === null || typeof v === 'string') out[k] = v
    else if (Array.isArray(v)) out[k] = { $in: v }
    else if ('sign' in v) out[k] = v.sign === '+' ? { $gt: 0 } : { $lt: 0 }
    else {
      const r = v as { gte?: string; lte?: string }
      const range: Record<string, string> = {}
      if (r.gte !== undefined) range.$gte = r.gte
      if (r.lte !== undefined) range.$lte = r.lte
      out[k] = range
    }
  }
  return out
}

/** null = không khớp document nào (OR rỗng — collection chỉ ghi thêm trong giao dịch). */
export function toMongoWhere(where: ScopeWhere): Filter<Document> | null {
  const list = (Array.isArray(where) ? where : [where]) as readonly ScopeFilter[]
  if (!list.length) return null
  return list.length === 1 ? toMongoFilter(list[0] as ScopeFilter) : { $or: list.map(toMongoFilter) }
}

const isDuplicateKey = (e: unknown) => e instanceof MongoServerError && e.code === 11000

export function createMongoDriver(client: MongoClient, db: Db): DataDriver {
  const schemas = loadSchemas()

  async function load(name: CollectionName, session?: ClientSession, where?: ScopeWhere): Promise<Doc[]> {
    const filter = where === undefined ? {} : toMongoWhere(where)
    if (filter === null) return []
    const docs = await db
      .collection(name)
      .find(filter, session ? { session } : {})
      .toArray()
    return docs.map((d) => fromBson(d) as Doc)
  }

  async function writeBack(staged: Map<CollectionName, Map<string, Doc>>, session: ClientSession) {
    for (const [name, docs] of staged) {
      const schema = schemas.get(name)
      if (!schema) throw new Error(`Không có schema cho collection ${name}`)
      const ops = [...docs.values()].map((d): AnyBulkWriteOperation => {
        // _id chuyển theo schema: ObjectId cho hầu hết collection, chuỗi cho Bo_dem ("THE_KHO", "XH", "LH202611"…)
        const replacement = toBson(d, schema) as Record<string, unknown> & { _id: ObjectId | string }
        return { replaceOne: { filter: { _id: replacement._id as ObjectId }, replacement, upsert: true } }
      })
      if (ops.length) await db.collection(name).bulkWrite(ops, { session, ordered: true })
    }
  }

  return {
    async collection(name) {
      return (await load(name)) as never
    },

    async find(name, where) {
      return (await load(name, undefined, where)) as never
    },

    async sum(name, where, field) {
      const filter = toMongoWhere(where)
      if (filter === null) return 0
      const [row] = await db
        .collection(name)
        .aggregate<{ t: unknown }>([{ $match: filter }, { $group: { _id: null, t: { $sum: '$' + field } } }])
        .toArray()
      return Number(row?.t ?? 0)
    },

    async groupSum(name, where, by, fields) {
      const filter = toMongoWhere(where)
      if (filter === null) return []
      const id = Object.fromEntries(by.map((k, i) => ['k' + i, '$' + k]))
      const sums = Object.fromEntries(fields.map((f, i) => ['s' + i, { $sum: '$' + f }]))
      const rows = await db
        .collection(name)
        .aggregate<Record<string, unknown> & { _id: Record<string, unknown> }>([
          { $match: filter },
          { $group: { _id: id, ...sums } },
        ])
        .toArray()
      // Decimal128 / int / long → chuỗi thập phân chính xác (cùng dạng với bản demo)
      return rows.map((r) => ({
        key: Object.fromEntries(by.map((k, i) => [k, (r._id['k' + i] as string | null | undefined) ?? null])),
        sums: Object.fromEntries(fields.map((f, i) => [f, String(r['s' + i] ?? 0)])),
      }))
    },

    async transaction(names, fn) {
      const scopes = normalizeScopes(names)
      const once = async () => {
        const session = client.startSession()
        try {
          let result: unknown
          await session.withTransaction(
            async () => {
              const arrays = new Map<CollectionName, Doc[]>()
              for (const [name, where] of scopes) {
                if (where === null && APPEND_ONLY.has(name)) arrays.set(name, NO_DOCS)
                else arrays.set(name, await load(name, session, where ?? undefined))
              }
              const { tx: inner, staged } = stageTx((name) => {
                const docs = arrays.get(name)
                if (!docs) throw new Error(`Giao dịch chưa khai báo collection ${name}`)
                return docs
              })
              const tx: Tx = {
                all(name) {
                  if (APPEND_ONLY.has(name) && scopes.get(name) === null)
                    throw new Error(
                      `${name} chỉ ghi thêm — không đọc toàn bộ trong giao dịch (khai báo phạm vi để đọc có điều kiện)`,
                    )
                  return inner.all(name)
                },
                put: inner.put,
              }
              result = fn(tx)
              if (result instanceof Promise) throw new Error('Hàm giao dịch phải đồng bộ')
              await writeBack(staged, session)
            },
            {
              readConcern: { level: 'snapshot' },
              writeConcern: { w: 'majority' },
              readPreference: 'primary',
            },
          )
          return result as never
        } finally {
          await session.endSession()
        }
      }
      try {
        return await once()
      } catch (e) {
        if (!isDuplicateKey(e)) throw e
      }
      // Trùng khóa duy nhất: thường do 2 yêu cầu cùng lúc (VD POS gửi lại cùng idempotencyKey) — chạy lại MỘT lần trên dữ
      // liệu mới: lần này dịch vụ thấy bản ghi kia (trả chứng từ cũ / báo lỗi nghiệp vụ rõ ràng)
      try {
        return await once()
      } catch (e) {
        if (isDuplicateKey(e)) {
          throw new BusinessError(
            409,
            'DU_LIEU_TRUNG',
            'Dữ liệu vừa bị thay đổi hoặc trùng với bản ghi đã có (có thể do thao tác đồng thời) — tải lại rồi thử lại.',
          )
        }
        throw e
      }
    },
  }
}
