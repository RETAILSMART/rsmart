/**
 * Bộ chạy lớp AI (Phase 6 · S6) — chủ dự án chốt 18/11/2026: MÁY CHỦ backend gọi Python lúc 02:00 giờ VN mỗi đêm, một
 * lượt một lúc, quản lý có nút "Chạy AI ngay". Thứ Hai: sau lượt hằng ngày chạy thêm huấn luyện lại (Python tự kiểm đủ
 * 90 ngày hóa đơn thật — retrain_real.py --if-due).
 *
 * AI chỉ ĐỌC MongoDB bằng tài khoản rsmart_ai (INV-01) và ghi file vào thư mục đầu ra; backend chỉ đọc file đó (INV-02).
 * Nhật ký giữ phần cuối, xóa mọi chuỗi kết nối trước khi lưu (INV-14).
 */
import { type ChildProcess, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { AiLuotChay } from '../../frontend/src/api/types.ts'
import type { AiRunner } from '../../frontend/src/nghiep-vu/extraData.ts'
import {
  type DailyJob,
  type DailyJobOptions,
  nextRunAt,
  previousRunAt,
  startDailyJob,
} from './lichHangNgay.ts'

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
  /** Lớp AI tắt trên máy chủ này (RSMART_AI=off — máy chủ ít RAM, ví dụ Render miễn phí): lý do hiện khi bấm "Chạy AI ngay". */
  tat?: string
  /** Kèm `tat`: AI chạy trên máy tính tại cửa hàng theo lịch này ("HH:mm" giờ VN) — chỉ để hiển thị, máy chủ không chạy. */
  lichMayCuaHang?: string
  spawnFn?: SpawnFn
  now?: () => Date
  log?: (msg: string) => void
  /** Test: thay setInterval của bộ hẹn giờ. */
  every?: DailyJobOptions['every']
}

const VN_OFFSET_MS = 7 * 3_600_000 // Asia/Ho_Chi_Minh không có giờ mùa hè

export { nextRunAt }

/**
 * Đã chạy AI kể từ giờ chạy gần nhất chưa — theo `export_status.json` (lớp AI ghi mỗi lượt, kể cả "Chạy AI ngay").
 * Chưa có file (mới cài) = chưa chạy.
 */
export function aiDaChayTu(aiOutputDir: string, since: Date): boolean {
  try {
    const s = JSON.parse(readFileSync(path.join(aiOutputDir, 'export_status.json'), 'utf8')) as {
      startedAt?: string
    }
    return Boolean(s.startedAt && Date.parse(s.startedAt) >= since.getTime())
  } catch {
    return false
  }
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
    lichHangNgay: opts.tat ? (opts.lichMayCuaHang ?? null) : opts.schedule,
    ...(opts.tat && opts.lichMayCuaHang ? { noiChay: 'MAY_CUA_HANG' as const } : {}),
    lanChayTiepTheo: null,
  }
  let job: DailyJob | null = null

  const commands = (loai: Loai): string[] =>
    loai === 'HANG_NGAY'
      ? [path.join('ai', 'src', 'export_ai_outputs.py'), '--source', 'mongo']
      : [path.join('ai', 'src', 'retrain_real.py'), '--if-due', '--source', 'mongo']

  function start(loai: Loai, nguoiChay: string, after?: () => void): { batDau: boolean; lyDo?: string } {
    if (opts.tat) return { batDau: false, lyDo: opts.tat }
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

  // Giờ thực + chạy bù (chủ dự án chốt 18/11/2026): máy tắt / ngủ lúc 02:00 → chạy khi máy chủ chạy lại / máy thức
  if (opts.schedule && !opts.tat) {
    const sched = opts.schedule
    job = startDailyJob({
      schedule: sched,
      now,
      every: opts.every,
      canChayBu: () => !aiDaChayTu(opts.aiOutputDir, previousRunAt(sched, now())),
      run: (lyDo) => {
        const monday = isVnMonday(now())
        log(`[AI] ${lyDo === 'CHAY_BU' ? 'chạy bù (lỡ giờ chạy)' : 'chạy theo lịch'}`)
        start('HANG_NGAY', 'HE_THONG', () => {
          if (monday) start('HUAN_LUYEN', 'HE_THONG')
        })
      },
      log,
    })
  }

  return {
    start: (loai, nguoiChay) => start(loai, nguoiChay),
    status: () => ({
      ...state,
      lanChayTiepTheo: job
        ? job.nextAt()
        : opts.tat && opts.lichMayCuaHang
          ? nextRunAt(opts.lichMayCuaHang, now()).toISOString()
          : null,
    }),
    stop: () => job?.stop(),
  }
}
