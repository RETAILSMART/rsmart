import { EditOutlined, PlusOutlined, TeamOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  DatePicker,
  Descriptions,
  Drawer,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Switch,
  Table,
  type TableColumnsType,
  Tabs,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { ApiError } from '../../api/client.ts'
import {
  useHoaDonList,
  useKhachHang,
  useKhachHangList,
  useNhomKhachHang,
  useSaveKhachHang,
  useSaveNhomKhachHang,
} from '../../api/hooks.ts'
import type { KhachHang, KhachHangBody, KhachHangChiTiet, NhomKhachHang } from '../../api/types.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { ProvenanceBanner } from '../../components/ProvenanceBanner.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { TrangThaiPhieuTag } from '../kho/TrangThaiPhieuTag.tsx'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const GIOI_TINH: Record<string, string> = { NAM: 'Nam', NU: 'Nữ', KHAC: 'Khác' }

interface KhachForm extends Omit<KhachHangBody, 'ngaySinh'> {
  ngaySinh?: dayjs.Dayjs | null
}

/** Thêm/sửa khách hàng — dùng ở trang Khách hàng và thêm nhanh ở POS (`compact`). */
export function KhachHangFormDrawer({
  open,
  khach,
  initialPhone,
  onClose,
  onSaved,
  compact = false,
}: {
  open: boolean
  khach?: KhachHang
  initialPhone?: string
  onClose: () => void
  onSaved?: (k: KhachHangChiTiet) => void
  compact?: boolean
}) {
  const { message } = App.useApp()
  const [form] = Form.useForm<KhachForm>()
  const save = useSaveKhachHang()
  const nhom = useNhomKhachHang()
  const submit = async (v: KhachForm) => {
    try {
      const saved = await save.mutateAsync({
        ma: khach?.maKhachHang,
        body: {
          tenKhachHang: v.tenKhachHang ?? '',
          soDienThoai: v.soDienThoai || null,
          maNhom: v.maNhom ?? null,
          gioiTinh: v.gioiTinh ?? null,
          ngaySinh: v.ngaySinh ? v.ngaySinh.format('YYYY-MM-DD') : null,
          diaChi: v.diaChi || null,
          email: v.email || null,
          ghiChu: v.ghiChu || null,
          dangHoatDong: v.dangHoatDong ?? true,
        },
      })
      message.success(khach ? `Đã lưu ${saved.maKhachHang}` : `Đã thêm khách ${saved.maKhachHang}`)
      onSaved?.(saved)
      onClose()
    } catch (e) {
      if (e instanceof ApiError)
        form.setFields(
          Object.entries(e.fieldErrors).map(([name, err]) => ({
            name: name as keyof KhachForm,
            errors: [err],
          })),
        )
      message.error(errorText(e))
    }
  }
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={khach ? `Sửa khách hàng ${khach.maKhachHang}` : 'Thêm khách hàng'}
      size={460}
      destroyOnHidden
      extra={
        <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
          Lưu (Enter)
        </Button>
      }
    >
      <Form<KhachForm>
        form={form}
        layout="vertical"
        onFinish={(v) => void submit(v)}
        initialValues={
          khach
            ? { ...khach, ngaySinh: khach.ngaySinh ? dayjs(khach.ngaySinh) : null }
            : { dangHoatDong: true, maNhom: 'NKH_THANH_VIEN', soDienThoai: initialPhone }
        }
      >
        <Form.Item
          name="tenKhachHang"
          label="Tên khách hàng"
          rules={[{ required: true, message: 'Nhập tên' }]}
        >
          <Input maxLength={100} autoFocus />
        </Form.Item>
        <Form.Item name="soDienThoai" label="Số điện thoại (khóa tìm kiếm, không trùng)">
          <Input maxLength={13} inputMode="tel" placeholder="VD 0905123456" />
        </Form.Item>
        <Form.Item name="maNhom" label="Nhóm khách hàng">
          <Select
            allowClear
            placeholder="Không nhóm"
            options={(nhom.data ?? []).map((n) => ({ value: n.maNhom, label: n.tenNhom }))}
          />
        </Form.Item>
        {compact ? null : (
          <>
            <Flex gap={12}>
              <Form.Item name="gioiTinh" label="Giới tính" style={{ flex: 1 }}>
                <Select
                  allowClear
                  options={Object.entries(GIOI_TINH).map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
              <Form.Item name="ngaySinh" label="Ngày sinh" style={{ flex: 1 }}>
                <DatePicker
                  format="DD/MM/YYYY"
                  style={{ width: '100%' }}
                  disabledDate={(d) => d.isAfter(dayjs())}
                />
              </Form.Item>
            </Flex>
            <Form.Item name="email" label="Email">
              <Input maxLength={100} />
            </Form.Item>
            <Form.Item name="diaChi" label="Địa chỉ">
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item name="ghiChu" label="Ghi chú">
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
            <Form.Item name="dangHoatDong" label="Đang hoạt động" valuePropName="checked">
              <Switch />
            </Form.Item>
          </>
        )}
        <button type="submit" hidden aria-hidden="true" />
      </Form>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Dữ liệu cá nhân chỉ dùng cho bán hàng tại cửa hàng; khi xuất cho AI mã khách được ẩn danh (CLAUDE.md
        §17).
      </Typography.Text>
    </Drawer>
  )
}

function NhomKhachHangModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp()
  const nhom = useNhomKhachHang()
  const save = useSaveNhomKhachHang()
  const [editing, setEditing] = useState<NhomKhachHang | null>(null)
  const [ten, setTen] = useState('')
  const [moTa, setMoTa] = useState('')
  const reset = () => {
    setEditing(null)
    setTen('')
    setMoTa('')
  }
  return (
    <Modal open={open} onCancel={onClose} footer={null} title="Nhóm khách hàng" width={620} destroyOnHidden>
      <Table<NhomKhachHang>
        rowKey="maNhom"
        size="small"
        pagination={false}
        dataSource={nhom.data ?? []}
        columns={[
          { title: 'Mã', dataIndex: 'maNhom', render: (v: string) => <span className="rs-mono">{v}</span> },
          { title: 'Tên nhóm', dataIndex: 'tenNhom' },
          { title: 'Số khách', dataIndex: 'soKhachHang', align: 'right', width: 90 },
          {
            title: '',
            width: 48,
            render: (_: unknown, r) => (
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                aria-label={`Sửa nhóm ${r.tenNhom}`}
                onClick={() => {
                  setEditing(r)
                  setTen(r.tenNhom)
                  setMoTa(r.moTa ?? '')
                }}
              />
            ),
          },
        ]}
      />
      <Flex gap={8} style={{ marginTop: 12 }} wrap>
        <Input
          value={ten}
          onChange={(e) => setTen(e.target.value)}
          placeholder="Tên nhóm"
          style={{ flex: 1, minWidth: 160 }}
          maxLength={50}
          aria-label="Tên nhóm"
        />
        <Input
          value={moTa}
          onChange={(e) => setMoTa(e.target.value)}
          placeholder="Mô tả"
          style={{ flex: 2, minWidth: 200 }}
          maxLength={200}
        />
        <Button
          type="primary"
          loading={save.isPending}
          disabled={!ten.trim()}
          onClick={async () => {
            try {
              const r = await save.mutateAsync({
                ma: editing?.maNhom,
                body: { tenNhom: ten, moTa: moTa || null },
              })
              message.success(`Đã lưu nhóm ${r.tenNhom}`)
              reset()
            } catch (e) {
              message.error(errorText(e))
            }
          }}
        >
          {editing ? 'Lưu nhóm' : 'Thêm nhóm'}
        </Button>
        {editing ? <Button onClick={reset}>Hủy sửa</Button> : null}
      </Flex>
      <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
        Ưu đãi riêng cho nhóm khách tạo bằng Khuyến mại (mục "Nhóm khách hàng áp dụng").
      </Typography.Text>
    </Modal>
  )
}

function LichSuMua({ maKhachHang }: { maKhachHang: string }) {
  const q = useHoaDonList({ pageSize: 20, currentItem: 0, maKhachHang })
  return (
    <Table
      rowKey="maHoaDon"
      size="small"
      loading={q.isPending}
      dataSource={q.data?.data ?? []}
      pagination={false}
      locale={{ emptyText: <EmptyState title="Chưa có hóa đơn nào gắn khách này." /> }}
      columns={[
        {
          title: 'Mã hóa đơn',
          dataIndex: 'maHoaDon',
          width: 110,
          render: (v: string) => <span className="rs-mono">{v}</span>,
        },
        {
          title: 'Thời gian',
          dataIndex: 'thoiDiemBan',
          width: 150,
          render: (v: string) => <DateText instant={v} />,
        },
        { title: 'Số dòng', dataIndex: 'soDong', width: 80, align: 'right' },
        {
          title: 'Khách trả',
          dataIndex: 'tongThanhToan',
          width: 120,
          align: 'right',
          render: (v: number) => <MoneyText value={v} />,
        },
        {
          title: 'Thanh toán',
          dataIndex: 'phuongThuc',
          render: (v: Array<keyof typeof PHUONG_THUC_LABEL>) => v.map((p) => PHUONG_THUC_LABEL[p]).join(', '),
        },
        {
          title: 'Trạng thái',
          dataIndex: 'trangThai',
          width: 120,
          render: (v: string) => <TrangThaiPhieuTag trangThai={v} />,
        },
      ]}
    />
  )
}

function KhachHangDetail({ ma }: { ma: string }) {
  const q = useKhachHang(ma)
  const [editing, setEditing] = useState(false)
  if (q.isPending) return <Typography.Text type="secondary">Đang tải…</Typography.Text>
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const k = q.data
  return (
    <div style={{ padding: '4px 8px 8px' }}>
      <Tabs
        size="small"
        items={[
          {
            key: 'thong-tin',
            label: 'Thông tin',
            children: (
              <Flex vertical gap={12}>
                <Descriptions
                  size="small"
                  column={{ xs: 1, md: 3 }}
                  items={[
                    { label: 'Mã', children: <span className="rs-mono">{k.maKhachHang}</span> },
                    { label: 'Điện thoại', children: k.soDienThoai ?? '—' },
                    { label: 'Nhóm', children: k.tenNhom ?? 'Không nhóm' },
                    { label: 'Giới tính', children: k.gioiTinh ? GIOI_TINH[k.gioiTinh] : '—' },
                    { label: 'Ngày sinh', children: <DateText date={k.ngaySinh} /> },
                    { label: 'Email', children: k.email ?? '—' },
                    { label: 'Tổng chi tiêu', children: <MoneyText value={k.tongChiTieu} /> },
                    { label: 'Số hóa đơn', children: k.soHoaDon },
                    { label: 'Mua gần nhất', children: <DateText instant={k.lanMuaCuoi} /> },
                    { label: 'Ghi chú', children: k.ghiChu ?? '—', span: 'filled' },
                  ]}
                />
                <div>
                  <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
                    Sửa
                  </Button>
                </div>
              </Flex>
            ),
          },
          {
            key: 'lich-su',
            label: `Lịch sử mua (${k.soHoaDon})`,
            children: <LichSuMua maKhachHang={k.maKhachHang} />,
          },
        ]}
      />
      <KhachHangFormDrawer open={editing} khach={k} onClose={() => setEditing(false)} />
    </div>
  )
}

const ORDER = {
  moi: { orderBy: 'maKhachHang', orderDirection: 'desc' },
  chiTieu: { orderBy: 'tongChiTieu', orderDirection: 'desc' },
  ten: { orderBy: 'tenKhachHang', orderDirection: 'asc' },
} as const

/** /doi-tac/khach-hang — plan.md 2.15 (chưa cho ghi nợ, chưa tích điểm — chủ dự án chốt). */
export function KhachHangListPage() {
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const q = params.get('q')?.trim() || undefined
  const maNhom = params.get('nhom') || undefined
  const sap = (params.get('sap') as keyof typeof ORDER | null) ?? 'moi'
  const order = ORDER[sap] ?? ORDER.moi
  const list = useKhachHangList({ pageSize: 20, currentItem: (page - 1) * 20, q, maNhom, ...order })
  const nhom = useNhomKhachHang()
  const [creating, setCreating] = useState(false)
  const [groups, setGroups] = useState(false)
  const [expanded, setExpanded] = useState<string[]>([])
  const meta = list.data?.meta
  const columns: TableColumnsType<KhachHang> = [
    {
      title: 'Mã KH',
      dataIndex: 'maKhachHang',
      width: 100,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Tên khách hàng',
      dataIndex: 'tenKhachHang',
      render: (v: string, r) => (
        <span>
          {v} {r.dangHoatDong ? null : <BrandTag tone="neutral">Ngừng hoạt động</BrandTag>}
        </span>
      ),
    },
    { title: 'Điện thoại', dataIndex: 'soDienThoai', width: 120, render: (v: string | null) => v ?? '—' },
    { title: 'Nhóm', dataIndex: 'tenNhom', width: 130, render: (v: string | null) => v ?? '—' },
    { title: 'Số HĐ', dataIndex: 'soHoaDon', width: 80, align: 'right' },
    {
      title: 'Tổng chi tiêu',
      dataIndex: 'tongChiTieu',
      width: 130,
      align: 'right',
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Mua gần nhất',
      dataIndex: 'lanMuaCuoi',
      width: 140,
      render: (v: string | null) => <DateText instant={v} />,
    },
  ]
  return (
    <ListPageLayout
      title="Khách hàng"
      storageKey="khach-hang"
      filters={
        <>
          <FilterSection title="Nhóm khách hàng">
            <Radio.Group
              aria-label="Lọc nhóm khách hàng"
              value={maNhom ?? ''}
              onChange={(e) => patch({ nhom: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                ...(nhom.data ?? []).map((n) => ({
                  value: n.maNhom,
                  label: `${n.tenNhom} (${n.soKhachHang})`,
                })),
                { value: 'KHONG_NHOM', label: 'Không nhóm' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Sắp xếp">
            <Radio.Group
              aria-label="Sắp xếp khách hàng"
              value={sap}
              onChange={(e) =>
                patch({ sap: e.target.value === 'moi' ? undefined : (e.target.value as string) })
              }
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: 'moi', label: 'Mới thêm trước' },
                { value: 'chiTieu', label: 'Chi tiêu nhiều nhất' },
                { value: 'ten', label: 'Tên A → Z' },
              ]}
            />
          </FilterSection>
        </>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tên, SĐT hoặc mã khách"
            aria-label="Tìm khách hàng"
            style={{ width: 260 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button icon={<TeamOutlined />} onClick={() => setGroups(true)}>
            Nhóm khách hàng
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            Khách hàng
          </Button>
        </>
      }
      banner={
        meta?.tongHop.coDuLieuMoPhong ? (
          <ProvenanceBanner
            isSynthetic
            message="Có khách hàng mô phỏng — tên và số điện thoại sinh ngẫu nhiên, không dùng để liên hệ."
            description="Lịch sử mua demo sẽ sinh ở Sprint UI-4. Chưa hỗ trợ ghi nợ và tích điểm (theo quyết định của cửa hàng)."
          />
        ) : null
      }
      summary={
        meta ? (
          <SummaryBar
            items={[
              { label: 'Số khách', value: meta.total },
              { label: 'Tổng chi tiêu', value: <MoneyText value={meta.tongHop.tongChiTieu} /> },
            ]}
          />
        ) : null
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<KhachHang>
          className="rs-clickable-rows"
          rowKey="maKhachHang"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 900 }}
          expandable={{
            expandedRowKeys: expanded,
            expandRowByClick: true,
            onExpand: (open, r) => setExpanded(open ? [r.maKhachHang] : []),
            expandedRowRender: (r) => <KhachHangDetail ma={r.maKhachHang} />,
          }}
          pagination={{
            current: page,
            pageSize: 20,
            total: meta?.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            showTotal: (total, [from, to]) => `${from}–${to} / ${total} khách`,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Không có khách hàng nào khớp bộ lọc" />,
          }}
        />
      )}
      <KhachHangFormDrawer
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(k) => {
          patch({ q: k.maKhachHang, nhom: undefined })
          setExpanded([k.maKhachHang])
        }}
      />
      <NhomKhachHangModal open={groups} onClose={() => setGroups(false)} />
    </ListPageLayout>
  )
}
