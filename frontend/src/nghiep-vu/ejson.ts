/**
 * Chuyển MongoDB Extended JSON (định dạng của database/seed) sang JSON thuần cho trình duyệt — cùng quy ước với API thật:
 *   {"$oid": "..."}           → "..."        (chuỗi)
 *   {"$date": "...Z"}         → "...Z"       (chuỗi ISO UTC)
 *   {"$numberDecimal": "1.5"} → "1.5"        (chuỗi thập phân — số lượng không bao giờ là số thực)
 *   {"$numberLong": "123"}    → 123          (chỉ khi là số nguyên an toàn)
 * Khóa "$..." khác → báo lỗi (không âm thầm bỏ qua).
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/

export function fromEjson(value: unknown, path = '$'): Json {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: số không hợp lệ ${value}`)
    return value
  }
  if (Array.isArray(value)) return value.map((v, i) => fromEjson(v, `${path}[${i}]`))
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj)
    if (keys.length === 1 && keys[0]?.startsWith('$')) {
      const key = keys[0]
      const inner = obj[key]
      if (typeof inner !== 'string') throw new Error(`${path}: ${key} phải là chuỗi`)
      switch (key) {
        case '$oid':
          if (!/^[0-9a-f]{24}$/.test(inner)) throw new Error(`${path}: $oid không hợp lệ "${inner}"`)
          return inner
        case '$date':
          if (!ISO_INSTANT_RE.test(inner)) throw new Error(`${path}: $date không phải ISO UTC "${inner}"`)
          return inner
        case '$numberDecimal':
          if (!/^-?\d+(\.\d+)?$/.test(inner))
            throw new Error(`${path}: $numberDecimal không hợp lệ "${inner}"`)
          return inner
        case '$numberLong': {
          const n = Number(inner)
          if (!Number.isSafeInteger(n))
            throw new Error(`${path}: $numberLong vượt số nguyên an toàn "${inner}"`)
          return n
        }
        default:
          throw new Error(`${path}: kiểu Extended JSON chưa hỗ trợ ${key}`)
      }
    }
    const bad = keys.find((k) => k.startsWith('$'))
    if (bad) throw new Error(`${path}: khóa không hợp lệ "${bad}"`)
    const out: { [key: string]: Json } = {}
    for (const k of keys) out[k] = fromEjson(obj[k], `${path}.${k}`)
    return out
  }
  throw new Error(`${path}: kiểu dữ liệu không hỗ trợ (${typeof value})`)
}
