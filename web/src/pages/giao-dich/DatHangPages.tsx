/**
 * Giao dịch › Đặt hàng (DMC-26, chủ dự án chốt 19/11/2026): khách đặt trước — giữ hàng ngay, giá chốt lúc đặt, có thể
 * nhận cọc; khách đến lấy ở Bán hàng (POS) › "Lấy đơn đặt"; hủy thì hoàn cọc (quản lý có thể giữ cọc, có lý do).
 * Quá giờ hẹn chỉ nhắc, không tự hủy.
 */
import { DeleteOutlined, PlusOutlined, ShoppingCartOutlined, UserOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Descriptions,
  Drawer,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useCaHienTai, useCreateDatHang, useDatHang, useDatHangList, useHuyDatHang } from '../../api/hooks.ts'
import type {
  DatHang,
  DatHangTomTat,
  PhuongThucThanhToan,
  SanPhamListItem,
  TrangThaiDatHang,
  XuLyCoc,
} from '../../api/types.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { isDecimalString, isPositiveDecimal } from '../../domain/decimal.ts'
import { lineAmount } from '../../domain/money.ts'
import { PosCustomerModal } from '../pos/PosCustomer.tsx'
import { type PosCustomer, type PosUnit, unitsOf } from '../pos/posStore.ts'

const TRANG_THAI = ['DA_XAC_NHAN', 'HOAN_THANH', 'DA_HUY'] as const

export function TrangThaiDatHangTag({
  trangThai,
  quaHen,
}: {
  trangThai: TrangThaiDatHang
  quaHen?: boolean
}) {
  if (trangThai === 'HOAN_THANH') return <BrandTag tone="green">Đã lấy hàng</BrandTag>
  if (trangThai === 'DA_HUY') return <BrandTag tone="neutral">Đã hủy</BrandTag>
  return quaHen ? (
    <BrandTag tone="red">Quá hẹn — đang giữ</BrandTag>
  ) : (
    <BrandTag tone="orange">Đang giữ hàng</BrandTag>
  )
}

// ================================================================ Chi tiết + hủy

function HuyDatHangModal({ doc, open, onClose }: { doc: DatHang; open: boolean; onClose: () => void }) {
  const { message } = App.useApp()
  const { can } = usePermissions()
  const huy = useHuyDatHang()
  const [lyDo, setLyDo] = useState('')
  const [xuLyCoc, setXuLyCoc] = useState<XuLyCoc>('HOAN_COC')
  const submit = async () => {
    try {
      await huy.mutateAsync({ ma: doc.maDatHang, lyDo, xuLyCoc })
      message.success(`Đã hủy đơn ${doc.maDatHang}, trả hàng đang giữ về bán được`)
      onClose()
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : String(e))
    }
  }
  return (
    <Modal
      open={open}
      title={`Hủy đơn đặt ${doc.maDatHang}`}
      onCancel={onClose}
      onOk={() => void submit()}
      okText="Hủy đơn"
      okButtonProps={{ danger: true, disabled: lyDo.trim().length < 2, loading: huy.isPending }}
      cancelText="Đóng"
      destroyOnHidden
    >
      <Form layout="vertical">
        <Form.Item label="Lý do hủy" required>
          <Input
            value={lyDo}
            onChange={(e) => setLyDo(e.target.value)}
            maxLength={200}
            placeholder="VD: khách đổi ý, khách không đến lấy"
            aria-label="Lý do hủy"
            autoFocus
          />
        </Form.Item>
        {doc.tienCoc > 0 ? (
          <Form.Item
            label={
              <span>
                Tiền cọc <MoneyText value={doc.tienCoc} />
              </span>
            }
          >
            <Radio.Group value={xuLyCoc} onChange={(e) => setXuLyCoc(e.target.value as XuLyCoc)}>
              <Space direction="vertical">
                <Radio value="HOAN_COC">
                  Hoàn cọc cho khách ({PHUONG_THUC_LABEL[doc.phuongThucCoc ?? 'TIEN_MAT']}) — lập phiếu chi
                </Radio>
                <Radio value="GIU_COC" disabled={!can('HOA_DON_HUY')}>
                  Giữ cọc (khách bỏ đơn){can('HOA_DON_HUY') ? '' : ' — cần quản lý'}
                </Radio>
              </Space>
            </Radio.Group>
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  )
}

function DatHangDrawer({ ma, onClose }: { ma: string | undefined; onClose: () => void }) {
  const q = useDatHang(ma)
  const [huy, setHuy] = useState(false)
  const d = q.data
  return (
    <Drawer open={!!ma} onClose={onClose} width={720} title={ma ? `Đơn đặt ${ma}` : ''} destroyOnHidden>
      {q.isError ? (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? null : (
        <Flex vertical gap={16}>
          {d.trangThai === 'DA_XAC_NHAN' ? (
            <Alert
              type={d.quaHen ? 'warning' : 'info'}
              showIcon
              message={
                d.quaHen
                  ? 'Đã quá giờ hẹn — hàng vẫn đang giữ. Gọi khách, hoặc hủy đơn để trả hàng về bán.'
                  : 'Khách đến lấy: Bán hàng (POS) › "Lấy đơn đặt" — thu phần còn lại.'
              }
            />
          ) : null}
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label="Khách hàng">
              {d.tenKhachHang}
              {d.soDienThoai ? ` · ${d.soDienThoai}` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <TrangThaiDatHangTag trangThai={d.trangThai} quaHen={d.quaHen} />
            </Descriptions.Item>
            <Descriptions.Item label="Hẹn lấy">
              <DateText instant={d.ngayHenGiao} />
            </Descriptions.Item>
            <Descriptions.Item label="Tạo lúc">
              <DateText instant={d.thoiDiemTao} /> · {d.tenNguoiTao}
            </Descriptions.Item>
            <Descriptions.Item label="Tổng tiền">
              <MoneyText value={d.tongTien} />
            </Descriptions.Item>
            <Descriptions.Item label="Đã cọc">
              <MoneyText value={d.tienCoc} />
              {d.phuongThucCoc ? ` (${PHUONG_THUC_LABEL[d.phuongThucCoc]})` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="Còn phải trả">
              <strong>
                <MoneyText value={d.conLai} />
              </strong>
            </Descriptions.Item>
            <Descriptions.Item label="Hóa đơn">
              {d.maHoaDon ? (
                <Link to={`/giao-dich/hoa-don?ma=${d.maHoaDon}`} className="rs-mono">
                  {d.maHoaDon}
                </Link>
              ) : (
                '—'
              )}
            </Descriptions.Item>
            {d.ghiChu ? (
              <Descriptions.Item label="Ghi chú" span={2}>
                {d.ghiChu}
              </Descriptions.Item>
            ) : null}
            {d.trangThai === 'DA_HUY' ? (
              <Descriptions.Item label="Hủy" span={2}>
                <DateText instant={d.thoiDiemHuy} /> · {d.tenNguoiHuy} · {d.lyDoHuy}
                {d.xuLyCoc ? ` · ${d.xuLyCoc === 'HOAN_COC' ? 'đã hoàn cọc' : 'giữ cọc'}` : ''}
              </Descriptions.Item>
            ) : null}
          </Descriptions>
          <Table
            size="small"
            rowKey="dong"
            pagination={false}
            dataSource={d.chiTiet}
            columns={[
              { title: '#', dataIndex: 'dong', width: 40 },
              { title: 'Hàng hóa', dataIndex: 'tenSanPham' },
              {
                title: 'Số lượng',
                width: 130,
                align: 'right',
                render: (_: unknown, r) => <QtyText value={r.soLuong} unit={r.tenDonVi} />,
              },
              {
                title: 'Đơn giá',
                dataIndex: 'donGia',
                width: 110,
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
              {
                title: 'Thành tiền',
                dataIndex: 'thanhTien',
                width: 120,
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
            ]}
          />
          {d.phieuCoc.length ? (
            <Typography.Text type="secondary">
              Phiếu cọc:{' '}
              {d.phieuCoc
                .map(
                  (p) =>
                    `${p.maPhieu} (${p.loaiPhieu === 'THU' ? 'thu' : 'hoàn'} ${p.soTien.toLocaleString('vi-VN')} ₫)`,
                )
                .join(' · ')}
            </Typography.Text>
          ) : null}
          {d.trangThai === 'DA_XAC_NHAN' ? (
            <Flex justify="flex-end">
              <Button danger icon={<DeleteOutlined />} onClick={() => setHuy(true)}>
                Hủy đơn
              </Button>
            </Flex>
          ) : null}
          <HuyDatHangModal doc={d} open={huy} onClose={() => setHuy(false)} />
        </Flex>
      )}
    </Drawer>
  )
}

// ================================================================ Danh sách

export function DatHangListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const quaHen = params.get('quaHen') === '1'
  const q = params.get('q')?.trim() || undefined
  const ma = params.get('ma') || undefined
  const list = useDatHangList({ pageSize: 20, currentItem: (page - 1) * 20, trangThai, q, quaHen })
  const th = list.data?.meta.tongHop
  const columns: TableColumnsType<DatHangTomTat> = [
    {
      title: 'Mã đơn',
      dataIndex: 'maDatHang',
      width: 100,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Khách hàng',
      ellipsis: true,
      render: (_: unknown, r) => (
        <span>
          {r.tenKhachHang}
          {r.soDienThoai ? <Typography.Text type="secondary"> · {r.soDienThoai}</Typography.Text> : null}
        </span>
      ),
    },
    {
      title: 'Hẹn lấy',
      dataIndex: 'ngayHenGiao',
      width: 150,
      render: (v: string | null) => <DateText instant={v} />,
    },
    {
      title: 'Tổng',
      dataIndex: 'tongTien',
      width: 110,
      align: 'right',
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Đã cọc',
      dataIndex: 'tienCoc',
      width: 100,
      align: 'right',
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Còn lại',
      dataIndex: 'conLai',
      width: 110,
      align: 'right',
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Trạng thái',
      width: 170,
      render: (_: unknown, r) => <TrangThaiDatHangTag trangThai={r.trangThai} quaHen={r.quaHen} />,
    },
  ]
  return (
    <ListPageLayout
      title="Đặt hàng"
      storageKey="dat-hang"
      filters={
        <>
          <FilterSection title="Trạng thái">
            <Radio.Group
              aria-label="Lọc trạng thái đơn đặt"
              value={trangThai ?? ''}
              onChange={(e) => patch({ trangThai: (e.target.value as string) || undefined, page: undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'DA_XAC_NHAN', label: 'Đang giữ hàng' },
                { value: 'HOAN_THANH', label: 'Đã lấy hàng' },
                { value: 'DA_HUY', label: 'Đã hủy' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Nhắc việc">
            <Checkbox
              checked={quaHen}
              onChange={(e) => patch({ quaHen: e.target.checked ? '1' : undefined, page: undefined })}
            >
              Chỉ đơn quá giờ hẹn
            </Checkbox>
          </FilterSection>
        </>
      }
      toolbar={
        <>
          {th ? (
            <Typography.Text type="secondary" aria-label="Tổng hợp đơn đặt">
              Đang giữ {th.dangGiu} · đến hẹn hôm nay {th.denHanHomNay} ·{' '}
              <Typography.Text type={th.quaHen ? 'danger' : 'secondary'}>quá hẹn {th.quaHen}</Typography.Text>
            </Typography.Text>
          ) : null}
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Mã đơn, tên hoặc SĐT khách"
            aria-label="Tìm đơn đặt"
            style={{ width: 240 }}
            onSearch={(v) => patch({ q: v.trim() || undefined, page: undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/giao-dich/dat-hang/tao-moi')}
          >
            Tạo đơn đặt
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<DatHangTomTat>
          className="rs-clickable-rows"
          rowKey="maDatHang"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 900 }}
          onRow={(r) => ({ onClick: () => patch({ ma: r.maDatHang }) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState
                title="Chưa có đơn đặt nào."
                action={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => navigate('/giao-dich/dat-hang/tao-moi')}
                  >
                    Tạo đơn đặt
                  </Button>
                }
              />
            ),
          }}
        />
      )}
      <DatHangDrawer ma={ma} onClose={() => patch({ ma: undefined })} />
    </ListPageLayout>
  )
}

// ================================================================ Tạo đơn

interface Dong {
  key: string
  sp: SanPhamListItem
  units: PosUnit[]
  maDonVi: string
  soLuong: string
  giamGiaDong: number
}

const PT_OPTIONS: PhuongThucThanhToan[] = ['TIEN_MAT', 'CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU']

export function DatHangCreatePage() {
  const navigate = useNavigate()
  const { message } = App.useApp()
  const { can } = usePermissions()
  const create = useCreateDatHang()
  const ca = useCaHienTai()
  const [khach, setKhach] = useState<PosCustomer | null>(null)
  const [chonKhach, setChonKhach] = useState(false)
  const [lines, setLines] = useState<Dong[]>([])
  const [hen, setHen] = useState<Dayjs | null>(null)
  const [tienCoc, setTienCoc] = useState(0)
  const [pt, setPt] = useState<PhuongThucThanhToan>('TIEN_MAT')
  const [maGd, setMaGd] = useState('')
  const [ghiChu, setGhiChu] = useState('')
  const [key] = useState(() => crypto.randomUUID())

  const add = (sp: SanPhamListItem) =>
    setLines((ls) => {
      const same = ls.find((l) => l.sp.maSKU === sp.maSKU && l.maDonVi === sp.maDonVi)
      if (same) return ls.map((l) => (l === same ? { ...l, soLuong: String(Number(l.soLuong) + 1) } : l))
      return [
        ...ls,
        {
          key: crypto.randomUUID(),
          sp,
          units: unitsOf(sp),
          maDonVi: sp.maDonVi,
          soLuong: '1',
          giamGiaDong: 0,
        },
      ]
    })
  const update = (k: string, p: Partial<Dong>) =>
    setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)))
  const giaOf = (l: Dong) => l.units.find((u) => u.maDonVi === l.maDonVi)?.giaBan ?? l.sp.giaBan
  const qtyOk = (l: Dong) => isDecimalString(l.soLuong) && isPositiveDecimal(l.soLuong)
  const thanhTien = (l: Dong) => (qtyOk(l) ? lineAmount(l.soLuong, giaOf(l)) - l.giamGiaDong : 0)
  const tong = lines.reduce((s, l) => s + thanhTien(l), 0)
  const canSave = !!khach && lines.length > 0 && lines.every(qtyOk) && tienCoc <= tong
  const canMoCa = tienCoc === 0 || !!ca.data

  const save = async () => {
    if (!khach) return
    try {
      const d = await create.mutateAsync({
        idempotencyKey: key,
        maKhachHang: khach.maKhachHang,
        chiTiet: lines.map((l) => ({
          maSKU: l.sp.maSKU,
          maDonVi: l.maDonVi,
          soLuong: l.soLuong,
          giamGiaDong: l.giamGiaDong,
        })),
        tienCoc,
        phuongThucCoc: tienCoc > 0 ? pt : null,
        maGiaoDichCoc: tienCoc > 0 && pt !== 'TIEN_MAT' ? maGd.trim() || null : null,
        ngayHenGiao: hen ? hen.toISOString() : null,
        ghiChu: ghiChu.trim() || null,
      })
      message.success(`Đã tạo đơn ${d.maDatHang} — hàng đang được giữ cho khách`)
      navigate(`/giao-dich/dat-hang?ma=${d.maDatHang}`)
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : String(e))
    }
  }

  return (
    <PageContainer
      title="Tạo đơn đặt hàng"
      description={
        <span>
          Giữ hàng ngay khi tạo; khách đến lấy ở Bán hàng (POS) › &quot;Lấy đơn đặt&quot;.{' '}
          <Link to="/giao-dich/dat-hang">Về danh sách</Link>
        </span>
      }
    >
      <Flex vertical gap={16}>
        <Card size="small" title="Khách hàng">
          <Flex gap={12} align="center" wrap>
            {khach ? (
              <span>
                <strong>{khach.tenKhachHang}</strong>
                {khach.soDienThoai ? ` · ${khach.soDienThoai}` : ''}{' '}
                <Typography.Text type="secondary" className="rs-mono">
                  {khach.maKhachHang}
                </Typography.Text>
              </span>
            ) : (
              <Typography.Text type="secondary">
                Chưa chọn khách — đơn đặt cần tên và số điện thoại khách
              </Typography.Text>
            )}
            <Button icon={<UserOutlined />} onClick={() => setChonKhach(true)}>
              {khach ? 'Đổi khách' : 'Chọn khách'}
            </Button>
          </Flex>
        </Card>
        <Card
          size="small"
          title="Hàng đặt"
          extra={<Typography.Text type="secondary">Giá chốt theo giá bán hôm nay</Typography.Text>}
        >
          <Flex vertical gap={8}>
            <SanPhamPicker onPick={add} />
            <Table<Dong>
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={lines}
              locale={{ emptyText: 'Gõ tên / mã hàng hoặc quét mã vạch để thêm' }}
              columns={[
                {
                  title: 'Hàng hóa',
                  render: (_: unknown, l) => (
                    <span>
                      {l.sp.tenSanPham}
                      <br />
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Có thể giữ: <QtyText value={l.sp.soLuongCoTheBan} unit={l.sp.donVi.tenDonVi} />
                      </Typography.Text>
                    </span>
                  ),
                },
                {
                  title: 'Đơn vị',
                  width: 130,
                  render: (_: unknown, l) =>
                    l.units.length > 1 ? (
                      <Select
                        size="small"
                        value={l.maDonVi}
                        style={{ width: '100%' }}
                        aria-label={`Đơn vị ${l.sp.tenSanPham}`}
                        onChange={(v) => update(l.key, { maDonVi: v })}
                        options={l.units.map((u) => ({ value: u.maDonVi, label: u.tenDonVi }))}
                      />
                    ) : (
                      l.units[0]?.tenDonVi
                    ),
                },
                {
                  title: 'Số lượng',
                  width: 110,
                  render: (_: unknown, l) => (
                    <QtyInput
                      size="small"
                      value={l.soLuong}
                      status={qtyOk(l) ? undefined : 'error'}
                      aria-label={`Số lượng ${l.sp.tenSanPham}`}
                      onChange={(v) => update(l.key, { soLuong: v ?? '' })}
                    />
                  ),
                },
                {
                  title: 'Đơn giá',
                  width: 100,
                  align: 'right',
                  render: (_: unknown, l) => <MoneyText value={giaOf(l)} />,
                },
                ...(can('GIAM_GIA_DONG')
                  ? [
                      {
                        title: 'Giảm',
                        width: 110,
                        render: (_: unknown, l: Dong) => (
                          <MoneyInput
                            size="small"
                            value={l.giamGiaDong}
                            aria-label={`Giảm giá ${l.sp.tenSanPham}`}
                            onChange={(v) => update(l.key, { giamGiaDong: v ?? 0 })}
                          />
                        ),
                      },
                    ]
                  : []),
                {
                  title: 'Thành tiền',
                  width: 110,
                  align: 'right',
                  render: (_: unknown, l) => <MoneyText value={thanhTien(l)} />,
                },
                {
                  title: '',
                  width: 40,
                  render: (_: unknown, l) => (
                    <Button
                      type="text"
                      size="small"
                      icon={<DeleteOutlined />}
                      aria-label={`Bỏ ${l.sp.tenSanPham}`}
                      onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    />
                  ),
                },
              ]}
            />
            <Flex justify="flex-end">
              <span>
                Tổng tiền:{' '}
                <strong>
                  <MoneyText value={tong} />
                </strong>
              </span>
            </Flex>
          </Flex>
        </Card>
        <Card size="small" title="Hẹn lấy hàng & tiền cọc">
          <Form layout="vertical" style={{ maxWidth: 560 }}>
            <Form.Item
              label="Hẹn lấy hàng (tùy chọn)"
              extra="Quá giờ hẹn hệ thống chỉ nhắc, không tự hủy đơn."
            >
              <DatePicker
                showTime={{ format: 'HH:mm' }}
                format="DD/MM/YYYY HH:mm"
                value={hen}
                onChange={setHen}
                disabledDate={(d) => d.isBefore(dayjs().startOf('day'))}
                aria-label="Hẹn lấy hàng"
                style={{ width: 240 }}
              />
            </Form.Item>
            <Form.Item
              label="Tiền cọc (tùy chọn)"
              validateStatus={tienCoc > tong ? 'error' : undefined}
              help={tienCoc > tong ? 'Tiền cọc không lớn hơn tổng tiền' : undefined}
            >
              <Flex gap={8}>
                <MoneyInput
                  value={tienCoc}
                  onChange={(v) => setTienCoc(v ?? 0)}
                  aria-label="Tiền cọc"
                  style={{ width: 180 }}
                />
                {tienCoc > 0 ? (
                  <Select
                    value={pt}
                    onChange={setPt}
                    aria-label="Phương thức nhận cọc"
                    style={{ width: 170 }}
                    options={PT_OPTIONS.map((p) => ({ value: p, label: PHUONG_THUC_LABEL[p] }))}
                  />
                ) : null}
                {tienCoc > 0 && pt !== 'TIEN_MAT' ? (
                  <Input
                    value={maGd}
                    onChange={(e) => setMaGd(e.target.value)}
                    placeholder="Mã giao dịch"
                    aria-label="Mã giao dịch cọc"
                  />
                ) : null}
              </Flex>
            </Form.Item>
            {!canMoCa ? (
              <Alert
                type="warning"
                showIcon
                message="Nhận cọc cần ca đang mở — mở ca ở Bán hàng (POS) trước."
                style={{ marginBottom: 12 }}
              />
            ) : null}
            <Form.Item label="Ghi chú">
              <Input.TextArea
                value={ghiChu}
                onChange={(e) => setGhiChu(e.target.value)}
                maxLength={500}
                rows={2}
                aria-label="Ghi chú đơn đặt"
              />
            </Form.Item>
          </Form>
        </Card>
        <Flex justify="flex-end" gap={8}>
          <Button onClick={() => navigate('/giao-dich/dat-hang')}>Bỏ</Button>
          <Button
            type="primary"
            icon={<ShoppingCartOutlined />}
            disabled={!canSave || !canMoCa}
            loading={create.isPending}
            onClick={() => void save()}
          >
            Tạo đơn & giữ hàng
          </Button>
        </Flex>
      </Flex>
      <PosCustomerModal
        open={chonKhach}
        current={khach}
        onClose={() => setChonKhach(false)}
        onPick={setKhach}
      />
    </PageContainer>
  )
}
