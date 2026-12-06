/**
 * Bật / tắt trả lời bằng Claude cho Trợ lý RSMart (C3) trên máy này: lưu khóa Claude API vào backend/.env.local.
 *
 *   npm run tro-ly:claude          # dán khóa (ẩn ký tự) → bật; khởi động lại máy chủ để áp dụng
 *   npm run tro-ly:claude -- --tat # xóa khóa → tắt
 *
 * Máy chủ VPS (Docker): ./deploy/rsmart.sh claude. Không in khóa (CLAUDE.md INV-14).
 */
import path from 'node:path'
import { BACKEND_DIR } from '../src/config.ts'
import { ghiKhoaClaude, khoaHopLe } from '../src/troLy/khoa.ts'

const FILE = path.join(BACKEND_DIR, '.env.local')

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
        if (c === '\u0003' || c === '\u0004') return done(() => reject(new Error('Đã hủy.')))
        if (c === '\u007f' || c === '\b') buf = buf.slice(0, -1)
        else if (c > ' ') buf += c
      }
    }
    stdin.on('data', onData)
  })
}

async function main() {
  if (process.argv.includes('--tat')) {
    ghiKhoaClaude(FILE, null)
    console.log('Đã xóa khóa Claude — Trợ lý chỉ dùng bộ hiểu câu có sẵn. Khởi động lại máy chủ để áp dụng.')
    return
  }
  if (!process.stdin.isTTY) throw new Error('Cần chạy trong cửa sổ dòng lệnh để dán khóa (ẩn ký tự).')
  const khoa = (await promptHidden('Dán khóa Claude API (console.anthropic.com → API Keys): ')).trim()
  if (!khoaHopLe(khoa))
    throw new Error('Khóa không đúng dạng — dán lại nguyên khóa (một dòng, không khoảng trắng).')
  ghiKhoaClaude(FILE, khoa)
  console.log(
    'Đã lưu khóa vào backend/.env.local (quyền 600). Khởi động lại máy chủ để bật — Trợ lý hỏi Claude khi chưa hiểu câu, tối đa 200 câu/ngày.',
  )
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'Lỗi.')
  process.exitCode = 1
})
