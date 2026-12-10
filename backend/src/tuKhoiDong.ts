/**
 * Tự khởi động trên macOS (chủ dự án chốt 18/11/2026): MongoDB RSMart + máy chủ chạy KHI ĐĂNG NHẬP Mac (LaunchAgent của
 * người dùng — không cần quyền quản trị, không chạy bằng root), tự chạy lại khi bị tắt ngang (thoát lỗi); tắt êm (thoát 0)
 * thì để yên. Máy chủ giữ Mac không ngủ khi đang cắm sạc (caffeinate -s) để POS 24/7 luôn vào được và sao lưu / AI đúng giờ.
 *
 * Không đụng tới LaunchAgent của hệ thống cũ (com.retailsmart.*, sh.brew.mongodb-community — cổng 27017).
 */
import os from 'node:os'
import path from 'node:path'

export const LABEL_MONGO = 'vn.rsmart.mongodb'
export const LABEL_MAY_CHU = 'vn.rsmart.may-chu'
export const LABELS = [LABEL_MONGO, LABEL_MAY_CHU] as const

export interface TuKhoiDongPaths {
  /** Thư mục gốc repo. */
  root: string
  node: string
  mongod: string
  /** RSMART_MONGO_HOME (mặc định ~/.rsmart/mongodb — giống rsmart-mongo.sh). */
  mongoHome: string
  logDir: string
  launchAgentsDir: string
}

export function defaultPaths(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
): Omit<TuKhoiDongPaths, 'mongod'> {
  const home = env.HOME ?? os.homedir()
  return {
    root,
    node: process.execPath,
    mongoHome: env.RSMART_MONGO_HOME ?? path.join(home, '.rsmart', 'mongodb'),
    logDir: path.join(home, 'Library', 'Logs', 'RSMart'),
    launchAgentsDir: path.join(home, 'Library', 'LaunchAgents'),
  }
}

/** PATH cho tiến trình do launchd chạy (launchd không đọc ~/.zshrc): mongodump / mongorestore (Homebrew), python. */
export const LAUNCHD_PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

type PlistValue = string | number | boolean | PlistValue[] | { [k: string]: PlistValue }

function value(v: PlistValue, indent: string): string {
  if (typeof v === 'string') return `${indent}<string>${esc(v)}</string>`
  if (typeof v === 'number') return `${indent}<integer>${v}</integer>`
  if (typeof v === 'boolean') return `${indent}<${v}/>`
  if (Array.isArray(v))
    return `${indent}<array>\n${v.map((x) => value(x, indent + '  ')).join('\n')}\n${indent}</array>`
  const body = Object.entries(v)
    .map(([k, x]) => `${indent}  <key>${esc(k)}</key>\n${value(x, indent + '  ')}`)
    .join('\n')
  return `${indent}<dict>\n${body}\n${indent}</dict>`
}

export function toPlist(dict: { [k: string]: PlistValue }): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    `<plist version="1.0">\n${value(dict, '')}\n</plist>\n`
  )
}

/** Tiến trình thoát lỗi → launchd chạy lại (sau ThrottleInterval giây); tắt êm (thoát 0) → để yên tới lần đăng nhập sau. */
const KEEP_ALIVE_ON_FAILURE = { SuccessfulExit: false }

export const MONGO_MAX_FILES = 10240

export function mongoPlist(p: TuKhoiDongPaths): string {
  const conf = path.join(p.mongoHome, 'mongod.conf')
  const pidFile = path.join(p.mongoHome, 'mongod.pid')
  return toPlist({
    Label: LABEL_MONGO,
    // Ghi PID như rsmart-mongo.sh (để `status` / `stop` của script vẫn đúng) rồi thay tiến trình bằng mongod
    ProgramArguments: ['/bin/sh', '-c', 'echo $$ > "$0"; exec "$1" --config "$2"', pidFile, p.mongod, conf],
    RunAtLoad: true,
    KeepAlive: KEEP_ALIVE_ON_FAILURE,
    ThrottleInterval: 10,
    // launchd mặc định chỉ cho mở 256 file; MongoDB cần một file mỗi collection + mỗi index (rsmart ≈ 110) cộng kết nối,
    // sao lưu / khôi phục → chạm trần "Too many open files" (phát hiện khi diễn tập khôi phục 18/11/2026). MongoDB khuyên
    // 64.000 nhưng macOS giới hạn mỗi tiến trình ở kern.maxfilesperproc (mặc định 10.240).
    SoftResourceLimits: { NumberOfFiles: MONGO_MAX_FILES },
    HardResourceLimits: { NumberOfFiles: MONGO_MAX_FILES },
    ProcessType: 'Background',
    StandardOutPath: path.join(p.logDir, 'mongodb.out.log'),
    StandardErrorPath: path.join(p.logDir, 'mongodb.err.log'),
  })
}

export function mayChuPlist(p: TuKhoiDongPaths): string {
  return toPlist({
    Label: LABEL_MAY_CHU,
    ProgramArguments: [p.node, path.join('src', 'server.ts')],
    WorkingDirectory: path.join(p.root, 'backend'),
    EnvironmentVariables: {
      PATH: LAUNCHD_PATH,
      RSMART_GIU_THUC: 'true', // caffeinate -s khi đang cắm sạc
      RSMART_LOG_LEVEL: 'warn', // không ghi từng request vào nhật ký (POS 24/7)
      RSMART_TU_KHOI_DONG: 'launchd',
    },
    RunAtLoad: true,
    KeepAlive: KEEP_ALIVE_ON_FAILURE,
    // MongoDB chưa sẵn sàng lúc đăng nhập → máy chủ thoát lỗi → thử lại sau 15 giây
    ThrottleInterval: 15,
    ProcessType: 'Interactive',
    StandardOutPath: path.join(p.logDir, 'may-chu.out.log'),
    StandardErrorPath: path.join(p.logDir, 'may-chu.err.log'),
  })
}

export const plistPath = (p: Pick<TuKhoiDongPaths, 'launchAgentsDir'>, label: string) =>
  path.join(p.launchAgentsDir, `${label}.plist`)

/**
 * Lớp AI trên máy tại cửa hàng cho máy chủ Render (DMC-31): `npm run ai-atlas` lúc 02:00 giờ máy mỗi ngày.
 * Mac đang ngủ lúc 02:00 → launchd chạy khi Mac thức lại; Mac TẮT hẳn thì bỏ lượt đó.
 */
export const LABEL_AI_ATLAS = 'vn.rsmart.ai-atlas'

export function aiAtlasPlist(p: Omit<TuKhoiDongPaths, 'mongod' | 'mongoHome'>, gio = 2, phut = 0): string {
  return toPlist({
    Label: LABEL_AI_ATLAS,
    ProgramArguments: [p.node, path.join('scripts', 'ai-atlas.ts'), 'chay'],
    WorkingDirectory: path.join(p.root, 'backend'),
    EnvironmentVariables: { PATH: LAUNCHD_PATH, TZ: 'Asia/Ho_Chi_Minh' },
    StartCalendarInterval: { Hour: gio, Minute: phut },
    RunAtLoad: false,
    ProcessType: 'Background',
    StandardOutPath: path.join(p.logDir, 'ai-atlas.out.log'),
    StandardErrorPath: path.join(p.logDir, 'ai-atlas.err.log'),
  })
}
