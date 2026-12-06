/**
 * Sinh tài liệu hợp đồng API (docs/api-contract.md) từ CHÍNH mã nguồn — không gõ tay (INV-13):
 * - handler MSW (src/nghiep-vu/handlers/*.ts): phương thức, đường dẫn, quyền, tham số query, kiểu phản hồi, mã lỗi;
 * - service (src/nghiep-vu/services/*.ts): mã lỗi nghiệp vụ mà handler có thể trả;
 * - client (src/api/hooks.ts): kiểu body mà giao diện gửi;
 * - src/api/types.ts: định nghĩa mọi kiểu được nhắc tới (phụ lục);
 * - backend (Phase 5): handler đăng nhập `backend/src/auth/phien.ts` (cùng kiểu handler) và mã lỗi lớp HTTP
 *   `backend/src/app.ts`. Backend chạy CHÍNH các handler trên với MongoDB thật.
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

export interface Endpoint {
  group: string
  file: string
  method: string
  path: string
  /** Không gọi authorize/runWrite — gọi được khi chưa đăng nhập (chỉ đăng nhập/đăng xuất). */
  congKhai: boolean
  quyen: string[]
  quyenThem: string[]
  query: string[]
  response: string
  body: string | null
  errors: Array<{ status: number; code: string }>
}

export interface ErrorInfo {
  status: number
  code: string
  message: string
  files: Set<string>
}

const GROUPS: Record<string, string> = {
  phien: 'Đăng nhập (chỉ backend)',
  troLyHandlers: 'Trợ lý RSMart — Claude dự phòng (chỉ backend)',
  sePayHandlers: 'SePay — tự xác nhận tiền chuyển khoản (chỉ backend)',
  taiKhoan: 'Tài khoản & phân quyền',
  heThong: 'Cửa hàng & cấu hình',
  danhMuc: 'Danh mục, thương hiệu, đơn vị tính',
  sanPham: 'Hàng hóa — đọc',
  sanPhamWrite: 'Hàng hóa — ghi',
  kho: 'Kho: lô, kiểm kho, xuất hủy',
  banHang: 'Bán hàng: ca, hóa đơn, trả hàng',
  nhuCauBiMat: 'Khách hỏi mà hết hàng',
  doiTac: 'Đối tác: nhà cung cấp, khách hàng',
  muaHang: 'Mua hàng: đặt hàng, nhập hàng, trả hàng nhập',
  tonDauKy: 'Tồn đầu kỳ (bắt đầu bán thật)',
  khuyenMai: 'Khuyến mại',
  soQuy: 'Sổ quỹ',
  baoCao: 'Báo cáo & tổng quan',
  ai: 'AI Center (đọc envelope, duyệt/từ chối)',
  thietLap: 'Thiết lập',
}
const FILE_ORDER = Object.keys(GROUPS)

const COMMON_ERRORS: Array<{ status: number; code: string; message: string }> = [
  {
    status: 400,
    code: 'THAM_SO_KHONG_HOP_LE',
    message: 'Tham số query/đường dẫn sai (pageSize, ngày, giá trị liệt kê…)',
  },
  {
    status: 400,
    code: 'DU_LIEU_KHONG_HOP_LE',
    message: 'Body sai quy tắc nghiệp vụ; `details.truongLoi` = { "đường.dẫn.trường": "lỗi" }',
  },
  { status: 401, code: 'CHUA_DANG_NHAP', message: 'Chưa đăng nhập, hết phiên hoặc tài khoản bị khóa' },
  { status: 403, code: 'KHONG_CO_QUYEN', message: 'Vai trò không có quyền của endpoint' },
  {
    status: 403,
    code: 'CAN_DOI_MAT_KHAU',
    message:
      'Chỉ backend: đang dùng mật khẩu tạm — chỉ được gọi `GET /tai-khoan/hien-tai` và `POST /tai-khoan/doi-mat-khau`',
  },
  { status: 500, code: 'LOI_MAY_CHU_GIA_LAP', message: 'Chỉ bản demo: công tắc "Giả lập lỗi máy chủ"' },
]

/** Handler chỉ có ở backend, viết cùng kiểu (đường dẫn so với thư mục web). */
const BACKEND_HANDLER_FILES = [
  '../backend/src/auth/phien.ts',
  '../backend/src/troLy/troLyHandlers.ts',
  '../backend/src/sepay/sePayHandlers.ts',
]
const BACKEND_APP_FILE = '../backend/src/app.ts'

/** Mã lỗi lớp HTTP của backend: `reply.code(N).send(errorBody('MA', 'thông báo'))`. */
function httpLayerErrors(webDir: string): Array<{ status: number; code: string; message: string }> {
  const text = src(webDir, BACKEND_APP_FILE)
  return [...text.matchAll(/\.code\((\d{3})\)\s*\.send\(\s*errorBody\(\s*'([A-Z_]+)',\s*'([^']*)'/g)].map(
    (m) => ({
      status: Number(m[1]),
      code: m[2] as string,
      message: m[3] as string,
    }),
  )
}

const src = (webDir: string, rel: string) => readFileSync(path.join(webDir, rel), 'utf8')
const parse = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
const uniq = <T>(xs: T[]) => [...new Set(xs)]
const normPath = (p: string) => p.replace(/:[A-Za-z]+/g, ':param')

/** Hàm cấp cao nhất trong một file (tên → văn bản), kể cả `const f = (...) => ...`. */
function topLevelFunctions(sf: ts.SourceFile): Map<string, string> {
  const out = new Map<string, string>()
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) out.set(st.name.text, st.getText(sf))
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (
          ts.isIdentifier(d.name) &&
          d.initializer &&
          (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))
        )
          out.set(d.name.text, d.getText(sf))
  }
  return out
}

/** Văn bản thân hàm + các hàm cục bộ nó gọi (đệ quy, mỗi hàm một lần). */
function withLocalCalls(text: string, fns: Map<string, string>, seen = new Set<string>()): string {
  let all = text
  for (const [name, body] of fns) {
    if (seen.has(name) || !new RegExp(`\\b${name}\\(`).test(text)) continue
    seen.add(name)
    all += `\n${withLocalCalls(body, fns, seen)}`
  }
  return all
}

const ERR_RE = /new BusinessError\(\s*(\d{3}),\s*'([A-Z_]+)',\s*(`[^`]*`|'[^']*')/g
const RESP_ERR_RE = /errorResponse\(\s*(\d{3}),\s*'([A-Z_]+)',\s*(`[^`]*`|'[^']*')/g

function errorsIn(
  text: string,
  file: string,
  registry: Map<string, ErrorInfo>,
): Array<{ status: number; code: string }> {
  const found: Array<{ status: number; code: string }> = []
  for (const re of [ERR_RE, RESP_ERR_RE]) {
    for (const m of text.matchAll(re)) {
      const status = Number(m[1])
      const code = m[2] as string
      found.push({ status, code })
      const cur = registry.get(code) ?? {
        status,
        code,
        message: (m[3] as string).slice(1, -1),
        files: new Set<string>(),
      }
      cur.files.add(file)
      registry.set(code, cur)
    }
  }
  if (/\binvalid\(/.test(text)) found.push({ status: 400, code: 'DU_LIEU_KHONG_HOP_LE' })
  if (/\bbadRequest\(/.test(text)) found.push({ status: 400, code: 'THAM_SO_KHONG_HOP_LE' })
  return found
}

/** Body mà client gửi, lấy từ các lời gọi apiSend trong hooks.ts: "METHOD /path" → kiểu. */
function clientBodies(webDir: string): Map<string, string> {
  const text = src(webDir, 'src/api/hooks.ts')
  const sf = parse('hooks.ts', text)
  const out = new Map<string, string>()
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'apiSend') {
      const [m, p, b] = node.arguments
      if (m && p && ts.isStringLiteral(m)) {
        const rawPath =
          ts.isStringLiteral(p) || ts.isNoSubstitutionTemplateLiteral(p)
            ? p.text
            : ts.isTemplateExpression(p)
              ? p
                  .getText(sf)
                  .slice(1, -1)
                  .replace(/\$\{[^}]+\}/g, ':param')
              : null
        if (rawPath) {
          let bodyType = b ? b.getText(sf) : null
          // Kiểu của tham số mutationFn chứa biến body
          let fn: ts.Node | undefined = node.parent
          while (fn && !ts.isArrowFunction(fn)) fn = fn.parent
          if (b && fn && ts.isArrowFunction(fn)) {
            const prm = fn.parameters[0]
            if (prm?.type) {
              if (ts.isIdentifier(b) && ts.isIdentifier(prm.name) && prm.name.text === b.text)
                bodyType = prm.type.getText(sf)
              else if (ts.isIdentifier(b) && ts.isTypeLiteralNode(prm.type)) {
                const mem = prm.type.members.find((x) => x.name && x.name.getText(sf) === b.text)
                if (mem && ts.isPropertySignature(mem) && mem.type) bodyType = mem.type.getText(sf)
              } else if (ts.isTypeLiteralNode(prm.type))
                bodyType = `${b.getText(sf)} — với ${prm.type.getText(sf)}`
            }
          }
          out.set(`${m.text} ${normPath(rawPath)}`, (bodyType ?? '').replace(/\s+/g, ' '))
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** Body của endpoint: khớp đúng đường dẫn, nếu không thì khớp mẫu (đoạn `${…}` của client = một đoạn bất kỳ). */
function bodyFor(bodies: Map<string, string>, method: string, p: string): string | null {
  const exact = bodies.get(`${method} ${normPath(p)}`)
  if (exact !== undefined) return exact
  for (const [k, v] of bodies) {
    const [m, cp] = [k.slice(0, k.indexOf(' ')), k.slice(k.indexOf(' ') + 1)]
    if (m !== method) continue
    const re = new RegExp(
      `^${cp
        .split(':param')
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]+')}$`,
    )
    if (re.test(p)) return v
  }
  return null
}

export function collectEndpoints(webDir: string): { endpoints: Endpoint[]; errors: Map<string, ErrorInfo> } {
  const handlerDir = path.join(webDir, 'src/nghiep-vu/handlers')
  const serviceDir = path.join(webDir, 'src/nghiep-vu/services')
  const registry = new Map<string, ErrorInfo>()
  // Hàm service: tên → { file, văn bản (kèm hàm cục bộ nó gọi) }
  const services = new Map<string, { file: string; text: string }>()
  for (const f of readdirSync(serviceDir).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    const sf = parse(f, readFileSync(path.join(serviceDir, f), 'utf8'))
    for (const [name, body] of topLevelFunctions(sf))
      services.set(name, { file: `services/${f}`, text: body })
  }
  /** Lỗi của mọi hàm service được gọi (đệ quy qua các file service, mỗi hàm một lần). */
  const serviceErrors = (text: string, seen: Set<string>): Array<{ status: number; code: string }> => {
    const out: Array<{ status: number; code: string }> = []
    for (const [name, svc] of services) {
      if (seen.has(name) || !new RegExp(`\\b${name}\\(`).test(text)) continue
      seen.add(name)
      out.push(...errorsIn(svc.text, svc.file, registry), ...serviceErrors(svc.text, seen))
    }
    return out
  }
  const bodies = clientBodies(webDir)
  const endpoints: Endpoint[] = []
  const files = [
    ...readdirSync(handlerDir)
      .filter((x) => x.endsWith('.ts') && !['http.ts', 'index.ts', 'bodies.ts', 'runtime.ts'].includes(x))
      .map((x) => path.join(handlerDir, x)),
    ...BACKEND_HANDLER_FILES.map((x) => path.join(webDir, x)),
  ]
  for (const full of files) {
    const f = path.basename(full)
    const key = f.replace(/\.ts$/, '')
    const sf = parse(f, readFileSync(full, 'utf8'))
    const localFns = topLevelFunctions(sf)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const ex = node.expression
        let methods: string[] = []
        if (
          ts.isPropertyAccessExpression(ex) &&
          ts.isIdentifier(ex.expression) &&
          ex.expression.text === 'http'
        )
          methods = [ex.name.text]
        else if (
          ts.isElementAccessExpression(ex) &&
          ts.isIdentifier(ex.expression) &&
          ex.expression.text === 'http'
        ) {
          // ...(['post', 'put'] as const).map((method) => http[method](...))
          let p: ts.Node | undefined = node.parent
          while (p && !ts.isArrowFunction(p)) p = p.parent
          const call = p?.parent
          if (call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)) {
            let arr: ts.Expression = call.expression.expression
            while (ts.isParenthesizedExpression(arr) || ts.isAsExpression(arr)) arr = arr.expression
            if (ts.isArrayLiteralExpression(arr))
              methods = arr.elements.filter(ts.isStringLiteral).map((e) => e.text)
          }
        }
        const pathCall = node.arguments[0]
        if (
          methods.length &&
          pathCall &&
          ts.isCallExpression(pathCall) &&
          pathCall.expression.getText(sf) === 'apiPath'
        ) {
          const arg = pathCall.arguments[0]
          const handler = node.arguments[1]
          const bodyText = handler ? withLocalCalls(handler.getText(sf), localFns) : ''
          const typeArg = node.typeArguments?.[2]?.getText(sf) ?? ''
          const response = typeArg
            .replace(/\|\s*ApiErrorBody/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/^\|\s*/, '')
            .replace(/^\((.*)\)$/, '$1')
          for (const method of methods) {
            let p: string | null = null
            if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) p = arg.text
            else if (arg && ts.isConditionalExpression(arg)) {
              const cond = arg.condition.getText(sf)
              const m = /method === '(\w+)'/.exec(cond)
              const branch = m && m[1] === method ? arg.whenTrue : arg.whenFalse
              if (ts.isStringLiteral(branch)) p = branch.text
            }
            if (!p) throw new Error(`${f}: không đọc được đường dẫn của http.${method}`)
            const quyen = uniq([
              ...[...bodyText.matchAll(/authorize\(request,\s*\{[^}]*quyen:\s*'([A-Z_]+)'/g)].map(
                (m) => m[1] as string,
              ),
              ...[...bodyText.matchAll(/runWrite\(\s*request,\s*'([A-Z_]+)'/g)].map((m) => m[1] as string),
            ])
            const quyenThem = uniq(
              [...bodyText.matchAll(/\.can\('([A-Z_]+)'\)/g)].map((m) => m[1] as string),
            ).filter((q) => !quyen.includes(q))
            const query = uniq([
              ...[...bodyText.matchAll(/(?:search|searchParams|params)\.get\('(\w+)'\)/g)].map(
                (m) => m[1] as string,
              ),
              ...[...bodyText.matchAll(/parseEnumParam\(\s*\w+,\s*'(\w+)'/g)].map((m) => m[1] as string),
              ...(/parseListParams\(/.test(bodyText) ? ['pageSize', 'currentItem'] : []),
              ...(/dateRange\(/.test(bodyText) ? ['tuNgay', 'denNgay'] : []),
            ])
            // Lỗi: trong handler + các hàm service handler gọi
            const errs = [
              ...errorsIn(
                bodyText,
                full.includes('/backend/') ? path.relative(path.join(webDir, '..'), full) : `handlers/${f}`,
                registry,
              ),
              ...serviceErrors(bodyText, new Set()),
            ]
            const M = method.toUpperCase()
            endpoints.push({
              group: GROUPS[key] ?? key,
              file: key,
              method: M,
              path: p,
              congKhai: !/\b(authorize|runWrite)\(/.test(bodyText),
              quyen,
              quyenThem,
              query,
              response,
              body: ['POST', 'PUT', 'PATCH'].includes(M) ? bodyFor(bodies, M, p) : null,
              errors: uniq(errs.map((e) => `${e.status} ${e.code}`))
                .sort()
                .map((s) => ({ status: Number(s.slice(0, 3)), code: s.slice(4) })),
            })
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  endpoints.sort(
    (a, b) =>
      FILE_ORDER.indexOf(a.file) - FILE_ORDER.indexOf(b.file) ||
      a.path.localeCompare(b.path) ||
      a.method.localeCompare(b.method),
  )
  return { endpoints, errors: registry }
}

/** Khai báo trong types.ts (tên → văn bản kèm chú thích) và các tên nó tham chiếu. */
function typeDeclarations(webDir: string): Map<string, string> {
  const text = src(webDir, 'src/api/types.ts')
  const sf = parse('types.ts', text)
  const out = new Map<string, string>()
  for (const st of sf.statements) {
    let name: string | undefined
    if ((ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) && st.name) name = st.name.text
    if (ts.isVariableStatement(st)) {
      const d = st.declarationList.declarations[0]
      if (d && ts.isIdentifier(d.name)) name = d.name.text
    }
    if (name)
      out.set(
        name,
        st
          .getFullText(sf)
          .replace(/^\s*\n/, '')
          .trimEnd(),
      )
  }
  return out
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export function buildApiContract(webDir: string): string {
  const { endpoints, errors } = collectEndpoints(webDir)
  const decls = typeDeclarations(webDir)
  const lines: string[] = []
  const byGroup = new Map<string, Endpoint[]>()
  for (const e of endpoints) byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e])
  lines.push(
    '# Hợp đồng API RETAILSMART (`/api/v1`)',
    '',
    '> **Tài liệu sinh tự động — không sửa tay.** Nguồn: handler `frontend/src/nghiep-vu/handlers/*` + `backend/src/auth/phien.ts`, service `frontend/src/nghiep-vu/services/*`, client `frontend/src/api/hooks.ts`, kiểu `frontend/src/api/types.ts`, lớp HTTP `backend/src/app.ts`. Sinh lại: `cd frontend && npm run contract` (test `scripts/api-contract.test.ts` báo lỗi nếu tài liệu lệch mã nguồn).',
    '>',
    '> Phase 3 · 3.4 (UI freeze). Từ Phase 5, backend (`backend/`) chạy CHÍNH các handler này trên MongoDB thật — bản demo và backend cùng một hợp đồng; mọi thay đổi đi qua `docs/ui-feedback.md`.',
    '',
    '## Quy ước chung',
    '',
    '- Thành công: `{ data, meta? }`; danh sách: `meta = { total, pageSize, currentItem, tongHop? }`. Lỗi: `{ error: { code, message, details? } }` với HTTP status chuẩn; `message` tiếng Việt, không chứa dữ liệu nhạy cảm.',
    '- Phân trang kiểu KiotViet: `pageSize` 1–100 (mặc định 20), `currentItem` ≥ 0. Sai → 400 `THAM_SO_KHONG_HOP_LE` (không tự sửa).',
    '- Tiền: số nguyên VND. Số lượng: chuỗi thập phân (`"1.25"`). Ngày nghiệp vụ: `YYYY-MM-DD` giờ Việt Nam; thời điểm: ISO UTC.',
    '- Quyền kiểm ở service (CLAUDE.md §9). Cột **Quyền thêm**: dữ liệu bổ sung khi có quyền (VD giá vốn khi có `GIA_VON_XEM`) — API tự lọc, client không tự thêm.',
    '- Chứng từ POS gửi `idempotencyKey` (UUID sinh ở client) trong body; gửi lại cùng key → trả chứng từ cũ, không ghi trùng.',
    '- Xác thực: bản demo dùng header `X-Demo-Vai-Tro`; backend dùng cookie phiên `rsmart_phien` (HttpOnly, SameSite=Lax, ký HMAC) cấp bởi `POST /phien` và **bỏ qua** mọi header demo. Mã lỗi 401/403 giống nhau ở cả hai.',
    '- Backend từ chối thao tác ghi (POST/PUT/PATCH/DELETE) có header `Origin` khác nguồn → 403 `NGUON_YEU_CAU_KHONG_HOP_LE`.',
    '',
    `**${endpoints.length} endpoint** trong ${byGroup.size} nhóm.`,
    '',
  )
  for (const [group, eps] of byGroup) {
    lines.push(
      `## ${group}`,
      '',
      '| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |',
      '|---|---|---|---|---|---|---|---|',
    )
    for (const e of eps) {
      const errs = e.errors.filter((x) => !['THAM_SO_KHONG_HOP_LE', 'DU_LIEU_KHONG_HOP_LE'].includes(x.code))
      const flags = [
        e.errors.some((x) => x.code === 'THAM_SO_KHONG_HOP_LE') ? '400 tham số' : null,
        e.errors.some((x) => x.code === 'DU_LIEU_KHONG_HOP_LE') ? '400 dữ liệu' : null,
      ].filter(Boolean)
      lines.push(
        `| ${e.method} | \`${e.path}\` | ${e.quyen.map((q) => `\`${q}\``).join(', ') || (e.congKhai ? 'công khai' : 'đã đăng nhập')} | ${e.quyenThem.map((q) => `\`${q}\``).join(', ') || '—'} | ${e.query.map((q) => `\`${q}\``).join(', ') || '—'} | ${e.body ? `\`${cell(e.body)}\`` : '—'} | \`${cell(e.response)}\` | ${[...flags, ...errs.map((x) => `${x.status} \`${x.code}\``)].join(', ') || '—'} |`,
      )
    }
    lines.push('')
  }
  lines.push('## Mã lỗi', '', '### Lỗi chung (mọi endpoint)', '', '| HTTP | Mã | Ý nghĩa |', '|---|---|---|')
  for (const e of COMMON_ERRORS) lines.push(`| ${e.status} | \`${e.code}\` | ${e.message} |`)
  const httpErrors = httpLayerErrors(webDir)
  lines.push(
    '',
    '### Lỗi lớp HTTP của backend (`backend/src/app.ts`)',
    '',
    '| HTTP | Mã | Thông báo |',
    '|---|---|---|',
    ...httpErrors.map((e) => `| ${e.status} | \`${e.code}\` | ${cell(e.message)} |`),
  )
  lines.push(
    '',
    '### Lỗi nghiệp vụ',
    '',
    '| HTTP | Mã | Ví dụ thông báo | Nơi phát sinh |',
    '|---|---|---|---|',
  )
  for (const e of [...errors.values()]
    .filter((x) => !COMMON_ERRORS.some((c) => c.code === x.code))
    .sort((a, b) => a.status - b.status || a.code.localeCompare(b.code)))
    lines.push(
      `| ${e.status} | \`${e.code}\` | ${cell(e.message.replace(/\$\{[^}]+\}/g, '…'))} | ${[...e.files]
        .sort()
        .map((f) => `\`${f}\``)
        .join(', ')} |`,
    )
  // Phụ lục kiểu: mọi kiểu nhắc tới trong phản hồi/body, đệ quy
  const wanted: string[] = []
  const queue = endpoints.flatMap((e) => [e.response, e.body ?? ''])
  const addRefs = (text: string) => {
    for (const m of text.matchAll(/\b[A-Z][A-Za-z0-9_]+\b/g)) {
      const n = m[0]
      if (decls.has(n) && !wanted.includes(n)) {
        wanted.push(n)
        addRefs(decls.get(n) ?? '')
      }
    }
  }
  for (const t of queue) addRefs(t)
  lines.push(
    '',
    `## Phụ lục — kiểu dữ liệu (${wanted.length} kiểu, trích nguyên văn \`frontend/src/api/types.ts\`)`,
    '',
    '```ts',
  )
  for (const n of wanted) lines.push(decls.get(n) ?? '', '')
  lines.push('```', '')
  return lines.join('\n')
}

/** Mọi lời gọi API của giao diện (apiGet/apiSend ngoài thư mục nghiep-vu và test): "METHOD /path-mẫu". */
export function clientCalls(webDir: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (!['nghiep-vu', 'test', 'tmp'].includes(ent.name)) walk(full)
        continue
      }
      if (!/\.(ts|tsx)$/.test(ent.name) || /\.test\.tsx?$/.test(ent.name)) continue
      const sf = parse(ent.name, readFileSync(full, 'utf8'))
      const visit = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ['apiGet', 'apiSend'].includes(node.expression.text)
        ) {
          const isGet = node.expression.text === 'apiGet'
          const [a, b] = node.arguments
          const m = isGet ? 'GET' : a && ts.isStringLiteral(a) ? a.text : null
          const p = isGet ? a : b
          if (m && p) {
            const raw =
              ts.isStringLiteral(p) || ts.isNoSubstitutionTemplateLiteral(p)
                ? p.text
                : ts.isTemplateExpression(p)
                  ? p
                      .getText(sf)
                      .slice(1, -1)
                      .replace(/\$\{[^}]+\}/g, ':param')
                  : null
            if (raw) out.push(`${m} ${raw}`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
  }
  walk(path.join(webDir, 'src'))
  return uniq(out).sort()
}
