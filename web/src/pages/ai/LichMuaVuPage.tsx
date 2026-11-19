/**
 * Lịch mùa vụ (Phase 6 · S9 — chủ dự án chốt 19/11/2026): 60 ngày tới có mùa / lễ tết / thời tiết nào, nhóm hàng nào
 * tăng / giảm bao nhiêu %; bảng hệ số (ước lượng, chưa kiểm chứng) chủ cửa hàng sửa được — áp dụng từ lượt chạy AI sau.
 */
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  InputNumber,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Space,
  Switch,
  Table,
  Typography,
} from 'antd'
import { useMemo, useState } from 'react'
import { useAiLichMuaVu, useChayAi, useSuaMucMuaVu } from '../../api/hooks.ts'
import type {
  AiLichMuaVu,
  GiaiDoanMuaVu,
  HeSoNhom,
  LoaiMucMuaVu,
  MucMuaVu,
  NgayMuaVu,
} from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DateText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { diffDays, formatLocalDate } from '../../domain/date.ts'
import { AiEnvelopeBanner } from './AiShared.tsx'

const THU = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const thu = (d: string) => THU[new Date(`${d}T00:00:00Z`).getUTCDay()]
const LOAI: Record<LoaiMucMuaVu, string> = { MUA: 'Mùa', LE_TET: 'Lễ tết', THOI_TIET: 'Thời tiết' }
const signed = (p: number) => `${p > 0 ? '+' : ''}${p}%`

function PctTag({ ten, p }: { ten: string; p: number }) {
  return (
    <BrandTag tone={p > 0 ? 'green' : p < 0 ? 'orange' : 'neutral'}>
      {ten} {signed(p)}
    </BrandTag>
  )
}

function NhomTags({ nhom, max = 5 }: { nhom: NgayMuaVu['nhom']; max?: number }) {
  if (!nhom.length) return <Typography.Text type="secondary">Như ngày thường</Typography.Text>
  return (
    <Flex gap={4} wrap>
      {nhom.slice(0, max).map((n) => (
        <PctTag key={n.maDanhMuc} ten={n.tenDanhMuc} p={n.phanTram} />
      ))}
      {nhom.length > max ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          +{nhom.length - max} nhóm
        </Typography.Text>
      ) : null}
    </Flex>
  )
}

interface SuKienSapToi {
  ma: string
  ten: string
  tu: string
  den: string
  dinh: NgayMuaVu
}

/** Gom các ngày liên tiếp của cùng một sự kiện; "đỉnh" = ngày có tác động mạnh nhất. */
function suKienSapToi(lich: NgayMuaVu[]): SuKienSapToi[] {
  const out: SuKienSapToi[] = []
  const open = new Map<string, SuKienSapToi>()
  const score = (d: NgayMuaVu) => d.nhom.reduce((s, n) => Math.max(s, Math.abs(n.phanTram)), 0)
  for (const d of lich) {
    const today = new Set(d.suKien.map((s) => s.ma))
    for (const s of d.suKien) {
      const cur = open.get(s.ma)
      if (cur) {
        cur.den = d.ngay
        if (score(d) > score(cur.dinh)) cur.dinh = d
      } else {
        const e = { ma: s.ma, ten: s.ten, tu: d.ngay, den: d.ngay, dinh: d }
        open.set(s.ma, e)
        out.push(e)
      }
    }
    for (const k of [...open.keys()]) if (!today.has(k)) open.delete(k)
  }
  return out
}

function khoangNgay(tu: string, den: string) {
  return tu === den ? formatLocalDate(tu) : `${formatLocalDate(tu)} – ${formatLocalDate(den)}`
}

export function LichMuaVuPage() {
  const q = useAiLichMuaVu()
  const { can } = usePermissions()
  const canEdit = can('AI_DUYET')
  const run = useChayAi()
  const { message } = App.useApp()
  const [tab, setTab] = useState<'lich' | 'bang'>('lich')
  const [editing, setEditing] = useState<MucMuaVu | null>(null)
  const d = q.data

  return (
    <PageContainer
      title="Lịch mùa vụ & lễ tết"
      description="60 ngày tới: mùa nóng / mưa / lạnh, lễ tết, thời tiết dự báo — nhóm hàng nào bán nhiều hơn hay ít hơn ngày thường. Dự báo và đề xuất nhập hàng đã tính các hệ số này."
      extra={
        <Segmented
          value={tab}
          onChange={(v) => setTab(v as 'lich' | 'bang')}
          options={[
            { value: 'lich', label: 'Lịch 60 ngày' },
            { value: 'bang', label: 'Bảng hệ số' },
          ]}
        />
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!d && q.isPending ? <Skeleton active /> : null}
      {d ? (
        <>
          {d.meta ? <AiEnvelopeBanner meta={d.meta} /> : null}
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Hệ số là ƯỚC LƯỢNG theo nhịp mua sắm phổ biến ở Việt Nam, chưa kiểm chứng trên hóa đơn RSMart"
            description={
              d.apDung
                ? 'Dự báo chính (21 ngày) đã nhân hệ số theo nhóm hàng, so với mức 14 ngày vừa qua — mùa đang diễn ra không bị tính hai lần. Sửa hệ số theo kinh nghiệm của cửa hàng ở tab "Bảng hệ số".'
                : (d.lyDo ?? 'Hệ số chưa nhân vào dự báo.')
            }
          />
          {d.choChayLai ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="Bảng hệ số đã sửa sau lượt chạy AI gần nhất — lịch và dự báo dưới đây chưa theo bảng mới"
              description="Áp dụng từ lượt chạy tự động lúc 02:00, hoặc chạy AI ngay."
              action={
                canEdit ? (
                  <Button
                    size="small"
                    loading={run.isPending}
                    onClick={() =>
                      run.mutate('HANG_NGAY', {
                        onSuccess: () =>
                          message.success('Đã bắt đầu chạy AI — xem tiến độ ở AI › Vận hành AI'),
                        onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
                      })
                    }
                  >
                    Chạy AI ngay
                  </Button>
                ) : null
              }
            />
          ) : null}
          {tab === 'lich' ? <LichTab d={d} /> : <BangTab d={d} canEdit={canEdit} onEdit={setEditing} />}
          <SuaMucDrawer muc={editing} danhMuc={d.danhMuc} onClose={() => setEditing(null)} />
        </>
      ) : null}
    </PageContainer>
  )
}

function LichTab({ d }: { d: AiLichMuaVu }) {
  const homNay = d.meta?.evaluationDate ?? d.lich[0]?.ngay ?? null
  const events = useMemo(() => suKienSapToi(d.lich), [d.lich])
  const tenDm = useMemo(() => new Map(d.danhMuc.map((x) => [x.maDanhMuc, x.tenDanhMuc])), [d.danhMuc])
  /** Hệ số RIÊNG của sự kiện ở giai đoạn ngày cao điểm (không lẫn mùa / thời tiết của ngày đó). */
  const heSoSuKien = (e: SuKienSapToi): NgayMuaVu['nhom'] => {
    const muc = d.muc.find((m) => m.ma === e.ma)
    const ten = e.dinh.suKien.find((s) => s.ma === e.ma)?.giaiDoan
    const g = muc?.giaiDoan?.find((x) => x.ten === ten) ?? muc?.giaiDoan?.[0]
    return (g?.heSo ?? [])
      .map((h) => ({
        maDanhMuc: h.maDanhMuc,
        tenDanhMuc: h.maDanhMuc === '*' ? 'Mọi nhóm hàng' : (tenDm.get(h.maDanhMuc) ?? h.maDanhMuc),
        phanTram: h.phanTram,
      }))
      .sort((a, b) => Math.abs(b.phanTram) - Math.abs(a.phanTram))
  }
  const weather = d.lich.filter((x) => x.thoiTiet)
  if (!d.lich.length)
    return (
      <Empty description="Chưa có lịch mùa vụ — lượt chạy AI tới sẽ tạo lịch (hoặc chạy AI ngay ở AI › Vận hành AI)." />
    )
  return (
    <Flex vertical gap={12}>
      <Card size="small" title="Lễ tết & sự kiện sắp tới">
        {events.length ? (
          <Table
            size="small"
            rowKey={(r) => `${r.ma}-${r.tu}`}
            pagination={false}
            dataSource={events}
            scroll={{ x: 760 }}
            columns={[
              {
                title: 'Sự kiện',
                key: 'ten',
                width: 220,
                render: (_, r) => (
                  <div>
                    <b>{r.ten}</b>
                    <div style={{ fontSize: 12 }}>
                      <span className="rs-num">{khoangNgay(r.tu, r.den)}</span>
                    </div>
                  </div>
                ),
              },
              {
                title: 'Còn',
                key: 'con',
                width: 90,
                render: (_, r) => {
                  if (!homNay) return '—'
                  const n = diffDays(r.tu, homNay)
                  return n <= 0 ? (
                    <BrandTag tone="green">Đang diễn ra</BrandTag>
                  ) : (
                    <span className="rs-num">{n} ngày</span>
                  )
                },
              },
              {
                title: 'Nhóm hàng tăng / giảm vì dịp này',
                key: 'nhom',
                render: (_, r) => {
                  const ten = r.dinh.suKien.find((s) => s.ma === r.ma)?.giaiDoan
                  return (
                    <Flex vertical gap={2}>
                      {ten ? (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {ten}
                        </Typography.Text>
                      ) : null}
                      <NhomTags nhom={heSoSuKien(r)} max={6} />
                    </Flex>
                  )
                },
              },
              {
                title: 'Nhập hàng',
                key: 'nhap',
                width: 200,
                render: (_, r) =>
                  homNay && diffDays(r.tu, homNay) <= 21 ? (
                    <Typography.Text style={{ fontSize: 12 }}>
                      Đề xuất nhập hàng đã tính phần tăng này
                    </Typography.Text>
                  ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Sẽ vào đề xuất nhập khi còn ≤ 21 ngày
                    </Typography.Text>
                  ),
              },
            ]}
          />
        ) : (
          <Typography.Text type="secondary">Không có lễ tết nào trong 60 ngày tới.</Typography.Text>
        )}
      </Card>

      <Card
        size="small"
        title="Thời tiết dự báo (Đà Nẵng)"
        extra={
          d.thoiTiet?.layLuc ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Open-Meteo · lấy lúc <DateText instant={d.thoiTiet.layLuc} />
            </Typography.Text>
          ) : null
        }
      >
        {weather.length ? (
          <Flex gap={8} wrap>
            {weather.map((x) => (
              <div
                key={x.ngay}
                style={{
                  minWidth: 92,
                  padding: '6px 8px',
                  border: '1px solid #e5e7eb',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <div>
                  <b>{thu(x.ngay)}</b> <span className="rs-num">{formatLocalDate(x.ngay).slice(0, 5)}</span>
                </div>
                <div className="rs-num">
                  {Math.round(x.thoiTiet!.nhietCao)}°C ·{' '}
                  {x.thoiTiet!.luongMua.toLocaleString('vi-VN', { maximumFractionDigits: 0 })} mm
                </div>
                {x.thoiTiet!.quyTac.length ? (
                  <div style={{ marginTop: 2 }}>
                    {x.thoiTiet!.quyTac.map((r) => (
                      <BrandTag key={r} tone={r === 'NANG_NONG' ? 'orange' : 'neutral'}>
                        {r === 'NANG_NONG' ? 'Nắng nóng' : r === 'MUA_LON' ? 'Mưa lớn' : 'Rét'}
                      </BrandTag>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </Flex>
        ) : (
          <Typography.Text type="secondary">
            {d.thoiTiet?.lyDo ?? 'Chưa có dự báo thời tiết.'}
          </Typography.Text>
        )}
      </Card>

      <Card size="small" title="Từng ngày">
        <Table
          size="small"
          rowKey="ngay"
          dataSource={d.lich}
          pagination={{ pageSize: 14, showSizeChanger: false }}
          scroll={{ x: 820 }}
          columns={[
            {
              title: 'Ngày',
              dataIndex: 'ngay',
              width: 110,
              render: (v: string) => (
                <span>
                  <b>{thu(v)}</b> <span className="rs-num">{formatLocalDate(v)}</span>
                </span>
              ),
            },
            {
              title: 'Mùa / lễ tết / thời tiết',
              key: 'vi',
              width: 280,
              render: (_, r) => (
                <Flex gap={4} wrap>
                  {r.mua.map((m) => (
                    <BrandTag key={m} tone="neutral">
                      {d.muc.find((x) => x.ma === m)?.ten ?? m}
                    </BrandTag>
                  ))}
                  {r.suKien.map((s) => (
                    <BrandTag key={s.ma} tone="green">
                      {s.ten}
                      {s.giaiDoan ? ` · ${s.giaiDoan}` : ''}
                    </BrandTag>
                  ))}
                  {(r.thoiTiet?.quyTac ?? []).map((m) => (
                    <BrandTag key={m} tone="orange">
                      {d.muc.find((x) => x.ma === m)?.ten ?? m}
                    </BrandTag>
                  ))}
                </Flex>
              ),
            },
            { title: 'Nhóm hàng tăng / giảm', key: 'nhom', render: (_, r) => <NhomTags nhom={r.nhom} /> },
          ]}
        />
      </Card>
    </Flex>
  )
}

function heSoText(rows: HeSoNhom[] | null, ten: Map<string, string>) {
  if (!rows?.length) return '—'
  return rows
    .map(
      (h) =>
        `${h.maDanhMuc === '*' ? 'Mọi nhóm' : (ten.get(h.maDanhMuc) ?? h.maDanhMuc)} ${signed(h.phanTram)}`,
    )
    .join(' · ')
}

function BangTab({
  d,
  canEdit,
  onEdit,
}: {
  d: AiLichMuaVu
  canEdit: boolean
  onEdit: (m: MucMuaVu) => void
}) {
  const ten = useMemo(() => new Map(d.danhMuc.map((x) => [x.maDanhMuc, x.tenDanhMuc])), [d.danhMuc])
  const sua = useSuaMucMuaVu()
  const { message } = App.useApp()
  if (!d.muc.length) return <Empty description="Chưa có bảng hệ số — lượt chạy AI tới sẽ tạo." />
  return (
    <Card size="small">
      <Table
        size="small"
        rowKey="ma"
        dataSource={d.muc}
        pagination={false}
        scroll={{ x: 900 }}
        columns={[
          {
            title: 'Mục',
            key: 'ten',
            width: 240,
            render: (_, r) => (
              <div>
                <Space size={6} wrap>
                  <b>{r.ten}</b>
                  <BrandTag tone="neutral">{LOAI[r.loai]}</BrandTag>
                  {r.daSua ? <BrandTag tone="orange">Đã sửa</BrandTag> : null}
                </Space>
                <div style={{ fontSize: 12 }}>{r.khiNao}</div>
              </div>
            ),
          },
          {
            title: 'Hệ số',
            key: 'heSo',
            render: (_, r) =>
              r.giaiDoan ? (
                <Flex vertical gap={2} style={{ fontSize: 12 }}>
                  {r.giaiDoan.map((g, i) => (
                    <div key={i}>
                      <b>{g.ten || `Giai đoạn ${i + 1}`}</b>{' '}
                      <Typography.Text type="secondary">
                        ({g.tu === g.den ? `ngày ${g.tu}` : `ngày ${g.tu} → ${g.den}`})
                      </Typography.Text>
                      : {heSoText(g.heSo, ten)}
                    </div>
                  ))}
                </Flex>
              ) : (
                <span style={{ fontSize: 12 }}>{heSoText(r.heSo, ten)}</span>
              ),
          },
          {
            title: 'Tính',
            key: 'bat',
            width: 80,
            render: (_, r) => (
              <Switch
                size="small"
                checked={r.bat}
                disabled={!canEdit || sua.isPending}
                aria-label={`Tính ${r.ten}`}
                onChange={(bat) =>
                  sua.mutate(
                    { ma: r.ma, bat },
                    { onError: (e) => message.error(e instanceof Error ? e.message : String(e)) },
                  )
                }
              />
            ),
          },
          {
            title: '',
            key: 'act',
            width: 170,
            render: (_, r) =>
              canEdit ? (
                <Space size={4}>
                  <Button size="small" onClick={() => onEdit(r)}>
                    Sửa
                  </Button>
                  {r.daSua ? (
                    <Popconfirm
                      title="Về bảng mặc định?"
                      onConfirm={() =>
                        sua.mutate(
                          { ma: r.ma, khoiPhuc: true },
                          { onError: (e) => message.error(e instanceof Error ? e.message : String(e)) },
                        )
                      }
                    >
                      <Button size="small" type="link">
                        Mặc định
                      </Button>
                    </Popconfirm>
                  ) : null}
                </Space>
              ) : null,
          },
        ]}
      />
      <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
        % là mức tăng (+) / giảm (−) so với ngày thường. Nhóm con được ưu tiên hơn nhóm cha; "Mọi nhóm" áp cho
        nhóm không có dòng riêng. Nhiều mục trùng ngày thì nhân dồn (giới hạn ×0,3 – ×3). Lễ tết: "ngày −7 →
        −1" = 7 ngày trước ngày lễ.
      </Typography.Paragraph>
    </Card>
  )
}

function HeSoEditor({
  rows,
  onChange,
  danhMuc,
}: {
  rows: HeSoNhom[]
  onChange: (r: HeSoNhom[]) => void
  danhMuc: AiLichMuaVu['danhMuc']
}) {
  const options = [
    { value: '*', label: 'Mọi nhóm hàng' },
    ...danhMuc.map((x) => ({ value: x.maDanhMuc, label: `${x.capDo > 1 ? '— ' : ''}${x.tenDanhMuc}` })),
  ]
  return (
    <Flex vertical gap={6}>
      {rows.map((h, i) => (
        <Flex key={i} gap={6} align="center">
          <Select
            showSearch
            optionFilterProp="label"
            style={{ flex: 1, minWidth: 0 }}
            value={h.maDanhMuc}
            options={options}
            aria-label={`Nhóm hàng dòng ${i + 1}`}
            onChange={(v: string) => onChange(rows.map((x, j) => (j === i ? { ...x, maDanhMuc: v } : x)))}
          />
          <InputNumber
            style={{ width: 110 }}
            min={-90}
            max={300}
            precision={0}
            addonAfter="%"
            value={h.phanTram}
            aria-label={`Phần trăm dòng ${i + 1}`}
            onChange={(v) => onChange(rows.map((x, j) => (j === i ? { ...x, phanTram: Number(v ?? 0) } : x)))}
          />
          <Button size="small" type="text" danger onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            Xóa
          </Button>
        </Flex>
      ))}
      <Button
        size="small"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => onChange([...rows, { maDanhMuc: danhMuc[0]?.maDanhMuc ?? '*', phanTram: 10 }])}
      >
        + Thêm nhóm hàng
      </Button>
    </Flex>
  )
}

function SuaMucDrawer({
  muc,
  danhMuc,
  onClose,
}: {
  muc: MucMuaVu | null
  danhMuc: AiLichMuaVu['danhMuc']
  onClose: () => void
}) {
  const sua = useSuaMucMuaVu()
  const { message } = App.useApp()
  const [heSo, setHeSo] = useState<HeSoNhom[]>([])
  const [giaiDoan, setGiaiDoan] = useState<GiaiDoanMuaVu[]>([])
  const [key, setKey] = useState<string | null>(null)
  if (muc && key !== muc.ma) {
    setKey(muc.ma)
    setHeSo(muc.heSo ?? [])
    setGiaiDoan(muc.giaiDoan ?? [])
  }
  if (!muc && key !== null) setKey(null)
  const save = () => {
    if (!muc) return
    sua.mutate(muc.giaiDoan ? { ma: muc.ma, giaiDoan } : { ma: muc.ma, heSo }, {
      onSuccess: () => {
        message.success('Đã lưu — áp dụng từ lượt chạy AI sau')
        onClose()
      },
      onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
    })
  }
  const reset = () => {
    if (!muc) return
    setHeSo(muc.macDinh.heSo ?? [])
    setGiaiDoan(muc.macDinh.giaiDoan ?? [])
  }
  return (
    <Drawer
      open={!!muc}
      onClose={onClose}
      width={620}
      title={muc ? `Sửa hệ số: ${muc.ten}` : ''}
      extra={
        <Space>
          <Button onClick={reset}>Lấy bảng mặc định</Button>
          <Button type="primary" loading={sua.isPending} onClick={save}>
            Lưu
          </Button>
        </Space>
      }
    >
      {muc ? (
        <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
            {muc.khiNao}
            {muc.moTa ? ` — ${muc.moTa}` : ''}
          </Typography.Paragraph>
          {muc.giaiDoan ? (
            <Flex vertical gap={12}>
              {giaiDoan.map((g, i) => (
                <Card
                  key={i}
                  size="small"
                  title={
                    <Flex gap={6} align="center" wrap>
                      <Input
                        style={{ width: 180 }}
                        value={g.ten}
                        maxLength={60}
                        placeholder="Tên giai đoạn"
                        aria-label={`Tên giai đoạn ${i + 1}`}
                        onChange={(e) =>
                          setGiaiDoan(giaiDoan.map((x, j) => (j === i ? { ...x, ten: e.target.value } : x)))
                        }
                      />
                      <span style={{ fontSize: 12, fontWeight: 400 }}>từ ngày</span>
                      <InputNumber
                        style={{ width: 72 }}
                        min={-60}
                        max={60}
                        precision={0}
                        value={g.tu}
                        aria-label={`Từ ngày giai đoạn ${i + 1}`}
                        onChange={(v) =>
                          setGiaiDoan(giaiDoan.map((x, j) => (j === i ? { ...x, tu: Number(v ?? 0) } : x)))
                        }
                      />
                      <span style={{ fontSize: 12, fontWeight: 400 }}>đến</span>
                      <InputNumber
                        style={{ width: 72 }}
                        min={-60}
                        max={60}
                        precision={0}
                        value={g.den}
                        aria-label={`Đến ngày giai đoạn ${i + 1}`}
                        onChange={(v) =>
                          setGiaiDoan(giaiDoan.map((x, j) => (j === i ? { ...x, den: Number(v ?? 0) } : x)))
                        }
                      />
                    </Flex>
                  }
                  extra={
                    <Button
                      size="small"
                      type="text"
                      danger
                      onClick={() => setGiaiDoan(giaiDoan.filter((_, j) => j !== i))}
                    >
                      Xóa giai đoạn
                    </Button>
                  }
                >
                  <HeSoEditor
                    rows={g.heSo}
                    danhMuc={danhMuc}
                    onChange={(r) => setGiaiDoan(giaiDoan.map((x, j) => (j === i ? { ...x, heSo: r } : x)))}
                  />
                </Card>
              ))}
              {giaiDoan.length < 8 ? (
                <Button
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setGiaiDoan([...giaiDoan, { tu: -3, den: 0, ten: '', heSo: [] }])}
                >
                  + Thêm giai đoạn
                </Button>
              ) : null}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Ngày tính so với ngày lễ: âm = trước lễ, 0 = đúng ngày lễ.
              </Typography.Text>
            </Flex>
          ) : (
            <HeSoEditor rows={heSo} danhMuc={danhMuc} onChange={setHeSo} />
          )}
        </>
      ) : null}
    </Drawer>
  )
}
