/**
 * Kiểm document theo ĐÚNG `$jsonSchema` của MongoDB (database/schema/*.json) ngay trong bộ test của web — bản demo
 * (bộ nhớ) không có validator, nên trước đây có thể ghi document mà MongoDB sẽ từ chối (VD mã hành động nhật ký có chữ
 * số, phát hiện ở Phase 5 · B5). Bộ test bọc bộ điều khiển bộ nhớ bằng `schemaCheckedDriver`: mọi `tx.put` sai schema
 * ném lỗi ngay, như MongoDB từ chối khi commit.
 *
 * Dữ liệu demo là JSON thuần: objectId = chuỗi 24 hex, date = chuỗi ISO, decimal = chuỗi thập phân, int/long = số nguyên.
 */
import type { DataDriver, Doc, Tx } from '../nghiep-vu/db.ts'
import type { CollectionName } from '../nghiep-vu/records.ts'

interface Schema {
  bsonType?: string | string[]
  required?: string[]
  properties?: Record<string, Schema>
  additionalProperties?: boolean
  items?: Schema
  enum?: unknown[]
  pattern?: string
  minimum?: number
  maximum?: number
  /** $jsonSchema kiểu cũ (draft 4): `true` = `minimum` loại trừ. */
  exclusiveMinimum?: number | boolean
  multipleOf?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  uniqueItems?: boolean
}

const HEX24 = /^[0-9a-f]{24}$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const DECIMAL = /^-?\d+(\.\d+)?$/

function isType(v: unknown, t: string): boolean {
  switch (t) {
    case 'null':
      return v === null
    case 'string':
      return typeof v === 'string'
    case 'bool':
      return typeof v === 'boolean'
    case 'int':
    case 'long':
      return typeof v === 'number' && Number.isInteger(v)
    case 'double':
      return typeof v === 'number'
    case 'decimal':
      return typeof v === 'string' && DECIMAL.test(v)
    case 'date':
      return typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v))
    case 'objectId':
      return typeof v === 'string' && HEX24.test(v)
    case 'array':
      return Array.isArray(v)
    case 'object':
      return v !== null && typeof v === 'object' && !Array.isArray(v)
    default:
      return false
  }
}

const num = (v: unknown) =>
  typeof v === 'number' ? v : typeof v === 'string' && DECIMAL.test(v) ? Number(v) : null

/** Danh sách lỗi (rỗng = hợp lệ). */
export function validateDoc(v: unknown, s: Schema, path = '$'): string[] {
  const out: string[] = []
  const types = s.bsonType === undefined ? null : Array.isArray(s.bsonType) ? s.bsonType : [s.bsonType]
  if (types && !types.some((t) => isType(v, t))) {
    out.push(`${path}: cần ${types.join('|')}, gặp ${JSON.stringify(v)?.slice(0, 60)}`)
    return out
  }
  if (v === null) return out
  if (s.enum && !s.enum.includes(v)) out.push(`${path}: ${JSON.stringify(v)} ngoài enum`)
  if (typeof v === 'string') {
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) out.push(`${path}: "${v}" không khớp ${s.pattern}`)
    if (s.minLength !== undefined && [...v].length < s.minLength) out.push(`${path}: ngắn hơn ${s.minLength}`)
    if (s.maxLength !== undefined && [...v].length > s.maxLength) out.push(`${path}: dài hơn ${s.maxLength}`)
  }
  const n = types?.some((t) => ['int', 'long', 'double', 'decimal'].includes(t)) ? num(v) : null
  if (n !== null) {
    if (s.minimum !== undefined) {
      if (s.exclusiveMinimum === true ? n <= s.minimum : n < s.minimum)
        out.push(`${path}: ${n} ${s.exclusiveMinimum === true ? '≤' : '<'} ${s.minimum}`)
    }
    if (s.maximum !== undefined && n > s.maximum) out.push(`${path}: ${n} > ${s.maximum}`)
    if (typeof s.exclusiveMinimum === 'number' && n <= s.exclusiveMinimum)
      out.push(`${path}: ${n} ≤ ${s.exclusiveMinimum}`)
    if (s.multipleOf !== undefined && n % s.multipleOf !== 0)
      out.push(`${path}: ${n} không chia hết ${s.multipleOf}`)
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) out.push(`${path}: ít hơn ${s.minItems} phần tử`)
    if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length)
      out.push(`${path}: phần tử trùng`)
    if (s.items) v.forEach((x, i) => out.push(...validateDoc(x, s.items as Schema, `${path}[${i}]`)))
  } else if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    for (const k of s.required ?? []) if (!(k in o)) out.push(`${path}.${k}: thiếu field bắt buộc`)
    for (const [k, x] of Object.entries(o)) {
      const sub = s.properties?.[k]
      if (sub) out.push(...validateDoc(x, sub, `${path}.${k}`))
      else if (s.additionalProperties === false) out.push(`${path}.${k}: field không có trong schema`)
    }
  }
  return out
}

const schemaFiles = import.meta.glob<Schema>('../../../database/schema/*.json', {
  eager: true,
  import: 'default',
})

export const SCHEMAS: ReadonlyMap<string, Schema> = new Map(
  Object.entries(schemaFiles)
    .filter(([f]) => !f.endsWith('/indexes.json'))
    .map(([f, s]) => [f.replace(/^.*\/(\w+)\.json$/, '$1'), s]),
)

/** Bộ điều khiển kiểm schema mọi document được ghi (bọc bộ nhớ của bản demo trong test). */
export function schemaCheckedDriver(inner: DataDriver): DataDriver {
  return {
    ...inner,
    transaction(names, fn) {
      return inner.transaction(names, (tx) => {
        const checked: Tx = {
          all: (name) => tx.all(name),
          put(name, doc) {
            const schema = SCHEMAS.get(name as CollectionName)
            if (!schema) throw new Error(`Không có schema cho ${name}`)
            const errors = validateDoc(doc as unknown as Doc, schema)
            if (errors.length)
              throw new Error(`MongoDB sẽ từ chối document ${name}: ${errors.slice(0, 5).join('; ')}`)
            tx.put(name, doc)
          },
        }
        return fn(checked)
      })
    },
  }
}
