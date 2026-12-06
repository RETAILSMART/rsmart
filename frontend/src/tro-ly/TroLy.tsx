/**
 * Khung chat "Trợ lý RSMart": nút nổi góc phải dưới (màn quản lý) hoặc nút trên thanh đầu (POS — không che cột thanh
 * toán), F1 mở / đóng. Chỉ đọc, trả lời theo quyền của người đăng nhập. Lịch sử chỉ trên trình duyệt (lichSu.ts).
 */
import {
  CloseOutlined,
  DeleteOutlined,
  MessageOutlined,
  RobotOutlined,
  SendOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Flex, FloatButton, Input, type InputRef, Table, Tag, Tooltip } from 'antd'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { Quyen } from '../api/types.ts'
import { BRAND } from '../app/brand.ts'
import { useHotkey } from '../app/useHotkey.ts'
import { useToday } from '../app/useToday.ts'
import { usePermissions } from '../auth/usePermissions.ts'
import { troLyApi } from './api.ts'
import { hoi } from './engine.ts'
import { goiYChoManHinh } from './goiY.ts'
import { claudeApi, docTrangThaiClaude, vanBanTraLoi } from './claude.ts'
import { docLichSu, ghiLichSu, type LichSu, type TinNhan } from './lichSu.ts'
import type { Khoi, TaiKhoanNho, Tone, TraLoi } from './types.ts'
import { GIOI_THIEU } from './yDinh/troChuyen.ts'

export type CheDoTroLy = 'quan-ly' | 'pos'

const TONE_MAU: Record<Tone, string> = {
  tot: BRAND.green,
  'canh-bao': BRAND.orange,
  loi: BRAND.red,
  'trung-tinh': BRAND.text,
}
const TONE_TAG: Record<Tone, string> = {
  tot: 'green',
  'canh-bao': 'orange',
  loi: 'red',
  'trung-tinh': 'default',
}
const TONE_ALERT: Record<Tone, 'success' | 'warning' | 'error' | 'info'> = {
  tot: 'success',
  'canh-bao': 'warning',
  loi: 'error',
  'trung-tinh': 'info',
}

/** Văn bản có **in đậm**. */
export function VanBan({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g)
  return <>{parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}</>
}

function KhoiView({ khoi, moManHinh }: { khoi: Khoi; moManHinh: (duongDan: string) => void }): ReactNode {
  switch (khoi.loai) {
    case 'van-ban':
      return (
        <p style={{ margin: 0, whiteSpace: 'pre-line' }}>
          <VanBan text={khoi.noiDung} />
        </p>
      )
    case 'buoc':
      return (
        <ol style={{ margin: 0, paddingInlineStart: 20 }}>
          {khoi.buoc.map((b, i) => (
            <li key={i} style={{ marginBottom: 2 }}>
              <VanBan text={b} />
            </li>
          ))}
        </ol>
      )
    case 'bang':
      return (
        <div>
          <Table
            size="small"
            pagination={false}
            bordered
            scroll={{ x: 'max-content' }}
            rowKey="k"
            dataSource={khoi.dong.map((d, k) => ({ k, d }))}
            columns={khoi.cot.map((c, ci) => ({
              key: ci,
              title: c.ten,
              align: c.phai ? ('right' as const) : undefined,
              render: (_: unknown, r: { d: string[] }) => <VanBan text={r.d[ci] ?? ''} />,
            }))}
          />
          {khoi.ghiChu ? (
            <div style={{ fontSize: 12, color: BRAND.textSecondary, marginTop: 4 }}>
              <VanBan text={khoi.ghiChu} />
            </div>
          ) : null}
        </div>
      )
    case 'thong-so':
      return (
        <dl
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto 1fr',
            gap: '2px 12px',
            margin: 0,
            padding: '6px 10px',
            background: BRAND.surface,
            border: `1px solid ${BRAND.borderSecondary}`,
            borderRadius: 8,
          }}
        >
          {khoi.muc.map((m, i) => (
            <Fragment key={i}>
              <dt style={{ color: BRAND.textSecondary }}>{m.nhan}</dt>
              <dd style={{ margin: 0, fontWeight: 600, color: TONE_MAU[m.tone ?? 'trung-tinh'] }}>
                <VanBan text={m.giaTri} />
              </dd>
            </Fragment>
          ))}
        </dl>
      )
    case 'lien-ket':
      return (
        <Flex wrap gap={6}>
          {khoi.muc.map((m) => (
            <Button key={m.duongDan} size="small" onClick={() => moManHinh(m.duongDan)}>
              {/^(Mở|Xem) /.test(m.nhan) ? m.nhan : `Mở ${m.nhan}`} ›
            </Button>
          ))}
        </Flex>
      )
    case 'nhan':
      return (
        <div>
          <Tag color={TONE_TAG[khoi.tone]} style={{ marginInlineEnd: 0, whiteSpace: 'normal' }}>
            {khoi.noiDung}
          </Tag>
        </div>
      )
    case 'luu-y':
      return (
        <Alert
          type={TONE_ALERT[khoi.tone ?? 'trung-tinh']}
          showIcon
          title={<VanBan text={khoi.noiDung} />}
          style={{ padding: '6px 10px' }}
        />
      )
  }
}

function ChipGoiY({ cau, onHoi, disabled }: { cau: string; onHoi: (c: string) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="rs-tro-ly-chip"
      disabled={disabled}
      title={cau}
      onClick={() => onHoi(cau)}
    >
      {cau}
    </button>
  )
}

function Bong({ tin, moManHinh }: { tin: TinNhan; moManHinh: (d: string) => void }) {
  if (tin.tu === 'nguoi')
    return (
      <div className="rs-tro-ly-tin rs-tro-ly-tin--nguoi" data-testid="tro-ly-tin-nguoi">
        {tin.noiDung}
      </div>
    )
  return (
    <div className="rs-tro-ly-tin rs-tro-ly-tin--tro-ly" data-testid="tro-ly-tin-tro-ly">
      <Flex vertical gap={8}>
        {(tin.traLoi?.khoi ?? []).map((k, i) => (
          <KhoiView key={i} khoi={k} moManHinh={moManHinh} />
        ))}
      </Flex>
    </div>
  )
}

const CSS = `
.rs-tro-ly-panel{position:fixed;z-index:1050;display:flex;flex-direction:column;background:${BRAND.surface};
  border-radius:12px;box-shadow:0 12px 40px rgba(15,23,42,.22);overflow:hidden;border:1px solid ${BRAND.borderSecondary}}
.rs-tro-ly-body{flex:1;overflow-y:auto;padding:12px;background:${BRAND.neutralBg};display:flex;flex-direction:column;gap:10px}
.rs-tro-ly-tin{max-width:92%;padding:8px 12px;border-radius:12px;line-height:1.5;font-size:14px;word-wrap:break-word}
.rs-tro-ly-tin--nguoi{align-self:flex-end;background:${BRAND.green};color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap}
.rs-tro-ly-tin--tro-ly{align-self:flex-start;background:${BRAND.surface};color:${BRAND.text};border:1px solid ${BRAND.borderSecondary};border-bottom-left-radius:4px;width:92%}
.rs-tro-ly-chip{border:1px solid ${BRAND.greenBorder};background:${BRAND.greenBg};color:${BRAND.greenActive};border-radius:999px;
  padding:3px 10px;font-size:13px;cursor:pointer;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:inherit}
.rs-tro-ly-chip:hover:not(:disabled){background:${BRAND.greenBgStrong};border-color:${BRAND.green}}
.rs-tro-ly-chip:focus-visible{outline:2px solid ${BRAND.green};outline-offset:1px}
.rs-tro-ly-chip:disabled{opacity:.55;cursor:default}
.rs-tro-ly-panel .ant-table{font-size:12px}
.rs-tro-ly-panel .ant-table-wrapper .ant-table-cell{padding:4px 6px}
.rs-tro-ly-goi-y{display:flex;gap:6px;overflow-x:auto;padding:8px 12px 0;scrollbar-width:thin}
.rs-tro-ly-goi-y .rs-tro-ly-chip{flex:0 0 auto;max-width:260px}
.rs-tro-ly-dang-go span{display:inline-block;width:6px;height:6px;margin-right:3px;border-radius:50%;background:${BRAND.textSecondary};
  animation:rs-tro-ly-nhay 1.2s infinite ease-in-out}
.rs-tro-ly-dang-go span:nth-child(2){animation-delay:.2s}.rs-tro-ly-dang-go span:nth-child(3){animation-delay:.4s}
@keyframes rs-tro-ly-nhay{0%,80%,100%{opacity:.25}40%{opacity:1}}
@media (prefers-reduced-motion: reduce){.rs-tro-ly-dang-go span{animation:none}}
`

let maTin = 0
const taoId = () => `${Date.now().toString(36)}-${(maTin++).toString(36)}`

/** Nút + khung chat. Chỉ hiện khi đã biết người đăng nhập. */
export function TroLy({ cheDo }: { cheDo: CheDoTroLy }) {
  const perm = usePermissions()
  if (perm.status !== 'ready') return null
  const tk = perm.taiKhoan
  return (
    <TroLyKhung
      key={tk.nguoiDung.maNguoiDung}
      cheDo={cheDo}
      maNguoiDung={tk.nguoiDung.maNguoiDung}
      taiKhoan={{ hoTen: tk.nguoiDung.hoTen, tenVaiTro: tk.vaiTro.tenVaiTro, maVaiTro: tk.vaiTro.maVaiTro }}
      can={perm.can}
    />
  )
}

function TroLyKhung({
  cheDo,
  maNguoiDung,
  taiKhoan,
  can,
}: {
  cheDo: CheDoTroLy
  maNguoiDung: string
  taiKhoan: TaiKhoanNho
  can: (q: Quyen) => boolean
}) {
  const [mo, setMo] = useState(false)
  const [lichSu, setLichSu] = useState<LichSu>(() => docLichSu(maNguoiDung))
  const [cau, setCau] = useState('')
  const [dangTraLoi, setDangTraLoi] = useState(false)
  const inputRef = useRef<InputRef>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const nutRef = useRef<HTMLElement | null>(null)
  const homNay = useToday()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const mau = useQuery({
    queryKey: ['tro-ly', 'hang-mau'],
    queryFn: () => troLyApi.sanPhamList({ pageSize: 1, tonKho: 'CON_HANG', dangKinhDoanh: true }),
    enabled: mo && can('HANG_HOA_XEM'),
    staleTime: 10 * 60_000,
    retry: false,
  })
  // C3: máy chủ có bật Claude không (bản kiểm thử / lỗi → không)
  const claude = useQuery({
    queryKey: ['tro-ly', 'claude'],
    queryFn: docTrangThaiClaude,
    enabled: mo,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const coClaude = claude.data?.bat === true
  const tenHangMau = mau.data?.data[0]?.tenSanPham
  const goiY = useMemo(() => goiYChoManHinh(pathname, can, tenHangMau), [pathname, can, tenHangMau])

  useEffect(() => ghiLichSu(lichSu), [lichSu])
  useEffect(() => {
    if (!mo) return
    inputRef.current?.focus()
  }, [mo])
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lichSu.tin.length, dangTraLoi, mo])

  const dong = () => {
    setMo(false)
    nutRef.current?.focus()
  }
  useHotkey('F1', () => (mo ? dong() : setMo(true)))

  const hoiTroLy = async (cauHoi: string) => {
    const q = cauHoi.trim()
    if (!q || dangTraLoi) return
    setCau('')
    const tinNguoi: TinNhan = { id: taoId(), tu: 'nguoi', noiDung: q.slice(0, 500) }
    setLichSu((ls) => ({ ...ls, tin: [...ls.tin, tinNguoi] }))
    setDangTraLoi(true)
    let traLoi: TraLoi
    let triNho = lichSu.triNho
    try {
      const kq = await hoi(q.slice(0, 500), {
        can,
        taiKhoan,
        api: troLyApi,
        homNay,
        duongDan: pathname,
        triNho,
        claude: coClaude ? claudeApi : undefined,
        lichSuGanDay: lichSu.tin.slice(-6).map((t) => ({
          vai: t.tu,
          noiDung: t.tu === 'nguoi' ? (t.noiDung ?? '') : t.traLoi ? vanBanTraLoi(t.traLoi) : '',
        })),
      })
      traLoi = kq.traLoi
      triNho = kq.triNho
    } catch (e) {
      traLoi = {
        khoi: [
          {
            loai: 'luu-y',
            tone: 'loi',
            noiDung: `Có lỗi khi trả lời: ${e instanceof Error ? e.message : String(e)}`,
          },
        ],
      }
    }
    setLichSu((ls) => ({ ...ls, triNho, tin: [...ls.tin, { id: taoId(), tu: 'tro-ly', traLoi }] }))
    setDangTraLoi(false)
    inputRef.current?.focus()
  }

  const moManHinh = (duongDan: string) => {
    navigate(duongDan)
    if (cheDo === 'pos') setMo(false)
  }

  const cuoi = lichSu.tin.at(-1)
  const goiYTiep = cuoi?.tu === 'tro-ly' ? cuoi.traLoi?.goiY : undefined

  const nut =
    cheDo === 'pos' ? (
      <Tooltip title="Hỏi về giá, tồn kho, cách dùng (F1)">
        <Button
          ref={(el) => {
            nutRef.current = el
          }}
          icon={<RobotOutlined />}
          aria-expanded={mo}
          aria-haspopup="dialog"
          onClick={() => (mo ? dong() : setMo(true))}
        >
          Trợ lý
        </Button>
      </Tooltip>
    ) : mo ? null : (
      <FloatButton
        icon={<MessageOutlined />}
        type="primary"
        tooltip="Trợ lý RSMart (F1)"
        aria-label="Mở Trợ lý RSMart (F1)"
        onClick={() => setMo(true)}
        style={{ insetInlineEnd: 24, insetBlockEnd: 24, width: 52, height: 52 }}
      />
    )

  const vitri =
    cheDo === 'pos'
      ? { top: 60, right: 16, height: 'min(620px, calc(100vh - 76px))' }
      : { bottom: 24, right: 24, height: 'min(620px, calc(100vh - 120px))' }

  return (
    <>
      <style>{CSS}</style>
      {nut}
      {mo ? (
        <section
          className="rs-tro-ly-panel"
          role="dialog"
          aria-label="Trợ lý RSMart"
          style={{ width: 'min(440px, calc(100vw - 32px))', ...vitri }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation() // không để Esc xóa dòng hàng ở POS
              dong()
            }
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 12px',
              background: BRAND.green,
              color: '#fff',
            }}
          >
            <span
              aria-hidden
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'rgba(255,255,255,.18)',
                fontSize: 17,
              }}
            >
              <RobotOutlined />
            </span>
            <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>Trợ lý RSMart</div>
              <div style={{ fontSize: 12, opacity: 0.92 }}>
                Chỉ đọc · theo quyền {taiKhoan.tenVaiTro}
                {coClaude ? ' · có Claude' : ''}
              </div>
            </div>
            <Tooltip title="Cuộc trò chuyện mới">
              <Button
                type="text"
                size="small"
                aria-label="Xóa cuộc trò chuyện"
                icon={<DeleteOutlined style={{ color: '#fff' }} />}
                disabled={!lichSu.tin.length || dangTraLoi}
                onClick={() => setLichSu({ maNguoiDung, tin: [], triNho: {} })}
              />
            </Tooltip>
            <Tooltip title="Đóng (Esc)">
              <Button
                type="text"
                size="small"
                aria-label="Đóng Trợ lý"
                icon={<CloseOutlined style={{ color: '#fff' }} />}
                onClick={dong}
              />
            </Tooltip>
          </header>

          <div
            ref={bodyRef}
            className="rs-tro-ly-body"
            role="log"
            aria-live="polite"
            aria-label="Cuộc trò chuyện"
          >
            <div className="rs-tro-ly-tin rs-tro-ly-tin--tro-ly">
              <Flex vertical gap={8}>
                <p style={{ margin: 0 }}>
                  Chào <strong>{taiKhoan.hoTen}</strong>! <VanBan text={GIOI_THIEU} />
                </p>
                {!lichSu.tin.length && goiY.length ? (
                  <>
                    <div style={{ fontSize: 12, color: BRAND.textSecondary }}>Câu hay hỏi:</div>
                    <Flex wrap gap={6}>
                      {goiY.map((g) => (
                        <ChipGoiY key={g} cau={g} onHoi={(c) => void hoiTroLy(c)} disabled={dangTraLoi} />
                      ))}
                    </Flex>
                  </>
                ) : null}
              </Flex>
            </div>
            {lichSu.tin.map((t) => (
              <Bong key={t.id} tin={t} moManHinh={moManHinh} />
            ))}
            {goiYTiep?.length && !dangTraLoi ? (
              <Flex wrap gap={6} style={{ paddingLeft: 4 }}>
                {goiYTiep.map((g) => (
                  <ChipGoiY key={g} cau={g} onHoi={(c) => void hoiTroLy(c)} />
                ))}
              </Flex>
            ) : null}
            {dangTraLoi ? (
              <div
                className="rs-tro-ly-tin rs-tro-ly-tin--tro-ly rs-tro-ly-dang-go"
                style={{ width: 'auto' }}
              >
                <span />
                <span />
                <span />
                <span
                  style={{
                    position: 'absolute',
                    width: 1,
                    height: 1,
                    overflow: 'hidden',
                    clip: 'rect(0 0 0 0)',
                  }}
                >
                  Đang trả lời…
                </span>
              </div>
            ) : null}
          </div>

          {lichSu.tin.length && goiY.length ? (
            <div className="rs-tro-ly-goi-y" aria-label="Câu hay hỏi">
              {goiY.map((g) => (
                <ChipGoiY key={g} cau={g} onHoi={(c) => void hoiTroLy(c)} disabled={dangTraLoi} />
              ))}
            </div>
          ) : null}
          <form
            style={{ display: 'flex', gap: 8, padding: 12 }}
            onSubmit={(e) => {
              e.preventDefault()
              void hoiTroLy(cau)
            }}
          >
            <Input
              ref={inputRef}
              value={cau}
              onChange={(e) => setCau(e.target.value)}
              placeholder="Hỏi gì cũng được, vd: giá coca, kết ca thế nào…"
              aria-label="Câu hỏi cho Trợ lý"
              maxLength={500}
              autoComplete="off"
            />
            <Button
              type="primary"
              htmlType="submit"
              icon={<SendOutlined />}
              aria-label="Gửi câu hỏi"
              disabled={!cau.trim() || dangTraLoi}
            />
          </form>
        </section>
      ) : null}
    </>
  )
}
