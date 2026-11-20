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

const STRIP_HEADERS = new Set([
  CLIENT_IP_HEADER,
  'x-demo-vai-tro',
  'x-demo-gia-lap-loi',
  'host',
  'connection',
])
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const errorBody = (code: string, message: string) => ({ error: { code, message } })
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
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
    if (path.basename(file) === 'index.html') reply.header('x-frame-options', 'DENY')
    return reply.send(readFileSync(file))
  })
}

export async function buildApp(
  cfg: BackendConfig,
  options: { logger?: boolean; logLevel?: string } = {},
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

  const all = [...authHandlers(authOptions(cfg)), ...handlers]

  app.get('/healthz', async () => ({ ok: true }))
  if (cfg.webDir && existsSync(path.join(cfg.webDir, 'index.html'))) serveWeb(app, cfg.webDir)

  app.all('/api/v1/*', async (req, reply) => {
    reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff')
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
