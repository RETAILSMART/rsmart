/**
 * Bộ điều khiển dữ liệu MongoDB cho tầng nghiệp vụ dùng chung (web/src/mocks/db.ts › DataDriver).
 *
 * - `collection(name)`: đọc toàn bộ collection (thứ tự tự nhiên = thứ tự nạp, giống dữ liệu demo), đổi BSON → thuần.
 * - `find(name, filter)`: đọc có điều kiện bằng (theo index) — cho collection lớn dần như sổ kho.
 * - `transaction(names, fn)`: MỘT giao dịch MongoDB (session.withTransaction, readConcern snapshot, writeConcern majority —
 *   CLAUDE.md INV-07). Nạp bản chụp các collection khai báo, chạy hàm nghiệp vụ ĐỒNG BỘ, ghi lại mọi document đã đổi
 *   (replaceOne theo _id). Xung đột ghi đồng thời → MongoDB báo TransientTransactionError → withTransaction chạy lại hàm
 *   trên dữ liệu mới. Lỗi nghiệp vụ → hủy giao dịch, không ghi gì.
 * - Sổ kho và nhật ký (`The_kho`, `Audit_log`) chỉ GHI THÊM: không nạp vào giao dịch (lớn dần theo thời gian); hàm nào
 *   đọc toàn bộ hai collection này trong giao dịch sẽ báo lỗi ngay thay vì âm thầm chậm.
 *
 * Giới hạn đã biết (tối ưu ở sprint B4): giao dịch bán hàng còn nạp toàn bộ Hoa_don/Tra_hang/So_quy để chống ghi trùng và
 * tra hóa đơn gốc — chấp nhận ở quy mô demo, phải thay bằng truy vấn có điều kiện trước pilot.
 */
import {
  type AnyBulkWriteOperation,
  type ClientSession,
  type Db,
  type MongoClient,
  MongoServerError,
  type ObjectId,
} from 'mongodb'
import { type DataDriver, type Doc, type Tx, stageTx } from '../../web/src/mocks/db.ts'
import type { CollectionName } from '../../web/src/mocks/records.ts'
import { BusinessError } from '../../web/src/mocks/services/core.ts'
import { fromBson, loadSchemas, toBson } from './bson.ts'

export const APPEND_ONLY: ReadonlySet<CollectionName> = new Set(['The_kho', 'Audit_log'])

const NO_DOCS: Doc[] = []

export function createMongoDriver(client: MongoClient, db: Db): DataDriver {
  const schemas = loadSchemas()

  async function load(name: CollectionName, session?: ClientSession): Promise<Doc[]> {
    const docs = await db
      .collection(name)
      .find({}, session ? { session } : {})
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

    async find(name, filter) {
      // Điều kiện bằng trên field chuỗi cấp 1 → giữ nguyên giá trị (khớp BSON string, dùng được index)
      const docs = await db
        .collection(name)
        .find({ ...filter })
        .toArray()
      return docs.map((d) => fromBson(d) as Doc) as never
    },

    async transaction(names, fn) {
      const session = client.startSession()
      try {
        let result: unknown
        await session.withTransaction(
          async () => {
            const arrays = new Map<CollectionName, Doc[]>()
            for (const name of names)
              arrays.set(name, APPEND_ONLY.has(name) ? NO_DOCS : await load(name, session))
            const { tx: inner, staged } = stageTx((name) => {
              const docs = arrays.get(name)
              if (!docs) throw new Error(`Giao dịch chưa khai báo collection ${name}`)
              return docs
            })
            const tx: Tx = {
              all(name) {
                if (APPEND_ONLY.has(name))
                  throw new Error(
                    `${name} chỉ ghi thêm — không đọc toàn bộ trong giao dịch (dùng truy vấn có điều kiện)`,
                  )
                return inner.all(name)
              },
              put: inner.put,
            }
            result = fn(tx)
            if (result instanceof Promise) throw new Error('Hàm giao dịch phải đồng bộ')
            await writeBack(staged, session)
          },
          { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' },
        )
        return result as never
      } catch (e) {
        if (e instanceof MongoServerError && e.code === 11000) {
          throw new BusinessError(
            409,
            'DU_LIEU_TRUNG',
            'Dữ liệu vừa bị thay đổi hoặc trùng với bản ghi đã có (có thể do thao tác đồng thời) — tải lại rồi thử lại.',
          )
        }
        throw e
      } finally {
        await session.endSession()
      }
    },
  }
}
