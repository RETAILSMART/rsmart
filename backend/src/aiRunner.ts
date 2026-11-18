/**
 * Bộ chạy lớp AI (Phase 6 · S6) — chủ dự án chốt 18/11/2026: MÁY CHỦ backend gọi Python lúc 02:00 giờ VN mỗi đêm, một
 * lượt một lúc, quản lý có nút "Chạy AI ngay". Thứ Hai: sau lượt hằng ngày chạy thêm huấn luyện lại (Python tự kiểm đủ
 * 90 ngày hóa đơn thật — retrain_real.py --if-due).
 *
 * AI chỉ ĐỌC MongoDB bằng tài khoản rsmart_ai (INV-01) và ghi file vào thư mục đầu ra; backend chỉ đọc file đó (INV-02).
 * Nhật ký giữ phần cuối, xóa mọi chuỗi kết nối trước khi lưu (INV-14).
 */
import { type ChildProcess, spawn } from 'node:child_process'
import path from 'node:path'
import type { AiLuotChay } from '../../web/src/api/types.ts'
import type { AiRunner } from '../../web/src/mocks/extraData.ts'

type Loai = 'HANG_NGAY' | 'HUAN_LUYEN'
export type SpawnFn = (
  cmd: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
) => ChildProcess

export interface AiRunnerOptions {
  rootDir: string
  python: string
  aiOutputDir: string
  /** "HH:mm" giờ VN; null = không hẹn giờ (chỉ chạy tay). */
  schedule: string | null
  spawnFn?: SpawnFn
  now?: () => Date
  log?: (msg: string) => void
}

const VN_OFFSET_MS = 7 * 3_600_000 // Asia/Ho_Chi_Minh không có giờ mùa hè

/** Lần chạy kế tiếp của "HH:mm" giờ VN sau thời điểm `now`. */
export function nextRunAt(schedule: string, now: Date): Date {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule)
  if (!m) throw new Error(`Giờ chạy AI không hợp lệ: ${schedule} (cần HH:mm)`)
  const vn = new Date(now.getTime() + VN_OFFSET_MS)
  const target =
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), Number(m[1]), Number(m[2])) -
    VN_OFFSET_MS
  return new Date(target > now.getTime() ? target : target + 86_400_000)
}

export const isVnMonday = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS).getUTCDay() === 1

/** Xóa chuỗi kết nối / mật khẩu khỏi nhật ký (INV-14). */
export const scrub = (text: string) =>
  text.replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://***').replace(/(password|passwd|pwd)=\S+/gi, '$1=***')

export function createAiRunner(opts: AiRunnerOptions): AiRunner & { stop(): void } {
  const now = opts.now ?? (() => new Date())
  const spawnFn: SpawnFn =
    opts.spawnFn ?? ((cmd, args, o) => spawn(cmd, args, { ...o, stdio: ['ignore', 'pipe', 'pipe'] }))
  const log = opts.log ?? (() => {})
  let state: AiLuotChay = {
    dangChay: false,
    loai: null,
    nguoiChay: null,
    batDauLuc: null,
    ketThucLuc: null,
    thanhCong: null,
    thongBao: null,
    lichHangNgay: opts.schedule,
    lanChayTiepTheo: null,
  }
  let timer: NodeJS.Timeout | null = null

  const commands = (loai: Loai): string[] =>
    loai === 'HANG_NGAY'
      ? [path.join('ai', 'src', 'export_ai_outputs.py'), '--source', 'mongo']
      : [path.join('ai', 'src', 'retrain_real.py'), '--if-due', '--source', 'mongo']

  function start(loai: Loai, nguoiChay: string, after?: () => void): { batDau: boolean; lyDo?: string } {
    if (state.dangChay) return { batDau: false, lyDo: 'Đang có một lượt chạy AI — đợi lượt này xong' }
    state = {
      ...state,
      dangChay: true,
      loai,
      nguoiChay,
      batDauLuc: now().toISOString(),
      ketThucLuc: null,
      thanhCong: null,
      thongBao: null,
    }
    let tail = ''
    let child: ChildProcess
    try {
      child = spawnFn(opts.python, commands(loai), {
        cwd: opts.rootDir,
        env: { ...process.env, RETAILSMART_AI_OUTPUT_DIR: opts.aiOutputDir },
      })
    } catch (e) {
      state = {
        ...state,
        dangChay: false,
        ketThucLuc: now().toISOString(),
        thanhCong: false,
        thongBao: scrub(String(e)),
      }
      return { batDau: true }
    }
    const keep = (b: Buffer | string) => {
      tail = (tail + b.toString()).slice(-4000)
    }
    child.stdout?.on('data', keep)
    child.stderr?.on('data', keep)
    const done = (code: number | null, err?: Error) => {
      if (!state.dangChay) return
      const ok = code === 0 && !err
      const lines = scrub(tail).trim().split('\n').slice(-3).join(' · ')
      state = {
        ...state,
        dangChay: false,
        ketThucLuc: now().toISOString(),
        thanhCong: ok,
        thongBao: ok
          ? `Xong (${loai === 'HANG_NGAY' ? 'xuất đề xuất' : 'huấn luyện lại'})`
          : `Lỗi (mã ${code ?? '—'}): ${err ? scrub(err.message) : lines}`.slice(0, 600),
      }
      log(`[AI] ${loai} ${ok ? 'xong' : 'lỗi'}`)
      after?.()
    }
    child.on('error', (e) => done(null, e))
    child.on('close', (code) => done(code))
    return { batDau: true }
  }

  function schedule() {
    if (!opts.schedule) return
    const at = nextRunAt(opts.schedule, now())
    state = { ...state, lanChayTiepTheo: at.toISOString() }
    timer = setTimeout(
      () => {
        const monday = isVnMonday(now())
        start('HANG_NGAY', 'HE_THONG', () => {
          if (monday) start('HUAN_LUYEN', 'HE_THONG')
        })
        schedule()
      },
      Math.max(1000, at.getTime() - now().getTime()),
    )
    timer.unref?.()
  }
  schedule()

  return {
    start: (loai, nguoiChay) => start(loai, nguoiChay),
    status: () => ({ ...state }),
    stop: () => {
      if (timer) clearTimeout(timer)
    },
  }
}
