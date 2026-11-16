/**
 * Đặt mật khẩu cho một tài khoản từ máy chủ — dùng một lần để chủ cửa hàng có mật khẩu ban đầu, hoặc khi quên mật khẩu.
 *
 *   npm run tai-khoan:dat-mat-khau                       # tài khoản chu_cua_hang, nhập mật khẩu 2 lần (ẩn ký tự)
 *   npm run tai-khoan:dat-mat-khau -- quan_ly --bat-buoc-doi
 *   printf '%s\n' "$MAT_KHAU" | npm run tai-khoan:dat-mat-khau -- chu_cua_hang --stdin   # cho kịch bản tự động
 *
 * Không in mật khẩu, hash hay chuỗi kết nối (CLAUDE.md INV-14).
 */
import { loadMongoConfig } from '../src/config.ts'
import { connectMongo } from '../src/install.ts'
import { ServerPasswordError, setPasswordOnServer } from '../src/auth/serverPassword.ts'

const HELP = `Cách dùng: npm run tai-khoan:dat-mat-khau -- [tenDangNhap] [--bat-buoc-doi] [--mo-khoa] [--stdin]
  tenDangNhap     mặc định chu_cua_hang
  --bat-buoc-doi  người dùng phải đổi mật khẩu ở lần đăng nhập tới
  --mo-khoa       cho phép đặt lại cho tài khoản đang bị khóa (và mở khóa)
  --stdin         đọc mật khẩu từ dòng đầu của stdin thay vì hỏi`

function promptHidden(question: string): Promise<string> {
  const { stdin, stdout } = process
  stdout.write(question)
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve, reject) => {
    let buf = ''
    const done = (fn: () => void) => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.off('data', onData)
      stdout.write('\n')
      fn()
    }
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') return done(() => resolve(buf))
        if (c === '\u0003' || c === '\u0004') return done(() => reject(new ServerPasswordError('Đã hủy.')))
        if (c === '\u007f' || c === '\b') buf = buf.slice(0, -1)
        else if (c >= ' ') buf += c
      }
    }
    stdin.on('data', onData)
  })
}

async function readStdinLine(): Promise<string> {
  let data = ''
  for await (const chunk of process.stdin) data += String(chunk)
  return data.split(/\r?\n/)[0] ?? ''
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('-h') || args.includes('--help')) {
    console.log(HELP)
    return
  }
  const unknown = args.filter(
    (a) => a.startsWith('-') && !['--bat-buoc-doi', '--mo-khoa', '--stdin'].includes(a),
  )
  if (unknown.length) throw new ServerPasswordError(`Tùy chọn không hợp lệ: ${unknown.join(' ')}\n${HELP}`)
  const tenDangNhap = args.find((a) => !a.startsWith('-')) ?? 'chu_cua_hang'

  let matKhau: string
  if (args.includes('--stdin')) matKhau = await readStdinLine()
  else {
    if (!process.stdin.isTTY) throw new ServerPasswordError('Không có bàn phím để nhập — dùng --stdin.')
    console.log(`Đặt mật khẩu cho tài khoản "${tenDangNhap}" (ít nhất 8 ký tự, không trùng tên đăng nhập).`)
    matKhau = await promptHidden('Mật khẩu mới: ')
    const again = await promptHidden('Nhập lại:     ')
    if (again !== matKhau) throw new ServerPasswordError('Hai lần nhập không khớp — chưa đổi gì.')
  }

  const { client, db } = await connectMongo(loadMongoConfig())
  try {
    const r = await setPasswordOnServer(client, db, tenDangNhap, matKhau, {
      batBuocDoiMatKhau: args.includes('--bat-buoc-doi'),
      moKhoa: args.includes('--mo-khoa'),
    })
    console.log(
      `Đã đặt mật khẩu cho ${r.hoTen} (${r.maNguoiDung}, ${r.maVaiTro}). Trạng thái: ${r.trangThaiTruoc} → HOAT_DONG.` +
        (args.includes('--bat-buoc-doi') ? ' Người dùng phải đổi mật khẩu ở lần đăng nhập tới.' : ''),
    )
  } finally {
    await client.close()
  }
}

/** Thông báo do chính RSMart viết (không chứa bí mật) thì in nguyên văn; lỗi khác chỉ in tên loại lỗi. */
const SAFE_PREFIXES = ['Không kết nối được MongoDB', 'Chưa cấu hình MongoDB']

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : ''
  const safe = e instanceof ServerPasswordError || SAFE_PREFIXES.some((p) => msg.startsWith(p))
  console.error(safe ? msg : `Lỗi: ${e instanceof Error ? e.name : 'không xác định'}`)
  process.exitCode = 1
})
