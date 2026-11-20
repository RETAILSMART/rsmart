/**
 * Máy chủ RSMart tự chạy khi đăng nhập Mac (chủ dự án chốt 18/11/2026).
 *
 *   npm run tu-khoi-dong -- bat         # dựng giao diện bản build, cài + chạy MongoDB và máy chủ (chạy lại sau mỗi lần cập nhật code)
 *   npm run tu-khoi-dong -- trang-thai  # đang chạy chưa, PID, lần thoát cuối, máy chủ trả lời chưa, nhật ký ở đâu
 *   npm run tu-khoi-dong -- tat         # gỡ tự khởi động (dừng MongoDB + máy chủ; chạy tay lại bằng rsmart-mongo.sh start / npm start)
 *   npm run tu-khoi-dong -- xem         # in hai file cấu hình sẽ cài, không cài gì
 *
 * Chỉ dùng LaunchAgent của người dùng (không sudo). Không đụng LaunchAgent của hệ thống cũ (com.retailsmart.*, 27017).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { ROOT_DIR, loadConfig } from '../src/config.ts'
import {
  LABELS,
  LABEL_MAY_CHU,
  LABEL_MONGO,
  type TuKhoiDongPaths,
  defaultPaths,
  mayChuPlist,
  mongoPlist,
  plistPath,
} from '../src/tuKhoiDong.ts'

const cmd = process.argv[2] ?? 'trang-thai'
const say = (m: string) => console.log(m)
const die = (m: string): never => {
  console.error(`✗ ${m}`)
  process.exit(1)
}

function which(bin: string): string | null {
  try {
    return execFileSync('/usr/bin/which', [bin], { encoding: 'utf8' }).trim() || null
  } catch {
    return null
  }
}

function paths(): TuKhoiDongPaths {
  const mongod =
    which('mongod') ?? (existsSync('/opt/homebrew/bin/mongod') ? '/opt/homebrew/bin/mongod' : null)
  // node theo PATH (/opt/homebrew/bin/node — liên kết ổn định), không dùng process.execPath (thư mục theo phiên bản,
  // hỏng sau "brew upgrade node")
  return {
    ...defaultPaths(ROOT_DIR),
    node: which('node') ?? process.execPath,
    mongod: mongod ?? die('Không tìm thấy mongod — cài MongoDB (brew) trước.'),
  }
}

const uid = () => String(process.getuid?.() ?? die('Chỉ chạy được trên macOS.'))
const domain = () => `gui/${uid()}`
const launchctl = (...args: string[]) => spawnSync('/bin/launchctl', args, { encoding: 'utf8' })
const loaded = (label: string) => launchctl('print', `${domain()}/${label}`).status === 0

function portBusy(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host })
    s.once('connect', () => (s.destroy(), resolve(true)))
    s.once('error', () => resolve(false))
  })
}

async function waitHealthy(url: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return true
    } catch {
      /* chưa lên */
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  return false
}

function info(label: string): string {
  const r = launchctl('print', `${domain()}/${label}`)
  if (r.status !== 0) return 'chưa cài'
  const pick = (re: RegExp) => re.exec(r.stdout)?.[1]
  const state = pick(/\n\s*state = (\S+)/) ?? '?'
  const pid = pick(/\n\s*pid = (\d+)/)
  const exit = pick(/\n\s*last exit code = ([^\n]+)/)
  return `${state === 'running' ? 'đang chạy' : state}${pid ? ` (PID ${pid})` : ''}${exit ? ` · lần thoát cuối: ${exit}` : ''}`
}

async function bat() {
  if (process.platform !== 'darwin') die('Tự khởi động chỉ hỗ trợ macOS.')
  const p = paths()
  const cfg = loadConfig()
  const url = `http://${cfg.host}:${cfg.port}`
  if (!existsSync(path.join(p.mongoHome, 'mongod.conf')))
    die(`Chưa có MongoDB RSMart (${p.mongoHome}) — chạy trước: ./database/local/rsmart-mongo.sh setup`)
  if (!loaded(LABEL_MAY_CHU) && (await portBusy(cfg.port)))
    die(
      `Cổng ${cfg.port} đang có chương trình khác (có thể cửa sổ "npm start" / "npm run dev") — tắt nó rồi chạy lại lệnh này.`,
    )

  say('1/4 Dựng giao diện bản build (frontend/dist-may-chu)…')
  const build = spawnSync('npm', ['run', 'build:may-chu'], {
    cwd: path.join(ROOT_DIR, 'frontend'),
    stdio: 'inherit',
  })
  if (build.status !== 0) die('Dựng giao diện lỗi — xem thông báo ở trên.')

  say('2/4 Dừng MongoDB đang chạy tay (nếu có) để chuyển sang tự khởi động…')
  const pidFile = path.join(p.mongoHome, 'mongod.pid')
  if (!loaded(LABEL_MONGO) && existsSync(pidFile)) {
    const stop = spawnSync(path.join(ROOT_DIR, 'database', 'local', 'rsmart-mongo.sh'), ['stop'], {
      stdio: 'inherit',
    })
    if (stop.status !== 0)
      die('Không dừng được MongoDB đang chạy — chạy: ./database/local/rsmart-mongo.sh stop')
  }

  say('3/4 Cài cấu hình tự khởi động (~/Library/LaunchAgents)…')
  mkdirSync(p.launchAgentsDir, { recursive: true })
  mkdirSync(p.logDir, { recursive: true })
  const files: Array<[string, string]> = [
    [LABEL_MONGO, mongoPlist(p)],
    [LABEL_MAY_CHU, mayChuPlist(p)],
  ]
  for (const [label, xml] of files) {
    if (loaded(label)) launchctl('bootout', `${domain()}/${label}`)
    writeFileSync(plistPath(p, label), xml, { mode: 0o644 })
    const lint = spawnSync('/usr/bin/plutil', ['-lint', plistPath(p, label)], { encoding: 'utf8' })
    if (lint.status !== 0) die(`File cấu hình lỗi: ${lint.stdout || lint.stderr}`)
  }
  for (const [label] of files) {
    // bootout vừa xong có thể còn tiến trình đang tắt → thử lại vài lần
    let r = launchctl('bootstrap', domain(), plistPath(p, label))
    for (let i = 0; r.status !== 0 && i < 5; i++) {
      await new Promise((res) => setTimeout(res, 1000))
      r = launchctl('bootstrap', domain(), plistPath(p, label))
    }
    if (r.status !== 0) die(`Không bật được ${label}: ${(r.stderr || r.stdout).trim()}`)
  }

  say('4/4 Chờ máy chủ trả lời…')
  if (!(await waitHealthy(`${url}/healthz`, 90_000))) {
    say(`✗ Máy chủ chưa trả lời sau 90 giây. Xem nhật ký: ${path.join(p.logDir, 'may-chu.err.log')}`)
    process.exit(1)
  }
  say(`✓ Xong. Mở trình duyệt: ${url}`)
  say('  Từ giờ mỗi lần đăng nhập Mac, MongoDB + máy chủ tự chạy; bị tắt ngang thì tự chạy lại.')
  say('  Mac không ngủ khi đang cắm sạc (màn hình vẫn tắt). Gập nắp MacBook thì máy vẫn ngủ.')
  say('  Sau mỗi lần cập nhật code: chạy lại "npm run tu-khoi-dong -- bat".')
}

function tat() {
  const p = defaultPaths(ROOT_DIR)
  for (const label of [LABEL_MAY_CHU, LABEL_MONGO]) {
    if (loaded(label)) launchctl('bootout', `${domain()}/${label}`)
    rmSync(plistPath(p, label), { force: true })
  }
  say('✓ Đã gỡ tự khởi động (MongoDB + máy chủ đã dừng).')
  say('  Chạy tay: ./database/local/rsmart-mongo.sh start  rồi  cd backend && npm start')
}

async function trangThai() {
  const p = defaultPaths(ROOT_DIR)
  const cfg = loadConfig()
  for (const label of LABELS) say(`${label}: ${info(label)}`)
  const ok = await waitHealthy(`http://${cfg.host}:${cfg.port}/healthz`, 1500)
  say(`Máy chủ http://${cfg.host}:${cfg.port}: ${ok ? 'đang trả lời' : 'KHÔNG trả lời'}`)
  const giuThuc = spawnSync('/usr/bin/pgrep', ['-f', 'caffeinate -s -w'], { encoding: 'utf8' }).status === 0
  say(`Giữ máy thức khi cắm sạc: ${giuThuc ? 'có' : 'không'}`)
  say(`Nhật ký: ${p.logDir}`)
  const err = path.join(p.logDir, 'may-chu.err.log')
  if (existsSync(err)) {
    const tail = readFileSync(err, 'utf8').trim().split('\n').slice(-5).join('\n')
    if (tail) say(`5 dòng lỗi gần nhất của máy chủ:\n${tail}`)
  }
}

function xem() {
  const p = paths()
  say(`# ${plistPath(p, LABEL_MONGO)}\n${mongoPlist(p)}`)
  say(`# ${plistPath(p, LABEL_MAY_CHU)}\n${mayChuPlist(p)}`)
}

if (cmd === 'bat') await bat()
else if (cmd === 'tat') tat()
else if (cmd === 'trang-thai') await trangThai()
else if (cmd === 'xem') xem()
else die(`Lệnh không có: ${cmd}. Dùng: bat | trang-thai | tat | xem`)
