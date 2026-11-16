/**
 * Phiên đăng nhập: cookie HttpOnly mang token có chữ ký HMAC-SHA256 (không lưu phiên trong DB → không đổi schema).
 * Token = base64url(payload) + "." + base64url(hmac). payload = { u: maNguoiDung, exp, pv } với pv = dấu vân tay của
 * matKhauHash hiện tại → đổi mật khẩu / đặt mật khẩu tạm làm mọi phiên cũ mất hiệu lực. Tài khoản bị khóa bị từ chối ở
 * mỗi request (authorize đọc lại Nguoi_dung).
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'rsmart_phien'

export interface SessionPayload {
  u: string
  exp: number
  pv: string
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')

export const passwordVersion = (matKhauHash: string | null): string =>
  createHash('sha256')
    .update(matKhauHash ?? '')
    .digest('base64url')
    .slice(0, 16)

export function signSession(secret: string, payload: SessionPayload): string {
  const body = b64(JSON.stringify(payload))
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`
}

export function verifySession(
  secret: string,
  token: string,
  nowMs: number = Date.now(),
): SessionPayload | null {
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = createHmac('sha256', secret).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SessionPayload>
    if (typeof p.u !== 'string' || typeof p.exp !== 'number' || typeof p.pv !== 'string') return null
    if (p.exp * 1000 <= nowMs) return null
    return p as SessionPayload
  } catch {
    return null
  }
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return null
}

export function sessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export const clearSessionCookie = (secure: boolean) => sessionCookie('', 0, secure)
