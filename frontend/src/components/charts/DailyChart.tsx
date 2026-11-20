import { Flex, Segmented, Table, Typography } from 'antd'
import { type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BRAND } from '../../app/brand.ts'
import { type LocalDate, formatLocalDate } from '../../domain/date.ts'
import { niceTicks } from './chartScale.ts'

/**
 * Biểu đồ theo ngày (SVG tự vẽ, không thêm thư viện) — theo skill dataviz:
 * cột ≤ 24px bo 4px ở đầu, khe 2px; đường 2px, điểm r=4 có viền nền 2px; lưới 1px nhạt; một trục y;
 * chú giải luôn có khi ≥ 2 nhóm; nhóm "mô phỏng" có vân chéo (mã hóa phụ, không chỉ dựa vào màu);
 * tooltip khi rê chuột / focus bàn phím; luôn có chế độ xem dạng bảng.
 */
export interface DailyPoint {
  ngay: LocalDate
  value: number
  /** Khóa nhóm (màu + chú giải). */
  group: string
}
export interface DailyGroup {
  key: string
  label: string
  color: string
  /** Vân chéo 45° — dùng cho số liệu mô phỏng. */
  textured?: boolean
}

const HEIGHT = 240
const PAD = { top: 12, right: 12, bottom: 28, left: 60 }

const ddmm = (d: LocalDate) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

function columnPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export function DailyChart({
  title,
  points,
  groups,
  kind,
  formatValue,
  formatTick = (v) => v.toLocaleString('vi-VN'),
  valueLabel,
  footer,
}: {
  /** Tên biểu đồ — nhãn cho trình đọc màn hình & tiêu đề bảng. */
  title: string
  points: DailyPoint[]
  groups: DailyGroup[]
  kind: 'column' | 'line'
  formatValue: (v: number) => string
  formatTick?: (v: number) => string
  valueLabel: string
  footer?: ReactNode
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [width, setWidth] = useState(640)
  const [hover, setHover] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      if (el.clientWidth > 0) setWidth(el.clientWidth)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [view])

  const groupOf = useMemo(() => new Map(groups.map((g) => [g.key, g])), [groups])
  const dates = useMemo(() => [...new Set(points.map((p) => p.ngay))].sort(), [points])
  const innerW = Math.max(120, width - PAD.left - PAD.right)
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const ticks = niceTicks(Math.max(0, ...points.map((p) => p.value)))
  const yMax = ticks.at(-1) ?? 1
  const band = innerW / Math.max(1, dates.length)
  const xCenter = (i: number) => PAD.left + band * i + band / 2
  const y = (v: number) => PAD.top + innerH - (v / yMax) * innerH
  const labelEvery = Math.max(1, Math.ceil(dates.length / Math.max(1, Math.floor(innerW / 48))))
  const byDate = useMemo(() => {
    const m = new Map<string, DailyPoint[]>()
    for (const p of points) m.set(p.ngay, [...(m.get(p.ngay) ?? []), p])
    return m
  }, [points])
  const hoverDate = hover === null ? undefined : dates[hover]
  const hoverPoints = hoverDate ? (byDate.get(hoverDate) ?? []) : []

  const legend = (
    <Flex gap={16} wrap align="center" role="list" aria-label={`Chú giải ${title}`}>
      {groups.map((g) => (
        <Flex key={g.key} gap={6} align="center" role="listitem">
          <svg width={kind === 'line' ? 18 : 12} height={12} aria-hidden>
            {kind === 'line' ? (
              <line x1={1} y1={6} x2={17} y2={6} stroke={g.color} strokeWidth={2} strokeLinecap="round" />
            ) : (
              <rect
                width={12}
                height={12}
                rx={2}
                fill={g.textured ? `url(#${uid}-hatch-${g.key})` : g.color}
              />
            )}
          </svg>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {g.label}
          </Typography.Text>
        </Flex>
      ))}
    </Flex>
  )

  const defs = (
    <defs>
      {groups
        .filter((g) => g.textured)
        .map((g) => (
          <pattern
            key={g.key}
            id={`${uid}-hatch-${g.key}`}
            patternUnits="userSpaceOnUse"
            width={6}
            height={6}
            patternTransform="rotate(45)"
          >
            <rect width={6} height={6} fill={g.color} />
            <line x1={0} y1={0} x2={0} y2={6} stroke={BRAND.surface} strokeWidth={2.2} opacity={0.55} />
          </pattern>
        ))}
    </defs>
  )

  const lineSeries = groups.map((g) => {
    const pts = dates.flatMap((d, i) =>
      (byDate.get(d) ?? []).filter((p) => p.group === g.key).map((p) => ({ i, p })),
    )
    return { g, pts }
  })

  return (
    <Flex vertical gap={8}>
      <Flex justify="space-between" align="center" wrap gap={8}>
        {legend}
        <Segmented
          size="small"
          value={view}
          onChange={(v) => setView(v as 'chart' | 'table')}
          options={[
            { value: 'chart', label: 'Biểu đồ' },
            { value: 'table', label: 'Bảng' },
          ]}
          aria-label={`Cách xem ${title}`}
        />
      </Flex>
      {view === 'table' ? (
        <Table
          size="small"
          rowKey={(r) => `${r.ngay}-${r.group}`}
          pagination={false}
          scroll={{ y: 260 }}
          dataSource={points}
          aria-label={title}
          columns={[
            { title: 'Ngày', dataIndex: 'ngay', render: (d: LocalDate) => formatLocalDate(d) },
            { title: 'Loại', dataIndex: 'group', render: (k: string) => groupOf.get(k)?.label ?? k },
            {
              title: valueLabel,
              dataIndex: 'value',
              align: 'right',
              render: (v: number) => <span className="rs-num">{formatValue(v)}</span>,
            },
          ]}
        />
      ) : (
        <div ref={ref} style={{ position: 'relative', width: '100%' }}>
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${title}: ${dates.length} ngày, từ ${dates[0] ? formatLocalDate(dates[0]) : ''} đến ${dates.at(-1) ? formatLocalDate(dates.at(-1) as string) : ''}. Xem chế độ Bảng để đọc từng số.`}
            style={{ display: 'block', overflow: 'visible' }}
            onMouseLeave={() => setHover(null)}
          >
            {defs}
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + innerW}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={BRAND.chartGrid}
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={11}
                  fill={BRAND.textSecondary}
                >
                  {formatTick(t)}
                </text>
              </g>
            ))}
            {dates.map((d, i) =>
              (i % labelEvery === 0 && dates.length - 1 - i >= labelEvery) || i === dates.length - 1 ? (
                <text
                  key={d}
                  x={xCenter(i)}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  fontSize={11}
                  fill={BRAND.textSecondary}
                >
                  {ddmm(d)}
                </text>
              ) : null,
            )}
            {hover !== null && kind === 'line' ? (
              <line
                x1={xCenter(hover)}
                x2={xCenter(hover)}
                y1={PAD.top}
                y2={PAD.top + innerH}
                stroke={BRAND.border}
                strokeWidth={1}
              />
            ) : null}
            {kind === 'column'
              ? dates.map((d, i) => {
                  const p = byDate.get(d)?.[0]
                  if (!p) return null
                  const g = groupOf.get(p.group)
                  const w = Math.max(2, Math.min(24, band - 2))
                  // Giá trị > 0 luôn cao ≥ 2px để không lẫn với ngày không có số liệu (số chính xác ở tooltip/bảng)
                  const top = p.value > 0 ? Math.min(y(p.value), PAD.top + innerH - 2) : y(p.value)
                  return (
                    <path
                      key={d}
                      d={columnPath(xCenter(i) - w / 2, top, w, PAD.top + innerH - top)}
                      fill={g?.textured ? `url(#${uid}-hatch-${g.key})` : (g?.color ?? BRAND.green)}
                      opacity={hover === null || hover === i ? 1 : 0.55}
                    />
                  )
                })
              : lineSeries.map(({ g, pts }) => (
                  <g key={g.key}>
                    <polyline
                      points={pts.map(({ i, p }) => `${xCenter(i)},${y(p.value)}`).join(' ')}
                      fill="none"
                      stroke={g.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {pts.length > 0 ? (
                      <circle
                        cx={xCenter(pts[pts.length - 1]?.i ?? 0)}
                        cy={y(pts[pts.length - 1]?.p.value ?? 0)}
                        r={4}
                        fill={g.color}
                        stroke={BRAND.surface}
                        strokeWidth={2}
                      />
                    ) : null}
                    {hover !== null
                      ? pts
                          .filter(({ i }) => i === hover)
                          .map(({ i, p }) => (
                            <circle
                              key={i}
                              cx={xCenter(i)}
                              cy={y(p.value)}
                              r={4}
                              fill={g.color}
                              stroke={BRAND.surface}
                              strokeWidth={2}
                            />
                          ))
                      : null}
                  </g>
                ))}
            {/* Vùng bắt chuột/bàn phím: cả dải ngày, lớn hơn dấu */}
            {dates.map((d, i) => (
              <rect
                key={d}
                x={PAD.left + band * i}
                y={PAD.top}
                width={band}
                height={innerH}
                fill="transparent"
                tabIndex={-1}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
              />
            ))}
          </svg>
          {hoverDate && hoverPoints.length ? (
            <div
              role="tooltip"
              style={{
                position: 'absolute',
                top: 4,
                left: Math.min(Math.max(0, xCenter(hover ?? 0) + 12), Math.max(0, width - 200)),
                background: BRAND.surface,
                border: `1px solid ${BRAND.borderSecondary}`,
                borderRadius: 8,
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                padding: '8px 10px',
                pointerEvents: 'none',
                minWidth: 160,
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{formatLocalDate(hoverDate)}</div>
              {hoverPoints.map((p) => {
                const g = groupOf.get(p.group)
                return (
                  <Flex key={p.group} justify="space-between" gap={12} align="center">
                    <Flex gap={6} align="center">
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 2,
                          background: g?.color,
                          display: 'inline-block',
                        }}
                      />
                      <span style={{ color: BRAND.textSecondary }}>{g?.label}</span>
                    </Flex>
                    <span className="rs-num" style={{ color: BRAND.text }}>
                      {formatValue(p.value)}
                    </span>
                  </Flex>
                )
              })}
            </div>
          ) : null}
        </div>
      )}
      {footer}
    </Flex>
  )
}
