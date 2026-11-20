/**
 * Chuyển đổi giữa dạng THUẦN JSON của tầng nghiệp vụ dùng chung (frontend/src/nghiep-vu: số lượng = chuỗi thập phân, thời điểm =
 * chuỗi ISO UTC, _id = chuỗi hex — đúng hợp đồng API) và BSON lưu trong MongoDB (Decimal128, Date, ObjectId, int/long).
 *
 * Chiều GHI dựa vào $jsonSchema của từng collection (database/schema/*.json — nguồn sự thật, sinh từ schema_def.py):
 * field khai báo `decimal` → Decimal128, `date` → Date, `objectId` → ObjectId, `int/long` → Int32 hoặc Long.
 * Chiều ĐỌC không cần schema: kiểu BSON tự mô tả. Validator của DB vẫn là chốt chặn cuối (sai kiểu → lỗi 121).
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { Decimal128, Double, Int32, Long, ObjectId } from 'mongodb'
import { ROOT_DIR } from './config.ts'

type Schema = {
  bsonType?: string | string[]
  properties?: Record<string, Schema>
  items?: Schema
}

const SCHEMA_DIR = path.join(ROOT_DIR, 'database', 'schema')

export function loadSchemas(dir: string = SCHEMA_DIR): Map<string, Schema> {
  const out = new Map<string, Schema>()
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'indexes.json')) {
    out.set(f.replace(/\.json$/, ''), JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Schema)
  }
  return out
}

const types = (s: Schema | undefined): string[] =>
  s?.bsonType === undefined ? [] : Array.isArray(s.bsonType) ? s.bsonType : [s.bsonType]

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/** Giá trị thuần → BSON theo schema (field không có trong schema giữ nguyên — validator sẽ chặn nếu sai). */
export function toBson(value: unknown, schema: Schema | undefined): unknown {
  if (value === null || value === undefined) return value
  const t = types(schema)
  if (Array.isArray(value)) return value.map((v) => toBson(v, schema?.items))
  if (typeof value === 'object') {
    if (value instanceof Date || value instanceof ObjectId || value instanceof Decimal128) return value
    const props = schema?.properties ?? {}
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toBson(v, props[k])
    return out
  }
  if (typeof value === 'string') {
    if (t.includes('decimal')) return Decimal128.fromString(value)
    if (t.includes('date')) {
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) throw new Error(`Thời điểm không hợp lệ: ${value}`)
      return d
    }
    if (t.includes('objectId') && /^[0-9a-f]{24}$/i.test(value)) return new ObjectId(value)
    return value
  }
  if (typeof value === 'number') {
    if (t.includes('decimal')) return Decimal128.fromString(String(value))
    if ((t.includes('int') || t.includes('long')) && Number.isInteger(value)) {
      if (value >= INT32_MIN && value <= INT32_MAX && t.includes('int')) return new Int32(value)
      return Long.fromNumber(value)
    }
    if (t.includes('double')) return new Double(value)
    return value
  }
  return value
}

/** BSON → thuần JSON đúng định dạng của tầng nghiệp vụ (và của dữ liệu demo sinh từ seed). */
export function fromBson(value: unknown): unknown {
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) return value.map(fromBson)
  if (value instanceof Decimal128) return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (value instanceof ObjectId) return value.toHexString()
  if (value instanceof Long) return value.toNumber()
  if (value instanceof Int32 || value instanceof Double) return value.valueOf()
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = fromBson(v)
    return out
  }
  return value
}
