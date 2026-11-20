import {
  ArrowLeftOutlined,
  CheckOutlined,
  ClearOutlined,
  DeleteOutlined,
  StopOutlined,
} from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Flex,
  Input,
  Radio,
  Result,
  Skeleton,
  Space,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import { type ReactNode, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  fetchAllLoHang,
  useCauHinh,
  useHuyPhieuXuatHuy,
  useLoHangList,
  usePhieuXuatHuy,
  useSavePhieuXuatHuy,
} from '../../api/hooks.ts'
import type {
  DonViHienThi,
  LoHangListItem,
  LyDoXuatHuy,
  PhieuXuatHuy,
  SanPhamListItem,
} from '../../api/types.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { lineAmount } from '../../domain/money.ts'
import { LY_DO_LABEL, qtyError } from './docRules.ts'
import { TrangThaiPhieuTag } from './TrangThaiPhieuTag.tsx'

interface Line {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: string | null
  soNgayCanhBaoHSD: number | null
  tonLo: string
  hetHan: boolean
  soLuong?: string
  giaVon?: number | null
}

const fromLot = (l: LoHangListItem, prefill: boolean): Line => ({
  maSKU: l.maSKU,
  tenSanPham: l.tenSanPham,
  donVi: l.donVi,
  maLoHang: l.maLoHang,
  hanSuDung: l.hanSuDung,
  soNgayCanhBaoHSD: l.soNgayCanhBaoHSD,
  tonLo: l.soLuongTon,
  hetHan: l.hetHan,
  soLuong: prefill ? l.soLuongTon : undefined,
  giaVon: l.giaVonBinhQuan,
})

const LY_DO_HELP: Record<LyDoXuatHuy, string> = {
  HET_HAN:
    'Chỉ nhận lô đã hết hạn. Số liệu hủy do hết hạn dùng để đánh giá đề xuất giảm giá/nhập hàng của AI.',
  HONG: 'Hàng hỏng, móp méo, hư hại — chọn đúng lô.',
  MAT: 'Hàng mất, thiếu không rõ lý do (nên kiểm kho nếu thường xuyên xảy ra).',
  KHAC: 'Bắt buộc ghi chú lý do cụ thể.',
}

function XuatHuyView({ doc }: { doc: PhieuXuatHuy }) {
  const columns: TableColumnsType<PhieuXuatHuy['chiTiet'][number]> = [
    {
      title: 'Mã hàng',
      dataIndex: 'maSKU',
      width: 105,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    { title: 'Tên hàng', dataIndex: 'tenSanPham' },
    {
      title: 'Lô',
      dataIndex: 'maLoHang',
      width: 140,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    { title: 'HSD', dataIndex: 'hanSuDung', width: 110, render: (v: string | null) => <DateText date={v} /> },
    {
      title: 'SL hủy',
      dataIndex: 'soLuongQuyDoi',
      align: 'right',
      width: 110,
      render: (v: string, r) => <QtyText value={v} unit={r.donVi.tenDonVi.toLowerCase()} />,
    },
    {
      title: 'Giá trị',
      dataIndex: 'giaTri',
      align: 'right',
      width: 130,
      render: (v: number | undefined) => (v === undefined ? '—' : <MoneyText value={v} />),
    },
  ]
  return (
    <Card>
      <Descriptions
        size="small"
        column={{ xs: 1, md: 3 }}
        style={{ marginBottom: 16 }}
        items={[
          { label: 'Trạng thái', children: <TrangThaiPhieuTag trangThai={doc.trangThai} /> },
          { label: 'Lý do', children: LY_DO_LABEL[doc.lyDo] },
          { label: 'Thời gian tạo', children: <DateText instant={doc.thoiDiemTao} /> },
          { label: 'Ngày hủy', children: <DateText date={doc.ngayNghiepVu} /> },
          ...(doc.tongGiaTri === undefined
            ? []
            : [{ label: 'Tổng giá trị hủy', children: <MoneyText value={doc.tongGiaTri} /> }]),
          { label: 'Người tạo', children: doc.nguoiTao },
          { label: 'Ghi chú', children: doc.ghiChu ?? '—', span: 3 },
        ]}
      />
      {doc.trangThai === 'HOAN_THANH' ? (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Đã trừ kho ${doc.soDong} lô; bút toán "Xuất hủy" ghi trong thẻ kho với chứng từ ${doc.maPhieuXuatHuy}.`}
        />
      ) : null}
      <Table
        rowKey="maLoHang"
        size="small"
        columns={columns}
        dataSource={doc.chiTiet}
        scroll={{ x: 800 }}
        pagination={doc.chiTiet.length > 50 ? { pageSize: 50 } : false}
      />
    </Card>
  )
}

function XuatHuyEditor({ doc }: { doc?: PhieuXuatHuy }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const cauHinh = useCauHinh()
  const { can } = usePermissions()
  const save = useSavePhieuXuatHuy()
  const cancel = useHuyPhieuXuatHuy()
  const [lyDo, setLyDo] = useState<LyDoXuatHuy>(doc?.lyDo ?? 'HET_HAN')
  const [lines, setLines] = useState<Line[]>([])
  const [loadingLines, setLoadingLines] = useState(Boolean(doc))
  const [ghiChu, setGhiChu] = useState(doc?.ghiChu ?? '')
  const [dirty, setDirty] = useState(false)
  const [adding, setAdding] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  useUnsavedGuard(dirty && !save.isPending)
  const expiredSummary = useLoHangList({ hanDung: 'HET_HAN', conTon: true, pageSize: 1, currentItem: 0 })

  useEffect(() => {
    if (!doc) return
    let alive = true
    const skus = [...new Set(doc.chiTiet.map((l) => l.maSKU))]
    void (async () => {
      const lots: LoHangListItem[] = []
      for (let i = 0; i < skus.length; i += 100)
        lots.push(...(await fetchAllLoHang({ maSKU: skus.slice(i, i + 100).join(',') })))
      if (!alive) return
      const byLot = new Map(lots.map((l) => [l.maLoHang, l]))
      setLines(
        doc.chiTiet.flatMap((l) => {
          const lot = byLot.get(l.maLoHang)
          return lot ? [{ ...fromLot(lot, false), soLuong: l.soLuongQuyDoi }] : []
        }),
      )
    })().finally(() => alive && setLoadingLines(false))
    return () => {
      alive = false
    }
  }, [doc])

  const addLots = (lots: LoHangListItem[], prefill: boolean) => {
    const existing = new Set(lines.map((l) => l.maLoHang))
    const fresh = lots.filter((l) => !existing.has(l.maLoHang)).map((l) => fromLot(l, prefill))
    if (fresh.length) {
      setLines((prev) => [...prev, ...fresh])
      setDirty(true)
    }
    return fresh.length
  }

  const addProduct = async (sp: SanPhamListItem) => {
    setAdding(true)
    try {
      const lots = await fetchAllLoHang({
        maSKU: sp.maSKU,
        conTon: true,
        hanDung: lyDo === 'HET_HAN' ? 'HET_HAN' : undefined,
      })
      if (!lots.length) {
        message.warning(
          lyDo === 'HET_HAN'
            ? `${sp.tenSanPham}: không có lô hết hạn nào còn tồn`
            : `${sp.tenSanPham}: không còn tồn kho`,
        )
        return
      }
      if (!addLots(lots, lyDo === 'HET_HAN')) message.info(`${sp.tenSanPham} đã có trong phiếu`)
    } finally {
      setAdding(false)
    }
  }

  const addAllExpired = async () => {
    setAdding(true)
    try {
      const n = addLots(await fetchAllLoHang({ hanDung: 'HET_HAN', conTon: true }), true)
      message.success(`Đã thêm ${n} lô hết hạn (số lượng hủy = toàn bộ tồn lô)`)
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e))
    } finally {
      setAdding(false)
    }
  }

  const changeReason = (next: LyDoXuatHuy) => {
    setLyDo(next)
    setDirty(true)
    setServerErrors({})
  }

  const lineError = (l: Line): string | null => {
    if (serverErrors[l.maLoHang]) return serverErrors[l.maLoHang] ?? null
    if (lyDo === 'HET_HAN' && !l.hetHan) return 'Lô chưa hết hạn — chọn lý do khác'
    return qtyError(l.soLuong, l.donVi, { allowZero: false, max: l.tonLo, maxLabel: 'Lô chỉ còn' })
  }
  const issues = lines.filter(lineError)
  const total = lines.reduce(
    (s, l) => (lineError(l) || l.giaVon == null ? s : s + lineAmount(l.soLuong as string, l.giaVon)),
    0,
  )
  const ghiChuMissing = lyDo === 'KHAC' && !ghiChu.trim()

  const submit = async (hoanThanh: boolean) => {
    if (!lines.length) return message.warning('Phiếu chưa có dòng nào')
    if (issues.length) return message.error(`Còn ${issues.length} dòng chưa hợp lệ`)
    if (ghiChuMissing) return message.error('Lý do "Khác" cần ghi chú cụ thể')
    const run = async () => {
      try {
        const saved = await save.mutateAsync({
          ma: doc?.maPhieuXuatHuy,
          body: {
            lyDo,
            chiTiet: lines.map((l) => ({
              maSKU: l.maSKU,
              maLoHang: l.maLoHang,
              soLuongQuyDoi: l.soLuong as string,
            })),
            ghiChu: ghiChu.trim() || null,
            hoanThanh,
          },
        })
        flushSync(() => setDirty(false))
        message.success(
          hoanThanh
            ? `Đã xuất hủy — phiếu ${saved.maPhieuXuatHuy}`
            : `Đã lưu phiếu tạm ${saved.maPhieuXuatHuy}`,
        )
        navigate(`/hang-hoa/xuat-huy/${saved.maPhieuXuatHuy}`, { replace: true })
      } catch (e) {
        if (e instanceof ApiError && Object.keys(e.fieldErrors).length) {
          const byLot: Record<string, string> = {}
          for (const [path, msg] of Object.entries(e.fieldErrors)) {
            const lot = lines[Number(/^chiTiet\.(\d+)\./.exec(path)?.[1])]?.maLoHang
            if (lot) byLot[lot] = msg
          }
          setServerErrors(byLot)
        }
        message.error(e instanceof Error ? e.message : String(e))
      }
    }
    if (!hoanThanh) return run()
    modal.confirm({
      title: 'Hoàn thành xuất hủy?',
      content: (
        <span>
          Trừ kho {lines.length} lô ({LY_DO_LABEL[lyDo].toLowerCase()})
          {can('GIA_VON_XEM') ? <>, tổng giá trị {<MoneyText value={total} />}</> : null}. Tồn kho và thẻ kho
          cập nhật ngay, không hoàn tác được.
        </span>
      ),
      okText: 'Xuất hủy',
      okButtonProps: { danger: true },
      cancelText: 'Xem lại',
      onOk: run,
    })
  }

  const cancelDoc = () => {
    if (!doc) return
    modal.confirm({
      title: `Hủy phiếu ${doc.maPhieuXuatHuy}?`,
      content: 'Phiếu tạm bị hủy sẽ không còn sửa được. Tồn kho không thay đổi.',
      okText: 'Hủy phiếu',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: async () => {
        await cancel.mutateAsync(doc.maPhieuXuatHuy)
        setDirty(false)
        message.success(`Đã hủy phiếu ${doc.maPhieuXuatHuy}`)
      },
    })
  }

  const rules = cauHinh.data
    ? {
        soNgayCanhBaoHetHan: cauHinh.data.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: cauHinh.data.tonKho.soNgayNgungBanTruocHSD,
      }
    : undefined
  const columns: TableColumnsType<Line> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <div>
          <Typography.Text>{l.tenSanPham}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            <span className="rs-mono">{l.maSKU}</span> · {l.donVi.tenDonVi}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Lô / HSD',
      width: 210,
      render: (_: unknown, l) => (
        <div>
          <span className="rs-mono">{l.maLoHang}</span>
          <div>
            {rules && l.hanSuDung ? (
              <Space size={6}>
                <ExpiryTag
                  status={expiryStatus(l.hanSuDung, today, expiryRulesForSku(rules, l.soNgayCanhBaoHSD))}
                  hsd={l.hanSuDung}
                  today={today}
                />
                <DateText date={l.hanSuDung} />
              </Space>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Không theo dõi HSD
              </Typography.Text>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Tồn lô',
      dataIndex: 'tonLo',
      align: 'right',
      width: 90,
      render: (v: string) => <QtyText value={v} />,
    },
    {
      title: 'SL hủy',
      width: 160,
      render: (_: unknown, l) => {
        const err = lineError(l)
        const show = err && (l.soLuong !== undefined || serverErrors[l.maLoHang] || err.startsWith('Lô chưa'))
        return (
          <div>
            <QtyInput
              size="small"
              value={l.soLuong ?? null}
              onChange={(v) => {
                setLines((prev) =>
                  prev.map((x) => (x.maLoHang === l.maLoHang ? { ...x, soLuong: v ?? undefined } : x)),
                )
                setServerErrors((prev) => {
                  const { [l.maLoHang]: _r, ...rest } = prev
                  void _r
                  return rest
                })
                setDirty(true)
              }}
              status={show ? 'error' : undefined}
              placeholder="Số lượng"
              aria-label={`Số lượng hủy lô ${l.maLoHang}`}
            />
            {show ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {err}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị',
            width: 125,
            align: 'right' as const,
            render: (_: unknown, l: Line) =>
              lineError(l) || l.giaVon == null ? (
                '—'
              ) : (
                <MoneyText value={lineAmount(l.soLuong as string, l.giaVon)} />
              ),
          },
        ]
      : []),
    {
      title: '',
      width: 48,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Bỏ lô ${l.maLoHang}`}
          onClick={() => {
            setLines((prev) => prev.filter((x) => x.maLoHang !== l.maLoHang))
            setDirty(true)
          }}
        />
      ),
    },
  ]

  const expiredCount = expiredSummary.data?.meta.total

  return (
    <div className="rs-doc-layout">
      <Card>
        <Flex vertical gap={12}>
          <div>
            <Typography.Text strong style={{ marginRight: 12 }}>
              Lý do xuất hủy
            </Typography.Text>
            <Radio.Group
              value={lyDo}
              onChange={(e) => changeReason(e.target.value as LyDoXuatHuy)}
              optionType="button"
              buttonStyle="solid"
              aria-label="Lý do xuất hủy"
              options={(Object.keys(LY_DO_LABEL) as LyDoXuatHuy[]).map((k) => ({
                value: k,
                label: LY_DO_LABEL[k],
              }))}
            />
            <Typography.Text type="secondary" style={{ display: 'block', marginTop: 6, fontSize: 13 }}>
              {LY_DO_HELP[lyDo]}
            </Typography.Text>
          </div>
          <Flex gap={8} wrap>
            <div style={{ flex: 1, minWidth: 280 }}>
              <SanPhamPicker
                onPick={(sp) => void addProduct(sp)}
                placeholder={
                  lyDo === 'HET_HAN'
                    ? 'Thêm lô hết hạn của một hàng: gõ tên, mã hoặc quét mã vạch'
                    : undefined
                }
              />
            </div>
            {lyDo === 'HET_HAN' ? (
              <Button onClick={() => void addAllExpired()} loading={adding} disabled={!expiredCount}>
                Thêm tất cả lô hết hạn{expiredCount !== undefined ? ` (${expiredCount})` : ''}
              </Button>
            ) : null}
            <Button
              icon={<ClearOutlined />}
              disabled={!lines.length}
              onClick={() => (setLines([]), setDirty(true))}
            >
              Xóa hết dòng
            </Button>
          </Flex>
          <Table<Line>
            rowKey="maLoHang"
            size="small"
            columns={columns}
            dataSource={lines}
            loading={loadingLines || adding}
            tableLayout="fixed"
            scroll={{ x: 850 }}
            pagination={lines.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
            locale={{
              emptyText: loadingLines ? (
                ' '
              ) : (
                <EmptyState title="Chưa có lô nào trong phiếu — tìm hàng hoặc thêm tất cả lô hết hạn." />
              ),
            }}
          />
        </Flex>
      </Card>

      <Card
        title={doc ? `Phiếu ${doc.maPhieuXuatHuy}` : 'Phiếu xuất hủy mới'}
        extra={doc ? <TrangThaiPhieuTag trangThai={doc.trangThai} /> : null}
        className="rs-doc-summary"
      >
        <Flex vertical gap={12}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Lý do', children: LY_DO_LABEL[lyDo] },
              { label: 'Số lô', children: lines.length },
              ...(can('GIA_VON_XEM')
                ? [{ label: 'Tổng giá trị hủy', children: <MoneyText value={total} /> }]
                : []),
              {
                label: 'Dòng chưa hợp lệ',
                children: issues.length ? (
                  <Typography.Text type="danger">{issues.length}</Typography.Text>
                ) : (
                  0
                ),
              },
            ]}
          />
          <div>
            <Input.TextArea
              value={ghiChu}
              onChange={(e) => (setGhiChu(e.target.value), setDirty(true))}
              placeholder={lyDo === 'KHAC' ? 'Bắt buộc: ghi rõ lý do' : 'Ghi chú (tùy chọn)'}
              rows={3}
              maxLength={500}
              status={ghiChuMissing && lines.length ? 'error' : undefined}
              aria-label="Ghi chú phiếu xuất hủy"
            />
          </div>
          <Button
            icon={<CheckOutlined />}
            onClick={() => void submit(false)}
            loading={save.isPending}
            disabled={!lines.length}
          >
            Lưu tạm
          </Button>
          <CtaButton onClick={() => void submit(true)} loading={save.isPending} disabled={!lines.length}>
            Hoàn thành — trừ kho
          </CtaButton>
          {doc ? (
            <Button danger icon={<StopOutlined />} onClick={cancelDoc} loading={cancel.isPending}>
              Hủy phiếu
            </Button>
          ) : null}
        </Flex>
      </Card>
    </div>
  )
}

/** /hang-hoa/xuat-huy/tao-moi và /hang-hoa/xuat-huy/:ma */
export function XuatHuyEditorPage() {
  const { ma } = useParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = usePhieuXuatHuy(isNew ? undefined : ma)
  const navigate = useNavigate()
  let body: ReactNode
  if (isNew) body = <XuatHuyEditor />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError) {
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy phiếu xuất hủy" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  } else
    body =
      q.data.trangThai === 'PHIEU_TAM' ? (
        <XuatHuyEditor key={q.data.maPhieuXuatHuy} doc={q.data} />
      ) : (
        <XuatHuyView doc={q.data} />
      )

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/hang-hoa/xuat-huy">Xuất hủy</Link> },
          { title: isNew ? 'Tạo phiếu' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/hang-hoa/xuat-huy')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Tạo phiếu xuất hủy' : `Phiếu xuất hủy ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}
