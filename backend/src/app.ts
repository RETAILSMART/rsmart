/**
 * Ứng dụng HTTP (Fastify). Mọi /api/v1/* đi qua CÙNG bộ handler với bản demo (frontend/src/nghiep-vu/handlers) bằng
 * `getResponse` của MSW — một nguồn logic, một hợp đồng API (docs/api-contract.md). Handler đăng nhập (auth/phien.ts)
 * đứng trước. Fastify lo phần vận hành: giới hạn body, log (che cookie), header bảo mật, kiểm nguồn yêu cầu ghi.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { handlers } from '../../frontend/src/nghiep-vu/handlers/index.ts'
import { CLIENT_IP_HEADER } from '../../frontend/src/nghiep-vu/handlers/http.ts'
import { getResponse } from '../../frontend/src/nghiep-vu/handlers/runtime.ts'
import { authHandlers } from './auth/phien.ts'
import type { BackendConfig } from './config.ts'
import { authOptions } from './install.ts'
import { type SePay, loadSePayConfig, taoSePay } from './sepay/sePay.ts'
import { sePayHandlers } from './sepay/sePayHandlers.ts'
import { loadTroLyConfig, taoTroLyClaude, type TroLyClaude } from './troLy/claude.ts'
import type { GoiApi } from './troLy/congCu.ts'
import { troLyHandlers } from './troLy/troLyHandlers.ts'

const STRIP_HEADERS = new Set([
  CLIENT_IP_HEADER,
  'x-demo-vai-tro',
  'x-demo-gia-lap-loi',
  'host',
  'connection',
])
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const errorBody = (code: string, message: string) => ({ error: { code, message } })

/**
 * Chính sách nội dung cho giao diện (máy chủ ra Internet): chỉ chạy mã của chính RSMart, không nhúng vào trang khác.
 * Ant Design chèn style vào trang nên cần 'unsafe-inline' cho style (không cho script). Ảnh data:/blob: — mã VietQR, xuất file.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Header bảo mật cho mọi phản hồi; HSTS chỉ khi chạy sau HTTPS (RSMART_COOKIE_SECURE=true). */
export function securityHeaders(https: boolean): Record<string, string> {
  return {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
    'cross-origin-opener-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(https ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  }
}

/**
 * Giới hạn số yêu cầu API theo địa chỉ IP (cửa sổ 1 phút, trong bộ nhớ) — chặn dò quét / gửi dồn khi máy chủ ra Internet.
 * Mặc định 1.500 yêu cầu/phút/IP: đủ cho cả cửa hàng chung một IP đồng bộ hóa đơn bán offline (POC, chỉnh bằng
 * RSMART_RATE_LIMIT_PER_MIN; 0 = tắt). Đăng nhập còn có giới hạn riêng theo tài khoản (auth/phien.ts).
 */
export function createRateLimiter(limitPerMin: number, now: () => number = Date.now) {
  const hits = new Map<string, { start: number; n: number }>()
  return (ip: string): { ok: boolean; retryAfterSec: number } => {
    if (limitPerMin <= 0) return { ok: true, retryAfterSec: 0 }
    const t = now()
    if (hits.size > 10_000) for (const [k, v] of hits) if (t - v.start >= 60_000) hits.delete(k)
    const h = hits.get(ip)
    if (!h || t - h.start >= 60_000) {
      hits.set(ip, { start: t, n: 1 })
      return { ok: true, retryAfterSec: 0 }
    }
    h.n += 1
    return h.n <= limitPerMin
      ? { ok: true, retryAfterSec: 0 }
      : { ok: false, retryAfterSec: Math.max(1, Math.ceil((h.start + 60_000 - t) / 1000)) }
  }
}
const khongCoApi = () => errorBody('KHONG_TIM_THAY_API', 'Không có API này.')

/** Origin hợp lệ phải trùng host đang phục vụ; "null" (iframe sandbox, file://) hay chuỗi hỏng đều bị từ chối. */
function sameOrigin(origin: string, host: string): boolean {
  try {
    const o = new URL(origin)
    // Chuẩn hóa host theo cùng giao thức (Host "localhost:80" ≡ Origin "http://localhost")
    return o.host === new URL(`${o.protocol}//${host}`).host
  } catch {
    return false
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/**
 * Phục vụ giao diện bản build (một địa chỉ cho cả giao diện và API — chạy thử tại cửa hàng): file có mã băm trong
 * /assets/ lưu lâu dài; index.html, Service Worker và danh sách file luôn kiểm bản mới; đường dẫn khác → index.html (SPA).
 * Không có file mô phỏng API (mockServiceWorker.js) trong bản máy chủ.
 */
function serveWeb(app: FastifyInstance, dir: string): void {
  const root = path.resolve(dir)
  app.get('/*', async (req, reply) => {
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    } catch {
      pathname = '/'
    }
    if (pathname.startsWith('/api/')) return reply.code(404).send(khongCoApi())
    let file = path.resolve(root, `.${pathname}`)
    if (!file.startsWith(root + path.sep) || path.basename(file) === 'mockServiceWorker.js')
      file = path.join(root, 'index.html')
    if (!existsSync(file) || !statSync(file).isFile()) file = path.join(root, 'index.html')
    const ext = path.extname(file)
    const immutable = file.startsWith(path.join(root, 'assets') + path.sep)
    reply
      .header('content-type', MIME[ext] ?? 'application/octet-stream')
      .header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
    return reply.send(readFileSync(file))
  })
}

export async function buildApp(
  cfg: BackendConfig,
  options: { logger?: boolean; logLevel?: string; troLy?: TroLyClaude; sePay?: SePay } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger
      ? {
          level: options.logLevel ?? 'info',
          redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
        }
      : false,
    bodyLimit: 1_048_576,
    trustProxy: process.env.RSMART_TRUST_PROXY === 'true',
  })
  // Giữ body nguyên dạng byte → handler tự đọc JSON (cùng cách với bản demo)
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))

  // Trợ lý RSMart · C3: Claude dự phòng (chỉ đọc, công cụ chạy bằng phiên người hỏi qua chính bộ handler này)
  const troLy = options.troLy ?? taoTroLyClaude(loadTroLyConfig(), { log: (m) => app.log.warn(m) })
  /** Gọi API GET nội bộ bằng cookie + IP của request gốc — cùng bộ handler, cùng kiểm quyền. */
  const goiNoiBo =
    (goc: Request): GoiApi =>
    async (duongDan, query) => {
      const url = new URL(`/api/v1${duongDan}`, goc.url)
      for (const [k, v] of Object.entries(query ?? {}))
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
      const h = new Headers()
      for (const k of ['cookie', CLIENT_IP_HEADER]) {
        const v = goc.headers.get(k)
        if (v) h.set(k, v)
      }
      const res = await getResponse(all, new Request(url, { method: 'GET', headers: h }))
      if (!res) return { status: 404, body: khongCoApi() }
      const text = await res.text()
      try {
        return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null }
      } catch {
        return { status: res.status, body: null }
      }
    }
  // SePay: tự xác nhận tiền chuyển khoản + đối soát nền (sepay/sePay.ts); không có khóa → chỉ trả "chưa bật"
  const sePay = options.sePay ?? taoSePay(loadSePayConfig(), { log: (m) => app.log.info(m) })
  sePay.batDau()
  app.addHook('onClose', async () => sePay.dung())
  const all = [
    ...authHandlers(authOptions(cfg)),
    ...troLyHandlers(troLy, goiNoiBo),
    ...sePayHandlers(sePay),
    ...handlers,
  ]

  const headers = securityHeaders(cfg.cookieSecure)
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.headers(headers)
    if (String(reply.getHeader('content-type') ?? '').startsWith('text/html'))
      reply.header('content-security-policy', CONTENT_SECURITY_POLICY)
    return payload
  })
  const limit = createRateLimiter(Number(process.env.RSMART_RATE_LIMIT_PER_MIN ?? 1500))
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return
    const r = limit(req.ip)
    if (!r.ok)
      return reply
        .code(429)
        .header('retry-after', String(r.retryAfterSec))
        .send(errorBody('QUA_NHIEU_YEU_CAU', `Quá nhiều yêu cầu — thử lại sau ${r.retryAfterSec} giây.`))
  })

  app.get('/healthz', async () => ({ ok: true }))
  if (cfg.webDir && existsSync(path.join(cfg.webDir, 'index.html'))) serveWeb(app, cfg.webDir)

  app.all('/api/v1/*', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const host = req.headers.host ?? 'localhost'
    // Chống CSRF: thao tác ghi từ trang khác nguồn bị từ chối (cookie đã SameSite=Lax, đây là lớp thứ hai)
    const origin = req.headers.origin
    if (WRITE_METHODS.has(req.method) && origin !== undefined && !sameOrigin(origin, host)) {
      return reply
        .code(403)
        .send(errorBody('NGUON_YEU_CAU_KHONG_HOP_LE', 'Yêu cầu ghi phải đến từ chính trang RSMart.'))
    }
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined || STRIP_HEADERS.has(k.toLowerCase())) continue
      headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    }
    headers.set(CLIENT_IP_HEADER, req.ip)
    const hasBody = !['GET', 'HEAD'].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length > 0
    const request = new Request(new URL(req.url, `http://${host}`), {
      method: req.method,
      headers,
      body: hasBody ? new Uint8Array(req.body as Buffer) : undefined,
    })
    const response = await getResponse(all, request)
    if (!response) return reply.code(404).send(errorBody('KHONG_TIM_THAY_API', 'Không có API này.'))
    reply.code(response.status)
    response.headers.forEach((value: string, key: string) => {
      if (key.toLowerCase() !== 'set-cookie') reply.header(key, value)
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length) reply.header('set-cookie', cookies)
    return reply.send(Buffer.from(await response.arrayBuffer()))
  })

  app.setErrorHandler((err, req, reply) => {
    req.log.error({ err }, 'Lỗi máy chủ')
    const status = (err as { statusCode?: number }).statusCode
    if (status === 413) return reply.code(413).send(errorBody('DU_LIEU_QUA_LON', 'Dữ liệu gửi lên quá lớn.'))
    return reply.code(500).send(errorBody('LOI_MAY_CHU', 'Máy chủ gặp sự cố — thử lại sau ít phút.'))
  })
  return app
}
