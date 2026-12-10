/**
 * Kết quả AI trong collection `AI_ket_qua` (DMC-31) — cho máy chủ KHÔNG có ổ đĩa giữ lâu (Render miễn phí, RSMART_AI=off).
 *
 *   Máy tại cửa hàng (Mac):  lớp AI Python CHỈ ĐỌC Atlas (rsmart_ai, INV-01) → ghi file envelope ai/outputs-atlas (INV-02)
 *                            → `npm run ai-atlas` đẩy NGUYÊN VĂN từng file lên đây (gzip), tài khoản ghi của backend.
 *   Máy chủ Render:          đọc document → giải nén → đúng envelope như đọc file (extraSource).
 *
 * Python không bao giờ ghi DB; chỉ công cụ backend ghi collection này.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Binary, type Db } from 'mongodb'
import { AI_FILES, type AiModule } from '../../frontend/src/nghiep-vu/extraData.ts'

export const COLLECTION_AI_KET_QUA = 'AI_ket_qua'
export const AI_FILE_VAN_HANH = ['export_status.json', 'ai_monitoring.json'] as const
export type AiFileVanHanh = (typeof AI_FILE_VAN_HANH)[number]
export const AI_TEN_FILE = [...Object.values(AI_FILES), ...AI_FILE_VAN_HANH] as const

/** MongoDB giới hạn 16 MB / document — chừa chỗ cho các field khác. */
const TRAN_NEN_BYTE = 15 * 1024 * 1024

export interface AiKetQuaDoc {
  tenFile: string
  moduleId: AiModule | null
  noiDungGzip: Binary
  kichThuoc: number
  sha256: string
  generatedAt: Date | null
  taiLenLuc: Date
  nguon: 'MAY_CUA_HANG'
}

const moduleCuaFile = (ten: string): AiModule | null =>
  (Object.entries(AI_FILES).find(([, f]) => f === ten)?.[0] as AiModule | undefined) ?? null

/** Đóng gói một file kết quả: kiểm JSON hợp lệ (envelope phải đúng moduleId), nén, băm. */
export function dongGoi(tenFile: string, raw: Buffer, now = new Date()): AiKetQuaDoc {
  if (!(AI_TEN_FILE as readonly string[]).includes(tenFile))
    throw new Error(`Không phải file kết quả AI: ${tenFile}`)
  let json: Record<string, unknown>
  try {
    json = JSON.parse(raw.toString('utf8')) as Record<string, unknown>
  } catch {
    throw new Error(`${tenFile}: không phải JSON hợp lệ (đang ghi dở?)`)
  }
  const moduleId = moduleCuaFile(tenFile)
  if (moduleId && json.moduleId !== moduleId)
    throw new Error(`${tenFile}: moduleId ${String(json.moduleId)} ≠ ${moduleId}`)
  if (moduleId && typeof json.contractVersion !== 'string')
    throw new Error(`${tenFile}: thiếu contractVersion — không phải envelope AI`)
  const nen = gzipSync(raw, { level: 9 })
  if (nen.length > TRAN_NEN_BYTE) throw new Error(`${tenFile}: quá lớn sau khi nén (${nen.length} byte)`)
  const g = typeof json.generatedAt === 'string' ? new Date(json.generatedAt) : null
  return {
    tenFile,
    moduleId,
    noiDungGzip: new Binary(nen),
    kichThuoc: raw.length,
    sha256: createHash('sha256').update(raw).digest('hex'),
    generatedAt: moduleId && g && !Number.isNaN(g.getTime()) ? g : null,
    taiLenLuc: now,
    nguon: 'MAY_CUA_HANG',
  }
}

/** Collection chưa có (Atlas tạo trước DMC-31) → tạo theo database/schema/AI_ket_qua.json + index (quyền readWrite đủ). */
export async function damBaoCollection(db: Db, schemaDir: string): Promise<void> {
  const co = await db.listCollections({ name: COLLECTION_AI_KET_QUA }, { nameOnly: true }).toArray()
  if (co.length) return
  const file = path.join(schemaDir, `${COLLECTION_AI_KET_QUA}.json`)
  const schema = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : null
  await db.createCollection(COLLECTION_AI_KET_QUA, {
    ...(schema
      ? { validator: { $jsonSchema: schema }, validationLevel: 'strict', validationAction: 'error' }
      : {}),
  })
  await db.collection(COLLECTION_AI_KET_QUA).createIndex({ tenFile: 1 }, { unique: true })
}

export interface KetQuaTaiLen {
  tenFile: string
  trangThai: 'MOI' | 'KHONG_DOI' | 'KHONG_CO_FILE'
  kichThuoc?: number
}

/**
 * Đẩy các file kết quả trong `dir` lên DB. Kiểm TẤT CẢ trước khi ghi (một file hỏng → không ghi gì).
 * Nội dung không đổi (cùng sha256) → bỏ qua.
 */
export async function taiLenKetQua(db: Db, dir: string, now = new Date()): Promise<KetQuaTaiLen[]> {
  const docs: AiKetQuaDoc[] = []
  const kq: KetQuaTaiLen[] = []
  for (const ten of AI_TEN_FILE) {
    const f = path.join(dir, ten)
    if (!existsSync(f)) {
      kq.push({ tenFile: ten, trangThai: 'KHONG_CO_FILE' })
      continue
    }
    docs.push(dongGoi(ten, readFileSync(f), now))
  }
  if (!docs.some((d) => d.moduleId))
    throw new Error(`Không có envelope AI nào trong ${dir} — chạy lớp AI trước.`)
  const col = db.collection<AiKetQuaDoc>(COLLECTION_AI_KET_QUA)
  const cu = new Map(
    (await col.find({}, { projection: { tenFile: 1, sha256: 1 } }).toArray()).map((d) => [
      d.tenFile,
      d.sha256,
    ]),
  )
  for (const d of docs) {
    if (cu.get(d.tenFile) === d.sha256) {
      kq.push({ tenFile: d.tenFile, trangThai: 'KHONG_DOI', kichThuoc: d.kichThuoc })
      continue
    }
    await col.updateOne({ tenFile: d.tenFile }, { $set: d }, { upsert: true })
    kq.push({ tenFile: d.tenFile, trangThai: 'MOI', kichThuoc: d.kichThuoc })
  }
  return kq
}

/**
 * Bộ đọc cho máy chủ: hỏi sha256 (nhẹ) tối đa mỗi `ttlMs`; đổi → tải + giải nén một lần, giữ trong bộ nhớ.
 * Lỗi kết nối → trả bản đang giữ (hoặc null) — màn AI không được làm hỏng API.
 */
export function taoBoDocKetQua(db: Db, o: { ttlMs?: number; now?: () => number } = {}) {
  const ttl = o.ttlMs ?? 30_000
  const now = o.now ?? Date.now
  const cache = new Map<string, { sha: string; data: Record<string, unknown>; kiemLuc: number }>()
  const col = db.collection<AiKetQuaDoc>(COLLECTION_AI_KET_QUA)

  return async function doc(tenFile: string): Promise<Record<string, unknown> | null> {
    const hit = cache.get(tenFile)
    if (hit && now() - hit.kiemLuc < ttl) return hit.data
    try {
      const meta = await col.findOne({ tenFile }, { projection: { sha256: 1 } })
      if (!meta) {
        cache.delete(tenFile)
        return null
      }
      if (hit && hit.sha === meta.sha256) {
        hit.kiemLuc = now()
        return hit.data
      }
      const full = await col.findOne({ tenFile })
      if (!full) return null
      const raw = gunzipSync(Buffer.from(full.noiDungGzip.buffer))
      const data = JSON.parse(raw.toString('utf8')) as Record<string, unknown>
      cache.set(tenFile, { sha: full.sha256, data, kiemLuc: now() })
      return data
    } catch (e) {
      console.warn(
        `Không đọc được kết quả AI ${tenFile} từ DB: ${e instanceof Error ? e.message : String(e)}`,
      )
      return hit?.data ?? null
    }
  }
}
