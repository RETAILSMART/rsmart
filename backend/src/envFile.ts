/**
 * Ghi / xóa biến bí mật trong file môi trường của máy chủ (backend/.env.local hoặc deploy/.env), quyền 600 — giữ nguyên
 * các dòng khác. Không in giá trị ra màn hình hay log (CLAUDE.md INV-14). Dùng cho khóa Claude (C3) và khóa SePay.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

/**
 * `bien`: tên → giá trị (null = xóa). `chuThich`: dòng chú thích đứng trước nhóm biến (cũng được thay khi ghi lại).
 * Biến không có trong `bien` giữ nguyên.
 */
export function ghiBienMoiTruong(file: string, bien: Record<string, string | null>, chuThich: string): void {
  const ten = Object.keys(bien)
  const cu = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : []
  const giu = cu.filter((d) => !ten.some((t) => d.trim().startsWith(`${t}=`)) && d.trim() !== `# ${chuThich}`)
  while (giu.length && giu.at(-1)?.trim() === '') giu.pop()
  const moi = Object.entries(bien).filter((e): e is [string, string] => e[1] !== null)
  if (moi.length) giu.push(`# ${chuThich}`, ...moi.map(([k, v]) => `${k}=${v}`))
  writeFileSync(file, giu.length ? `${giu.join('\n')}\n` : '')
  chmodSync(file, 0o600)
}

/** Nhập một dòng từ bàn phím, KHÔNG hiện ký tự (dán khóa bí mật). */
export function nhapAn(question: string): Promise<string> {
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
