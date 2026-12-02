/**
 * Sao lưu MongoDB hằng đêm (CLAUDE.md §17) — chủ dự án chốt 18/11/2026:
 * - Lưu vào thư mục trên máy (RSMART_BACKUP_DIR) + chép sang ổ ngoài / thư mục đồng bộ (RSMART_BACKUP_COPY_DIR) nếu có.
 * - MÃ HÓA AES-256-GCM bằng khóa tự sinh trên máy (RSMART_BACKUP_KEY trong backend/.env.local, chỉ chủ máy đọc được).
 *   Mất khóa = không khôi phục được → chủ cửa hàng chép khóa ra nơi an toàn.
 * - 01:30 giờ VN mỗi đêm (trước lượt AI 02:00), giữ 14 bản hằng ngày + 8 bản Chủ nhật gần nhất, có nút "Sao lưu ngay".
 *
 * Định dạng file `.rsmb`: "RSMB1" (5 byte) + IV (12 byte) + dữ liệu mã hóa (mongodump --archive --gzip) + thẻ GCM (16 byte).
 * Chuỗi kết nối truyền cho mongodump qua file cấu hình tạm quyền 600 (không lộ trên dòng lệnh — INV-14).
 */
import { spawn } from 'node:child_process'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import {
  type Stats,
  chmodSync,
  closeSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SaoLuuTrangThai } from '../../frontend/src/api/types.ts'
import type { BackupService } from '../../frontend/src/nghiep-vu/extraData.ts'
import { scrub } from './aiRunner.ts'
import { type DailyJob, type DailyJobOptions, startDailyJob } from './lichHangNgay.ts'

const MAGIC = Buffer.from('RSMB1')
const IV_LEN = 12
const TAG_LEN = 16
export const KEEP_DAILY = 14
export const KEEP_WEEKLY = 8
export const STALE_HOURS = 26
const VN_OFFSET_MS = 7 * 3_600_000
// rsmart_20261118T0130.rsmb · rsmart_20261118T1436_truoc-ban-that.rsmb (bản tự tạo trước thao tác xóa / ghi đè dữ liệu)
const FILE_RE = /^rsmart_(\d{8})T(\d{4})(?:_truoc-([a-z0-9-]{1,40}))?\.rsmb$/
/** Giữ MỌI bản trong khoảng này (chủ dự án chốt 18/11/2026 — bản tạo tay cùng ngày không thay bản tự động). */
export const KEEP_ALL_HOURS = 48

export const keyId = (key: Buffer) => createHash('sha256').update(key).digest('hex').slice(0, 8)

export function parseKey(hex: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Khóa sao lưu phải là 64 ký tự hex (32 byte)')
  return Buffer.from(hex, 'hex')
}

/** Ngày giờ VN của tên file: rsmart_20261118T0130.rsmb; `truoc` = thao tác sắp làm → rsmart_…_truoc-ban-that.rsmb. */
export function backupName(at: Date, truoc?: string | null): string {
  const vn = new Date(at.getTime() + VN_OFFSET_MS).toISOString()
  if (truoc && !/^[a-z0-9-]{1,40}$/.test(truoc)) throw new Error(`Nhãn thao tác không hợp lệ: ${truoc}`)
  return `rsmart_${vn.slice(0, 10).replaceAll('-', '')}T${vn.slice(11, 16).replace(':', '')}${truoc ? `_truoc-${truoc}` : ''}.rsmb`
}

/** Thời điểm tạo (UTC) theo tên file. */
function fileTime(name: string): number {
  const [, d, t] = FILE_RE.exec(name) as RegExpExecArray
  return (
    Date.UTC(+d!.slice(0, 4), +d!.slice(4, 6) - 1, +d!.slice(6, 8), +t!.slice(0, 2), +t!.slice(2, 4)) -
    VN_OFFSET_MS
  )
}

/**
 * Bản cần xóa. Giữ: (1) MỌI bản tạo trong 48 giờ gần nhất; (2) bản trước thao tác lớn (`_truoc-…`) — không bao giờ tự xóa;
 * (3) bản mới nhất mỗi ngày của 14 ngày gần nhất + mỗi Chủ nhật của 8 Chủ nhật gần nhất (tính trên bản thường); (4) bản mới nhất.
 */
export function filesToDelete(
  names: string[],
  now: Date = new Date(),
  keepDaily = KEEP_DAILY,
  keepWeekly = KEEP_WEEKLY,
): string[] {
  const sorted = names
    .filter((n) => FILE_RE.test(n))
    .sort()
    .reverse()
  const keep = new Set<string>(sorted.slice(0, 1))
  for (const n of sorted) {
    if ((FILE_RE.exec(n) as RegExpExecArray)[3]) keep.add(n)
    if (now.getTime() - fileTime(n) <= KEEP_ALL_HOURS * 3_600_000) keep.add(n)
  }
  const days: string[] = []
  const sundays: string[] = []
  for (const n of sorted) {
    const m = FILE_RE.exec(n) as RegExpExecArray
    if (m[3]) continue
    const day = m[1] as string
    if (!days.includes(day)) {
      days.push(day)
      if (days.length <= keepDaily) keep.add(n)
      const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8)))
      if (d.getUTCDay() === 0 && !sundays.includes(day)) {
        sundays.push(day)
        if (sundays.length <= keepWeekly) keep.add(n)
      }
    }
  }
  return sorted.filter((n) => !keep.has(n))
}

export interface BackupOptions {
  mongoUri: string
  dbName: string
  key: Buffer
  dir: string
  copyDir?: string | null
  mongodump?: string
  now?: () => Date
  /** Thao tác sắp làm (vd. "ban-that", "khoi-phuc-ghi-de") → bản giữ vĩnh viễn, không tự xóa. */
  truoc?: string | null
}

export interface BackupResult {
  file: string
  sizeBytes: number
  sha256: string
  copied: boolean
  copyError: string | null
  deleted: string[]
}

function withUriConfig<T>(uri: string, fn: (cfgFile: string) => Promise<T>): Promise<T> {
  const tmp = mkdtempSync(path.join(tmpdir(), 'rsmart-sl-'))
  const cfgFile = path.join(tmp, 'mongo.yaml')
  writeFileSync(cfgFile, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 })
  return fn(cfgFile).finally(() => rmSync(tmp, { recursive: true, force: true }))
}

/** mongodump → gzip archive → AES-256-GCM → file .rsmb (ghi file tạm rồi đổi tên). */
export async function createBackup(o: BackupOptions): Promise<BackupResult> {
  mkdirSync(o.dir, { recursive: true })
  const at = (o.now ?? (() => new Date()))()
  const name = backupName(at, o.truoc)
  const target = path.join(o.dir, name)
  const tmpFile = `${target}.tmp`
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv('aes-256-gcm', o.key, iv)
  await withUriConfig(o.mongoUri, async (cfgFile) => {
    const child = spawn(
      o.mongodump ?? 'mongodump',
      ['--config', cfgFile, '--db', o.dbName, '--archive', '--gzip', '--quiet'],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let err = ''
    child.stderr.on('data', (b: Buffer) => (err = (err + b.toString()).slice(-2000)))
    const exited = new Promise<number>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (code) => resolve(code ?? 1))
    })
    const out = createWriteStream(tmpFile, { mode: 0o600 })
    out.write(Buffer.concat([MAGIC, iv]))
    try {
      await pipeline(child.stdout, cipher, out, { end: false })
    } finally {
      await new Promise<void>((r) => out.end(r))
    }
    const code = await exited
    if (code !== 0) {
      rmSync(tmpFile, { force: true })
      throw new Error(`mongodump lỗi (mã ${code}): ${scrub(err).trim().slice(-300)}`)
    }
  })
  writeFileSync(tmpFile, cipher.getAuthTag(), { flag: 'a' })
  renameSync(tmpFile, target)
  const buf = readFileSync(target)
  const result: BackupResult = {
    file: name,
    sizeBytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
    copied: false,
    copyError: null,
    deleted: [],
  }
  // Chép sang ổ ngoài / thư mục đồng bộ (nếu có cấu hình và đang cắm)
  if (o.copyDir) {
    if (existsSync(o.copyDir)) {
      try {
        copyFileSync(target, path.join(o.copyDir, `${name}.tmp`))
        renameSync(path.join(o.copyDir, `${name}.tmp`), path.join(o.copyDir, name))
        result.copied = true
        for (const n of filesToDelete(readdirSync(o.copyDir), at)) unlinkSync(path.join(o.copyDir, n))
      } catch (e) {
        result.copyError = scrub(String(e)).slice(0, 300)
      }
    } else result.copyError = `Không thấy thư mục chép ra ngoài (ổ ngoài chưa cắm?)`
  }
  for (const n of filesToDelete(readdirSync(o.dir), at)) {
    unlinkSync(path.join(o.dir, n))
    result.deleted.push(n)
  }
  return result
}

function readHeaderAndTag(file: string): { iv: Buffer; tag: Buffer; size: number } {
  const size = statSync(file).size
  if (size < MAGIC.length + IV_LEN + TAG_LEN) throw new Error('File sao lưu hỏng (quá ngắn)')
  const fd = openSync(file, 'r')
  try {
    const head = Buffer.alloc(MAGIC.length + IV_LEN)
    readSync(fd, head, 0, head.length, 0)
    if (!head.subarray(0, MAGIC.length).equals(MAGIC))
      throw new Error('Không phải file sao lưu RSMart (.rsmb)')
    const tag = Buffer.alloc(TAG_LEN)
    readSync(fd, tag, 0, TAG_LEN, size - TAG_LEN)
    return { iv: head.subarray(MAGIC.length), tag, size }
  } finally {
    closeSync(fd)
  }
}

/** Giải mã sang `sink` (luồng ghi); sai khóa / file bị sửa → lỗi ở cuối (thẻ GCM). */
export async function decryptBackup(file: string, key: Buffer, sink: NodeJS.WritableStream): Promise<void> {
  const { iv, tag, size } = readHeaderAndTag(file)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const body = createReadStream(file, { start: MAGIC.length + IV_LEN, end: size - TAG_LEN - 1 })
  try {
    await pipeline(body, decipher, sink)
  } catch (e) {
    throw new Error(
      String(e).includes('authenticate') ? 'Sai khóa sao lưu hoặc file đã bị sửa / hỏng' : scrub(String(e)),
    )
  }
}

/** Kiểm file giải mã được trọn vẹn với khóa (không khôi phục). */
export async function verifyBackup(file: string, key: Buffer): Promise<number> {
  let n = 0
  await decryptBackup(
    file,
    key,
    new Writable({
      write(chunk: Buffer, _e, cb) {
        n += chunk.length
        cb()
      },
    }),
  )
  return n
}

/** Khôi phục vào DB `toDb` (mặc định DB MỚI, không đụng DB đang chạy); `drop` = xóa collection đích trước. */
export async function restoreBackup(o: {
  file: string
  key: Buffer
  mongoUri: string
  fromDb: string
  toDb: string
  drop?: boolean
  mongorestore?: string
}): Promise<void> {
  await verifyBackup(o.file, o.key) // kiểm trọn vẹn TRƯỚC khi ghi bất cứ gì
  await withUriConfig(o.mongoUri, async (cfgFile) => {
    const args = [
      '--config',
      cfgFile,
      '--archive',
      '--gzip',
      // Không --quiet: --quiet nuốt cả dòng "Failed: …" (diễn tập 18/11/2026 chỉ thấy "mã 1" không lý do)
      `--nsFrom=${o.fromDb}.*`,
      `--nsTo=${o.toDb}.*`,
    ]
    if (o.drop) args.push('--drop')
    const child = spawn(o.mongorestore ?? 'mongorestore', args, { stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    const failed: string[] = []
    child.stderr.on('data', (b: Buffer) => {
      err = (err + b.toString()).slice(-2000)
      for (const l of b.toString().split('\n'))
        if (/\bFailed:|\berror\b/i.test(l) && !/0 document\(s\) failed/.test(l)) failed.push(l.trim())
    })
    const exited = new Promise<number>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (code) => resolve(code ?? 1))
    })
    // mongorestore dừng giữa chừng → ghi vào ống báo EPIPE; lý do thật nằm ở mã thoát + dòng lỗi của mongorestore
    const ghi = await decryptBackup(o.file, o.key, child.stdin).then(
      () => null,
      (e: unknown) => e,
    )
    const code = await exited
    if (code !== 0) {
      const why = failed.length ? failed.slice(-3).join(' | ') : err.trim().slice(-300)
      throw new Error(`mongorestore lỗi (mã ${code}): ${scrub(why)}`)
    }
    if (ghi) throw ghi
  })
}

export function listBackups(dir: string, copyDir?: string | null) {
  if (!existsSync(dir)) return []
  const copied = copyDir && existsSync(copyDir) ? new Set(readdirSync(copyDir)) : new Set<string>()
  return readdirSync(dir)
    .filter((n) => FILE_RE.test(n))
    .sort()
    .reverse()
    .map((n) => {
      const st: Stats = statSync(path.join(dir, n))
      const truocThaoTac = (FILE_RE.exec(n) as RegExpExecArray)[3] ?? null
      const taoLuc = new Date(fileTime(n)).toISOString()
      return { file: n, taoLuc, kichThuoc: st.size, daChepRaNgoai: copied.has(n), truocThaoTac }
    })
}

/** Chạy bù khi khởi động: chưa có bản nào, hoặc bản mới nhất cũ hơn CATCH_UP_HOURS (chủ dự án chốt 18/11/2026). */
export const CATCH_UP_HOURS = 24
export function canSaoLuuBu(dir: string, now: Date): boolean {
  const last = listBackups(dir)[0]?.taoLuc
  return !last || now.getTime() - Date.parse(last) > CATCH_UP_HOURS * 3_600_000
}

/** Dịch vụ sao lưu cho backend: hẹn giờ + "Sao lưu ngay" + trạng thái (ghi backup_status.json trong thư mục sao lưu). */
export function createBackupService(
  o: BackupOptions & { schedule: string | null; log?: (m: string) => void; every?: DailyJobOptions['every'] },
): BackupService & {
  stop(): void
  runNow(by: string): Promise<void>
  readFile(file: string): Promise<Uint8Array | null>
} {
  const now = o.now ?? (() => new Date())
  const statusFile = path.join(o.dir, 'backup_status.json')
  let running = false
  let job: DailyJob | null = null
  const readStatus = (): SaoLuuTrangThai['lanCuoi'] => {
    try {
      return JSON.parse(readFileSync(statusFile, 'utf8')) as SaoLuuTrangThai['lanCuoi']
    } catch {
      return null
    }
  }

  async function run(by: string) {
    running = true
    const startedAt = now().toISOString()
    let lanCuoi: NonNullable<SaoLuuTrangThai['lanCuoi']>
    try {
      const r = await createBackup(o)
      lanCuoi = {
        luc: startedAt,
        thanhCong: true,
        file: r.file,
        thongBao: r.copyError
          ? `Đã sao lưu ${r.file}; CHƯA chép ra ngoài: ${r.copyError}`
          : `Đã sao lưu ${r.file}${o.copyDir ? ' và chép ra ngoài' : ''}`,
        chepRaNgoai: r.copied,
        nguoiChay: by,
      }
    } catch (e) {
      lanCuoi = {
        luc: startedAt,
        thanhCong: false,
        file: null,
        thongBao: scrub(String(e)).slice(0, 500),
        chepRaNgoai: false,
        nguoiChay: by,
      }
    } finally {
      running = false
    }
    mkdirSync(o.dir, { recursive: true })
    writeFileSync(statusFile, JSON.stringify(lanCuoi, null, 2))
    chmodSync(statusFile, 0o600)
    o.log?.(`[Sao lưu] ${lanCuoi.thanhCong ? 'xong' : 'lỗi'}`)
  }

  // Giờ thực + chạy bù (chủ dự án chốt 18/11/2026): bản mới nhất cũ hơn 24 giờ (máy tắt / ngủ lúc 01:30) → sao lưu ngay
  if (o.schedule) {
    job = startDailyJob({
      schedule: o.schedule,
      now,
      every: o.every,
      canChayBu: () => canSaoLuuBu(o.dir, now()),
      run: (lyDo) => {
        if (running) return
        o.log?.(`[Sao lưu] ${lyDo === 'CHAY_BU' ? 'chạy bù (bản mới nhất cũ hơn 24 giờ)' : 'chạy theo lịch'}`)
        void run('HE_THONG')
      },
      log: o.log,
    })
  }

  return {
    async status() {
      const lanCuoi = readStatus()
      const list = listBackups(o.dir, o.copyDir)
      const lastOk = list[0]?.taoLuc ?? null
      return {
        batTuDong: Boolean(o.schedule),
        lich: o.schedule,
        lanTiepTheo: job ? job.nextAt() : null,
        dangChay: running,
        lanCuoi,
        banMoiNhatLuc: lastOk,
        quaHan: !lastOk || now().getTime() - new Date(lastOk).getTime() > STALE_HOURS * 3_600_000,
        thuMuc: o.dir,
        thuMucNgoai: o.copyDir ?? null,
        thuMucNgoaiSanSang: Boolean(o.copyDir && existsSync(o.copyDir)),
        maKhoa: keyId(o.key),
        giu: { ngay: KEEP_DAILY, chuNhat: KEEP_WEEKLY },
        danhSach: list,
      }
    },
    start(by: string) {
      if (running) return { batDau: false, lyDo: 'Đang sao lưu — đợi lượt này xong' }
      void run(by)
      return { batDau: true }
    },
    async readFile(file: string) {
      // Chỉ tên đúng mẫu bản sao lưu (không có "/" hay "..") trong thư mục sao lưu
      if (!FILE_RE.test(file)) return null
      const p = path.join(o.dir, file)
      return existsSync(p) ? readFileSync(p) : null
    },
    runNow: (by: string) => run(by),
    stop() {
      job?.stop()
    },
  }
}
