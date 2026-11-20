/**
 * Băm mật khẩu cho tầng nghiệp vụ dùng chung. Backend đăng ký argon2id (backend/src/auth/password.ts) lúc khởi động;
 * bản demo/Vitest dùng SHA-256 + salt (chỉ để giao diện chạy được — dữ liệu demo nằm trong trình duyệt).
 * Không bao giờ lưu, log hay trả về mật khẩu thô.
 */
export interface PasswordHasher {
  hash(matKhau: string): Promise<string>
  verify(hash: string, matKhau: string): Promise<boolean>
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

async function sha256(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}

const DEMO_PREFIX = 'demo-sha256'

export const demoHasher: PasswordHasher = {
  async hash(matKhau) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
    return [DEMO_PREFIX, salt, await sha256(`${salt}:${matKhau}`)].join(':')
  },
  async verify(hash, matKhau) {
    const [kind, salt, digest] = hash.split(':')
    return kind === DEMO_PREFIX && digest === (await sha256(`${salt}:${matKhau}`))
  },
}

let hasher: PasswordHasher = demoHasher

export function setPasswordHasher(h: PasswordHasher): void {
  hasher = h
}

export const passwordHasher = (): PasswordHasher => hasher
