/**
 * Lớp AI chạy trên máy tại cửa hàng (Mac) cho máy chủ Render + MongoDB Atlas (DMC-31, chủ dự án yêu cầu 11/12/2026).
 *
 *   npm run ai-atlas:khoa                 # một lần: dán 2 chuỗi kết nối Atlas (nhập ẩn) → backend/.env.local (quyền 600)
 *   npm run ai-atlas                      # chạy ngay (demo): AI đọc Atlas → ai/outputs-atlas → đẩy lên Atlas
 *   npm run ai-atlas -- chay --huan-luyen # như trên + huấn luyện lại khi đủ 90 ngày hóa đơn (thứ Hai tự làm)
 *   npm run ai-atlas -- lich bat | tat | trang-thai   # hẹn 02:00 hằng ngày bằng launchd (vn.rsmart.ai-atlas)
 *
 * Phân quyền (CLAUDE.md INV-01 / INV-02 / INV-14):
 * - Lớp AI (Python) đọc Atlas bằng tài khoản CHỈ ĐỌC (rsmart_ai) — tự từ chối chạy nếu tài khoản có quyền ghi.
 * - Python chỉ ghi file envelope; script này (công cụ backend) dùng tài khoản ghi (rsmart_app) đẩy nguyên văn file lên
 *   collection AI_ket_qua. Không in chuỗi kết nối.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { MongoClient } from 'mongodb'
import { damBaoCollection, taiLenKetQua } from '../src/aiKetQua.ts'
import { isVnMonday, scrub } from '../src/aiRunner.ts'
import { ROOT_DIR, readEnvFile } from '../src/config.ts'
import { ghiBienMoiTruong, nhapAn } from '../src/envFile.ts'
import { LABEL_AI_ATLAS, aiAtlasPlist, defaultPaths, plistPath } from '../src/tuKhoiDong.ts'

const ENV_FILE = path.join(ROOT_DIR, 'backend', '.env.local')
const BIEN_DOC = 'RSMART_ATLAS_AI_URI'
const BIEN_GHI = 'RSMART_ATLAS_GHI_URI'
const OUT_DIR = path.join(ROOT_DIR, 'ai', 'outputs-atlas')
const PYTHON = process.env.RSMART_AI_PYTHON ?? path.join(ROOT_DIR, 'ai', '.venv', 'bin', 'python')
const DB_NAME = 'rsmart'
/** Kho chứng chỉ gốc của macOS (Python từ Homebrew / python.org không tự dùng Keychain). */
const CA_MAC = '/etc/ssl/cert.pem'

const [cmd = 'chay', ...args] = process.argv.slice(2)
const say = (m: string) =>
  console.log(`[${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}] ${m}`)
const die = (m: string): never => {
  console.error(`✗ ${scrub(m)}`)
  process.exit(1)
}
const URI_RE = /^mongodb(\+srv)?:\/\/[^@\s]+@\S+$/

async function khoa() {
  console.log(
    'Hai chuỗi kết nối Atlas (Connect › Drivers), thay <db_password> bằng mật khẩu thật. Ký tự không hiện ra.',
  )
  const doc = (await nhapAn('1) Tài khoản CHỈ ĐỌC rsmart_ai (Only read any database): ')).trim()
  if (!URI_RE.test(doc)) die('Chuỗi 1 không đúng dạng mongodb+srv://tài-khoản:mật-khẩu@…')
  const ghi = (await nhapAn('2) Tài khoản GHI rsmart_app (cùng chuỗi đã dán vào Render): ')).trim()
  if (!URI_RE.test(ghi)) die('Chuỗi 2 không đúng dạng mongodb+srv://tài-khoản:mật-khẩu@…')
  ghiBienMoiTruong(
    ENV_FILE,
    { [BIEN_DOC]: doc, [BIEN_GHI]: ghi },
    'Atlas cho lớp AI chạy trên máy cửa hàng (npm run ai-atlas) — KHÔNG commit',
  )
  say(`Đã lưu vào backend/.env.local. Kiểm tra: npm run ai-atlas`)
}

function docKhoa(): { doc: string; ghi: string } {
  const env = { ...readEnvFile(ENV_FILE), ...process.env }
  const doc = env[BIEN_DOC]
  const ghi = env[BIEN_GHI]
  if (!doc || !ghi) die('Chưa có chuỗi kết nối Atlas — chạy trước: npm run ai-atlas:khoa')
  return { doc: doc as string, ghi: ghi as string }
}

function python(script: string, extra: string[], aiUri: string): number {
  const r = spawnSync(PYTHON, [path.join('ai', 'src', script), ...extra], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: {
      ...process.env,
      RSMART_AI_MONGODB_URI: aiUri,
      RSMART_DB_NAME: DB_NAME,
      RETAILSMART_AI_OUTPUT_DIR: OUT_DIR,
      // launchd không đọc ~/.zshrc → Python (OpenSSL) không thấy kho chứng chỉ → Atlas báo CERTIFICATE_VERIFY_FAILED
      ...(!process.env.SSL_CERT_FILE && existsSync(CA_MAC) ? { SSL_CERT_FILE: CA_MAC } : {}),
    },
    maxBuffer: 64 * 1024 * 1024,
  })
  const tail = scrub(`${r.stdout ?? ''}\n${r.stderr ?? ''}`)
    .trim()
    .split('\n')
    .slice(-8)
    .join('\n')
  if (tail) console.log(tail)
  if (r.error) die(`Không chạy được Python (${PYTHON}): ${r.error.message}`)
  return r.status ?? 1
}

async function chay() {
  const { doc, ghi } = docKhoa()
  if (!existsSync(PYTHON))
    die(
      `Chưa có môi trường AI: python3.13 -m venv ai/.venv && ai/.venv/bin/pip install -r ai/requirements.txt`,
    )
  mkdirSync(OUT_DIR, { recursive: true })

  say('Lớp AI đọc Atlas (chỉ đọc) và tính đề xuất...')
  let loi = python('export_ai_outputs.py', ['--source', 'mongo'], doc) !== 0
  if (args.includes('--huan-luyen') || isVnMonday(new Date())) {
    say('Huấn luyện lại (chỉ khi đủ 90 ngày hóa đơn thật)...')
    if (python('retrain_real.py', ['--if-due', '--source', 'mongo'], doc) !== 0) loi = true
  }

  say('Đẩy kết quả lên Atlas (collection AI_ket_qua)...')
  const client = new MongoClient(ghi, { serverSelectionTimeoutMS: 20_000 })
  try {
    await client.connect()
    const db = client.db(DB_NAME)
    await damBaoCollection(db, path.join(ROOT_DIR, 'database', 'schema'))
    const kq = await taiLenKetQua(db, OUT_DIR)
    for (const k of kq) {
      const kb = k.kichThuoc ? ` (${Math.round(k.kichThuoc / 1024)} KB)` : ''
      const nhan = { MOI: 'đã cập nhật', KHONG_DOI: 'không đổi', KHONG_CO_FILE: 'chưa có file' }[k.trangThai]
      console.log(`    ${k.tenFile}: ${nhan}${kb}`)
    }
  } catch (e) {
    die(`Không đẩy được lên Atlas: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    await client.close()
  }
  if (loi) die('Lớp AI báo lỗi (xem dòng trên) — đã đẩy trạng thái lên để màn Vận hành AI trên web báo lỗi.')
  say('XONG — màn AI trên web hiện kết quả mới trong vòng 30 giây.')
}

const launchctl = (...a: string[]) => spawnSync('/bin/launchctl', a, { encoding: 'utf8' })
const domain = () => `gui/${process.getuid?.() ?? die('Chỉ chạy được trên macOS.')}`

function lich(sub: string) {
  const p = {
    ...defaultPaths(ROOT_DIR),
    node: spawnSync('/usr/bin/which', ['node'], { encoding: 'utf8' }).stdout.trim() || process.execPath,
  }
  const file = plistPath(p, LABEL_AI_ATLAS)
  const nap = launchctl('print', `${domain()}/${LABEL_AI_ATLAS}`).status === 0
  if (sub === 'bat') {
    docKhoa()
    mkdirSync(p.logDir, { recursive: true })
    mkdirSync(p.launchAgentsDir, { recursive: true })
    if (nap) launchctl('bootout', `${domain()}/${LABEL_AI_ATLAS}`)
    writeFileSync(file, aiAtlasPlist(p), { mode: 0o644 })
    const r = launchctl('bootstrap', domain(), file)
    if (r.status !== 0) die(`Không bật được lịch: ${(r.stderr || r.stdout).trim()}`)
    say(`Đã hẹn lớp AI chạy 02:00 hằng ngày. Nhật ký: ${path.join(p.logDir, 'ai-atlas.out.log')}`)
    say(
      'Mac phải bật (ngủ thì chạy khi thức lại). Tự đánh thức Mac lúc 01:58: sudo pmset repeat wakeorpoweron MTWRFSU 01:58:00',
    )
  } else if (sub === 'tat') {
    if (nap) launchctl('bootout', `${domain()}/${LABEL_AI_ATLAS}`)
    rmSync(file, { force: true })
    say('Đã gỡ lịch chạy AI 02:00.')
  } else {
    const r = launchctl('print', `${domain()}/${LABEL_AI_ATLAS}`)
    if (r.status !== 0) return say('Lịch chạy AI 02:00: CHƯA BẬT (npm run ai-atlas -- lich bat)')
    const ma = /last exit code = (\d+)/.exec(r.stdout)?.[1]
    const exit =
      ma === undefined ? 'chưa chạy lần nào' : ma === '0' ? '0 (thành công)' : `${ma} (lỗi — xem nhật ký)`
    say(
      `Lịch chạy AI 02:00: ĐANG BẬT · lần thoát cuối: ${exit} · nhật ký ${path.join(p.logDir, 'ai-atlas.out.log')}`,
    )
  }
}

if (cmd === 'khoa') await khoa()
else if (cmd === 'chay') await chay()
else if (cmd === 'lich') lich(args[0] ?? 'trang-thai')
else
  die('Dùng: npm run ai-atlas [-- chay [--huan-luyen] | lich bat|tat|trang-thai]  ·  npm run ai-atlas:khoa')
