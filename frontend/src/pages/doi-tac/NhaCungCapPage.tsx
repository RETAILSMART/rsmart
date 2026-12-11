import { DollarOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Checkbox,
  Descriptions,
  Drawer,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Switch,
  Table,
  type TableColumnsType,
  Tabs,
  Typography,
} from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  useNccCongNo,
  useNccSanPham,
  useNhaCungCap,
  useNhaCungCapList,
  usePhieuNhapList,
  useSanPham,
  useSaveNccSanPham,
  useSaveNhaCungCap,
  useThanhToanNcc,
} from '../../api/hooks.ts'
import type {
  NccSanPham,
  NccSanPhamBody,
  NhaCungCap,
  NhaCungCapBody,
  PhieuNhapTomTat,
} from '../../api/types.ts'
import { LOAI_PHIEU_NHAP_LABEL, NGUON_LEAD_TIME_LABEL, THU_LABEL } from '../../app/labels.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { ProvenanceBanner } from '../../components/ProvenanceBanner.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { TrangThaiPhieuTag } from '../kho/TrangThaiPhieuTag.tsx'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ---------------------------------------------------------------- Form NCC
export function NccFormDrawer({
  open,
  ncc,
  onClose,
  onSaved,
}: {
  open: boolean
  ncc?: NhaCungCap
  onClose: () => void
  onSaved?: (n: NhaCungCap) => void
}) {
  const { message } = App.useApp()
  const [form] = Form.useForm<NhaCungCapBody>()
  const save = useSaveNhaCungCap()
  const submit = async (v: NhaCungCapBody) => {
    try {
      const saved = await save.mutateAsync({
        ma: ncc?.maNhaCungCap,
        body: {
          tenNhaCungCap: v.tenNhaCungCap ?? '',
          soDienThoai: v.soDienThoai || null,
          email: v.email || null,
          diaChi: v.diaChi || null,
          maSoThue: v.maSoThue || null,
          dangHopTac: v.dangHopTac ?? true,
          ghiChu: v.ghiChu || null,
        },
      })
      message.success(ncc ? `Đã lưu ${saved.maNhaCungCap}` : `Đã thêm nhà cung cấp ${saved.maNhaCungCap}`)
      onSaved?.(saved)
      onClose()
    } catch (e) {
      if (e instanceof ApiError)
        form.setFields(
          Object.entries(e.fieldErrors).map(([name, err]) => ({
            name: name as keyof NhaCungCapBody,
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
      title={ncc ? `Sửa nhà cung cấp ${ncc.maNhaCungCap}` : 'Thêm nhà cung cấp'}
      size={480}
      destroyOnHidden
      extra={
        <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
          Lưu
        </Button>
      }
    >
      <Form<NhaCungCapBody>
        form={form}
        layout="vertical"
        initialValues={ncc ?? { dangHopTac: true }}
        onFinish={(v) => void submit(v)}
      >
        <Form.Item
          name="tenNhaCungCap"
          label="Tên nhà cung cấp"
          rules={[{ required: true, message: 'Nhập tên' }]}
        >
          <Input maxLength={150} autoFocus />
        </Form.Item>
        <Form.Item name="soDienThoai" label="Số điện thoại">
          <Input maxLength={13} inputMode="tel" placeholder="VD 0905123456" />
        </Form.Item>
        <Form.Item name="email" label="Email">
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="maSoThue" label="Mã số thuế">
          <Input maxLength={14} />
        </Form.Item>
        <Form.Item name="diaChi" label="Địa chỉ">
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="ghiChu" label="Ghi chú">
          <Input.TextArea rows={3} maxLength={500} />
        </Form.Item>
        <Form.Item name="dangHopTac" label="Đang hợp tác" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

// ---------------------------------------------------------------- Điều kiện mua NCC × SKU
interface NccSpForm {
  maDonViNhap?: string
  giaNhapGanNhat?: number | null
  moq?: string | null
  quyCachDongGoi?: string | null
  leadTimeNgay?: number | null
  nguonLeadTime: NccSanPhamBody['nguonLeadTime']
  lichGiao: number[]
  laNhaCungCapChinh: boolean
}

function NccSanPhamModal({
  maNhaCungCap,
  row,
  open,
  onClose,
}: {
  maNhaCungCap: string
  row: NccSanPham | null
  open: boolean
  onClose: () => void
}) {
  const { message } = App.useApp()
  const [maSKU, setMaSKU] = useState<string | null>(row?.maSKU ?? null)
  const sp = useSanPham(maSKU ?? '')
  const save = useSaveNccSanPham()
  const [form] = Form.useForm<NccSpForm>()
  const units = sp.data
    ? [{ maDonVi: sp.data.maDonVi, tenDonVi: sp.data.donVi.tenDonVi }, ...sp.data.donViQuyDoi]
    : []
  const submit = async (v: NccSpForm) => {
    if (!maSKU) return message.warning('Chọn hàng hóa')
    try {
      await save.mutateAsync({
        ma: maNhaCungCap,
        body: {
          maSKU,
          maDonViNhap: v.maDonViNhap ?? sp.data?.maDonVi ?? '',
          giaNhapGanNhat: v.giaNhapGanNhat ?? null,
          moq: v.moq || null,
          quyCachDongGoi: v.quyCachDongGoi || null,
          leadTimeNgay: v.leadTimeNgay ?? null,
          nguonLeadTime:
            v.leadTimeNgay === null || v.leadTimeNgay === undefined ? 'UNKNOWN' : v.nguonLeadTime,
          lichGiao: v.lichGiao.length ? v.lichGiao : null,
          laNhaCungCapChinh: v.laNhaCungCapChinh,
        },
      })
      message.success('Đã lưu điều kiện mua')
      onClose()
    } catch (e) {
      if (e instanceof ApiError)
        form.setFields(
          Object.entries(e.fieldErrors).map(([name, err]) => ({
            name: name as keyof NccSpForm,
            errors: [err],
          })),
        )
      message.error(errorText(e))
    }
  }
  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={row ? `Điều kiện mua — ${row.tenSanPham}` : 'Thêm hàng nhà cung cấp này cung cấp'}
      okText="Lưu"
      cancelText="Đóng"
      confirmLoading={save.isPending}
      onOk={() => form.submit()}
      destroyOnHidden
      width={560}
    >
      {row ? null : (
        <div style={{ marginBottom: 12 }}>
          <SanPhamPicker onPick={(p) => setMaSKU(p.maSKU)} />
          {sp.data ? (
            <Typography.Text type="secondary">
              Đã chọn: <span className="rs-mono">{sp.data.maSKU}</span> — {sp.data.tenSanPham}
            </Typography.Text>
          ) : null}
        </div>
      )}
      <Form<NccSpForm>
        form={form}
        layout="vertical"
        onFinish={(v) => void submit(v)}
        initialValues={{
          maDonViNhap: row?.maDonViNhap,
          giaNhapGanNhat: row?.giaNhapGanNhat ?? null,
          moq: row?.moq ?? null,
          quyCachDongGoi: row?.quyCachDongGoi ?? null,
          leadTimeNgay: row?.leadTimeNgay ?? null,
          nguonLeadTime: row && row.nguonLeadTime !== 'MEASURED' ? row.nguonLeadTime : 'ESTIMATED',
          lichGiao: row?.lichGiao ?? [],
          laNhaCungCapChinh: row?.laNhaCungCapChinh ?? false,
        }}
      >
        <Flex gap={12}>
          <Form.Item name="maDonViNhap" label="Đơn vị thường nhập" style={{ flex: 1 }}>
            <Select
              placeholder={sp.data?.donVi.tenDonVi ?? 'Chọn hàng trước'}
              options={units.map((u) => ({ value: u.maDonVi, label: u.tenDonVi }))}
            />
          </Form.Item>
          <Form.Item name="giaNhapGanNhat" label="Giá nhập / đơn vị cơ bản" style={{ flex: 1 }}>
            <MoneyInput />
          </Form.Item>
        </Flex>
        <Flex gap={12}>
          <Form.Item name="moq" label="Đặt tối thiểu (đơn vị cơ bản)" style={{ flex: 1 }}>
            <QtyInput placeholder="Chưa biết" />
          </Form.Item>
          <Form.Item name="quyCachDongGoi" label="Bội số đóng gói" style={{ flex: 1 }}>
            <QtyInput placeholder="Chưa biết" />
          </Form.Item>
        </Flex>
        <Flex gap={12}>
          <Form.Item name="leadTimeNgay" label="Thời gian giao (ngày)" style={{ flex: 1 }}>
            <InputNumber min={0} max={60} precision={0} style={{ width: '100%' }} placeholder="Chưa biết" />
          </Form.Item>
          <Form.Item name="nguonLeadTime" label="Nguồn" style={{ flex: 1 }}>
            <Select
              options={(['CONTRACTED', 'ESTIMATED'] as const).map((k) => ({
                value: k,
                label: NGUON_LEAD_TIME_LABEL[k],
              }))}
            />
          </Form.Item>
        </Flex>
        <Form.Item name="lichGiao" label="Lịch giao (để trống = giao mọi ngày)">
          <Checkbox.Group options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: THU_LABEL[d] }))} />
        </Form.Item>
        <Form.Item name="laNhaCungCapChinh" valuePropName="checked" style={{ marginBottom: 0 }}>
          <Checkbox>Nhà cung cấp chính của mặt hàng (bỏ cờ chính ở NCC khác)</Checkbox>
        </Form.Item>
      </Form>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Các thông số này là đầu vào của AI đề xuất nhập hàng. Thời gian giao hàng "đo từ phiếu nhập" do hệ
        thống tự tính.
      </Typography.Text>
    </Modal>
  )
}

function NccSanPhamTab({ ncc }: { ncc: NhaCungCap }) {
  const q = useNccSanPham(ncc.maNhaCungCap)
  const { can } = usePermissions()
  const [editing, setEditing] = useState<NccSanPham | null | undefined>(undefined)
  const columns: TableColumnsType<NccSanPham> = [
    {
      title: 'Hàng hóa',
      render: (_: unknown, r) => (
        <div>
          <Link to={`/hang-hoa/${r.maSKU}`} className="rs-mono">
            {r.maSKU}
          </Link>{' '}
          {r.tenSanPham} {r.laNhaCungCapChinh ? <BrandTag tone="green">NCC chính</BrandTag> : null}
        </div>
      ),
    },
    { title: 'ĐV nhập', dataIndex: 'tenDonViNhap', width: 90 },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá nhập gần nhất',
            dataIndex: 'giaNhapGanNhat',
            width: 130,
            align: 'right' as const,
            render: (v: number | null | undefined) => (v == null ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    {
      title: 'Đặt tối thiểu',
      dataIndex: 'moq',
      width: 80,
      align: 'right',
      render: (v: string | null) => (v ? <QtyText value={v} /> : '—'),
    },
    {
      title: 'Bội số',
      dataIndex: 'quyCachDongGoi',
      width: 80,
      align: 'right',
      render: (v: string | null) => (v ? <QtyText value={v} /> : '—'),
    },
    {
      title: 'Thời gian giao',
      width: 150,
      render: (_: unknown, r) =>
        r.leadTimeNgay === null
          ? '—'
          : `${r.leadTimeNgay} ngày · ${NGUON_LEAD_TIME_LABEL[r.nguonLeadTime].toLowerCase()}`,
    },
    {
      title: 'Lịch giao',
      dataIndex: 'lichGiao',
      width: 120,
      render: (v: number[] | null) => (v ? v.map((d) => THU_LABEL[d]).join(', ') : 'Mọi ngày'),
    },
    {
      title: 'Có thể bán',
      dataIndex: 'soLuongCoTheBan',
      width: 100,
      align: 'right',
      render: (v: string, r) => <QtyText value={v} unit={r.donViCoBan.tenDonVi.toLowerCase()} />,
    },
    {
      title: '',
      width: 48,
      render: (_: unknown, r) =>
        can('NHA_CUNG_CAP_QUAN_LY') ? (
          <Button
            type="text"
            size="small"
            icon={<EditOutlined />}
            aria-label={`Sửa điều kiện mua ${r.maSKU}`}
            onClick={() => setEditing(r)}
          />
        ) : null,
    },
  ]
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  return (
    <Flex vertical gap={8}>
      <Flex justify="space-between" align="center">
        <Typography.Text type="secondary">
          {q.data?.length ?? 0} mặt hàng · số lượng tối thiểu / quy cách / lịch giao chưa nhập thì AI coi là
          "chưa biết", thời gian giao ước lượng theo nhóm hàng.
        </Typography.Text>
        <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
          Thêm hàng
        </Button>
      </Flex>
      <Table<NccSanPham>
        rowKey="maSKU"
        size="small"
        columns={columns}
        dataSource={q.data ?? []}
        loading={q.isPending}
        tableLayout="fixed"
        scroll={{ x: 980 }}
        pagination={(q.data?.length ?? 0) > 20 ? { pageSize: 20, showSizeChanger: false } : false}
      />
      {editing !== undefined ? (
        <NccSanPhamModal
          maNhaCungCap={ncc.maNhaCungCap}
          row={editing}
          open
          onClose={() => setEditing(undefined)}
        />
      ) : null}
    </Flex>
  )
}

// ---------------------------------------------------------------- Công nợ
function ThanhToanModal({ ncc, open, onClose }: { ncc: NhaCungCap; open: boolean; onClose: () => void }) {
  const { message } = App.useApp()
  const pay = useThanhToanNcc()
  const [soTien, setSoTien] = useState<number | null>(ncc.congNo)
  const [phuongThuc, setPhuongThuc] = useState<'TIEN_MAT' | 'CHUYEN_KHOAN'>('CHUYEN_KHOAN')
  const [ghiChu, setGhiChu] = useState('')
  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`Trả nợ ${ncc.tenNhaCungCap}`}
      okText="Lập phiếu chi"
      cancelText="Đóng"
      confirmLoading={pay.isPending}
      okButtonProps={{ disabled: !soTien || soTien > ncc.congNo }}
      onOk={async () => {
        try {
          const r = await pay.mutateAsync({
            ma: ncc.maNhaCungCap,
            body: { soTien: soTien ?? 0, phuongThuc, ghiChu: ghiChu.trim() || null },
          })
          message.success(`Đã lập phiếu chi ${r.maPhieu}`)
          onClose()
        } catch (e) {
          message.error(errorText(e))
        }
      }}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Typography.Text>
          Cửa hàng đang nợ:{' '}
          <strong>
            <MoneyText value={ncc.congNo} />
          </strong>
          . Tiền chi từ <strong>quỹ chung</strong> (không trừ vào két của ca thu ngân).
        </Typography.Text>
        <MoneyInput
          value={soTien}
          onChange={setSoTien}
          max={ncc.congNo}
          aria-label="Số tiền trả"
          size="large"
          step={1000}
        />
        <Radio.Group
          value={phuongThuc}
          onChange={(e) => setPhuongThuc(e.target.value as 'TIEN_MAT' | 'CHUYEN_KHOAN')}
          options={[
            { value: 'CHUYEN_KHOAN', label: 'Chuyển khoản' },
            { value: 'TIEN_MAT', label: 'Tiền mặt' },
          ]}
        />
        <Input
          value={ghiChu}
          onChange={(e) => setGhiChu(e.target.value)}
          placeholder="Ghi chú (tùy chọn)"
          maxLength={200}
        />
      </Flex>
    </Modal>
  )
}

function CongNoTab({ ncc }: { ncc: NhaCungCap }) {
  const q = useNccCongNo(ncc.maNhaCungCap)
  const { can } = usePermissions()
  const [paying, setPaying] = useState(false)
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  return (
    <Flex vertical gap={8}>
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Typography.Text>
          Dư nợ hiện tại:{' '}
          <Typography.Text strong type={ncc.congNo > 0 ? 'danger' : undefined}>
            <MoneyText value={ncc.congNo} />
          </Typography.Text>
          {ncc.congNo < 0 ? ' (nhà cung cấp đang nợ lại cửa hàng)' : ''}
        </Typography.Text>
        {can('SO_QUY_GHI') ? (
          <Button icon={<DollarOutlined />} disabled={ncc.congNo <= 0} onClick={() => setPaying(true)}>
            Trả nợ
          </Button>
        ) : null}
      </Flex>
      <Table
        rowKey={(r) => `${r.loai}-${r.maChungTu}`}
        size="small"
        dataSource={q.data ?? []}
        loading={q.isPending}
        pagination={false}
        locale={{
          emptyText: <EmptyState title="Chưa phát sinh công nợ (phiếu nhập tồn đầu kỳ không ghi công nợ)." />,
        }}
        columns={[
          {
            title: 'Thời gian',
            dataIndex: 'thoiDiem',
            width: 150,
            render: (v: string) => <DateText instant={v} />,
          },
          {
            title: 'Chứng từ',
            dataIndex: 'maChungTu',
            width: 120,
            render: (v: string, r) =>
              r.loai === 'NHAP_HANG' ? (
                <Link to={`/giao-dich/nhap-hang/${v}`} className="rs-mono">
                  {v}
                </Link>
              ) : r.loai === 'TRA_HANG_NHAP' ? (
                <Link to={`/giao-dich/tra-hang-nhap/${v}`} className="rs-mono">
                  {v}
                </Link>
              ) : (
                <span className="rs-mono">{v}</span>
              ),
          },
          {
            title: 'Loại',
            dataIndex: 'loai',
            width: 130,
            render: (v: string) =>
              ({ NHAP_HANG: 'Nhập hàng', TRA_NO: 'Trả nợ', TRA_HANG_NHAP: 'Trả hàng nhập' })[v] ?? v,
          },
          {
            title: 'Tăng nợ',
            dataIndex: 'tang',
            align: 'right',
            width: 120,
            render: (v: number) => (v ? <MoneyText value={v} /> : ''),
          },
          {
            title: 'Giảm nợ',
            dataIndex: 'giam',
            align: 'right',
            width: 120,
            render: (v: number) => (v ? <MoneyText value={v} /> : ''),
          },
          {
            title: 'Dư nợ',
            dataIndex: 'duNo',
            align: 'right',
            width: 130,
            render: (v: number) => (
              <strong>
                <MoneyText value={v} />
              </strong>
            ),
          },
          { title: 'Ghi chú', dataIndex: 'ghiChu', ellipsis: true },
        ]}
      />
      {paying ? <ThanhToanModal ncc={ncc} open onClose={() => setPaying(false)} /> : null}
    </Flex>
  )
}

function LichSuNhapTab({ ncc }: { ncc: NhaCungCap }) {
  const q = usePhieuNhapList({ pageSize: 20, currentItem: 0, maNhaCungCap: ncc.maNhaCungCap })
  const { can } = usePermissions()
  return (
    <Table
      rowKey="maPhieuNhap"
      size="small"
      dataSource={q.data?.data ?? []}
      loading={q.isPending}
      pagination={false}
      columns={[
        {
          title: 'Mã phiếu',
          dataIndex: 'maPhieuNhap',
          width: 110,
          render: (v: string) => (
            <Link to={`/giao-dich/nhap-hang/${v}`} className="rs-mono">
              {v}
            </Link>
          ),
        },
        {
          title: 'Ngày nhập',
          dataIndex: 'ngayNghiepVu',
          width: 110,
          render: (v: string) => <DateText date={v} />,
        },
        {
          title: 'Loại',
          dataIndex: 'loaiPhieu',
          width: 120,
          render: (v: PhieuNhapTomTat['loaiPhieu']) => LOAI_PHIEU_NHAP_LABEL[v],
        },
        { title: 'Số dòng', dataIndex: 'soDong', width: 80, align: 'right' },
        ...(can('GIA_VON_XEM')
          ? [
              {
                title: 'Tổng cộng',
                dataIndex: 'tongCong',
                width: 120,
                align: 'right' as const,
                render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
              },
              {
                title: 'Còn nợ',
                dataIndex: 'conNo',
                width: 110,
                align: 'right' as const,
                render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
              },
            ]
          : []),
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

export function NccDetail({ ma }: { ma: string }) {
  const q = useNhaCungCap(ma)
  const { can } = usePermissions()
  const [editing, setEditing] = useState(false)
  if (q.isPending) return <Typography.Text type="secondary">Đang tải…</Typography.Text>
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const n = q.data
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
                {n.loaiDuLieu === 'MO_PHONG' ? (
                  <Alert
                    type="warning"
                    showIcon
                    title="Nhà cung cấp mô phỏng — tên đặt theo nhóm hàng chủ lực, chưa có MST/liên hệ thật."
                  />
                ) : null}
                <Descriptions
                  size="small"
                  column={{ xs: 1, md: 3 }}
                  items={[
                    { label: 'Mã', children: <span className="rs-mono">{n.maNhaCungCap}</span> },
                    { label: 'Điện thoại', children: n.soDienThoai ?? '—' },
                    { label: 'Email', children: n.email ?? '—' },
                    { label: 'Mã số thuế', children: n.maSoThue ?? '—' },
                    { label: 'Địa chỉ', children: n.diaChi ?? '—', span: 'filled' },
                    { label: 'Ghi chú', children: n.ghiChu ?? '—', span: 'filled' },
                  ]}
                />
                {can('NHA_CUNG_CAP_QUAN_LY') ? (
                  <div>
                    <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
                      Sửa
                    </Button>
                  </div>
                ) : null}
              </Flex>
            ),
          },
          {
            key: 'san-pham',
            label: `Sản phẩm cung cấp (${n.soSanPham})`,
            children: <NccSanPhamTab ncc={n} />,
          },
          { key: 'cong-no', label: 'Công nợ', children: <CongNoTab ncc={n} /> },
          ...(can('NHAP_HANG')
            ? [{ key: 'nhap', label: 'Lịch sử nhập', children: <LichSuNhapTab ncc={n} /> }]
            : []),
        ]}
      />
      <NccFormDrawer open={editing} ncc={n} onClose={() => setEditing(false)} />
    </div>
  )
}

/** /doi-tac/nha-cung-cap — plan.md 2.11 */
export function NhaCungCapListPage() {
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const q = params.get('q')?.trim() || undefined
  const hopTac = enumParam(params, 'hopTac', ['co', 'khong'] as const)
  const conNo = params.get('conNo') === '1'
  const list = useNhaCungCapList({
    pageSize: 20,
    currentItem: (page - 1) * 20,
    q,
    dangHopTac: hopTac === undefined ? undefined : hopTac === 'co',
    conNo: conNo || undefined,
  })
  const { can } = usePermissions()
  const [creating, setCreating] = useState(false)
  const [expanded, setExpanded] = useState<string[]>([])
  const meta = list.data?.meta
  const columns: TableColumnsType<NhaCungCap> = [
    {
      title: 'Mã NCC',
      dataIndex: 'maNhaCungCap',
      width: 90,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    { title: 'Tên nhà cung cấp', dataIndex: 'tenNhaCungCap' },
    { title: 'Điện thoại', dataIndex: 'soDienThoai', width: 120, render: (v: string | null) => v ?? '—' },
    { title: 'Số mặt hàng', dataIndex: 'soSanPham', width: 100, align: 'right' },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Tổng nhập',
            dataIndex: 'tongNhap',
            width: 130,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    {
      title: 'Công nợ',
      dataIndex: 'congNo',
      width: 130,
      align: 'right',
      render: (v: number) =>
        v ? (
          <Typography.Text type={v > 0 ? 'danger' : undefined}>
            <MoneyText value={v} />
          </Typography.Text>
        ) : (
          <MoneyText value={0} />
        ),
    },
    {
      title: 'Nhập gần nhất',
      dataIndex: 'lanNhapCuoi',
      width: 140,
      render: (v: string | null) => <DateText instant={v} />,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'dangHopTac',
      width: 120,
      render: (v: boolean) => (
        <BrandTag tone={v ? 'green' : 'neutral'}>{v ? 'Đang hợp tác' : 'Ngừng hợp tác'}</BrandTag>
      ),
    },
  ]
  return (
    <ListPageLayout
      title="Nhà cung cấp"
      storageKey="nha-cung-cap"
      filters={
        <>
          <FilterSection title="Trạng thái">
            <Radio.Group
              aria-label="Lọc trạng thái hợp tác"
              value={hopTac ?? ''}
              onChange={(e) => patch({ hopTac: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'co', label: 'Đang hợp tác' },
                { value: 'khong', label: 'Ngừng hợp tác' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Công nợ">
            <Checkbox checked={conNo} onChange={(e) => patch({ conNo: e.target.checked ? '1' : undefined })}>
              Chỉ NCC còn công nợ
            </Checkbox>
          </FilterSection>
        </>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo tên, mã, SĐT"
            aria-label="Tìm nhà cung cấp"
            style={{ width: 260 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          {can('NHA_CUNG_CAP_QUAN_LY') ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              Nhà cung cấp
            </Button>
          ) : null}
        </>
      }
      banner={
        meta?.tongHop.coDuLieuMoPhong ? (
          <ProvenanceBanner
            isSynthetic
            message="Nhà cung cấp mô phỏng — tên theo nhóm hàng chủ lực; số lượng tối thiểu, lịch giao chưa biết, thời gian giao hàng ước lượng."
          />
        ) : null
      }
      summary={
        meta ? (
          <SummaryBar
            items={[
              { label: 'Số NCC', value: meta.total },
              { label: 'Còn nợ', value: `${meta.tongHop.soConNo} NCC` },
              { label: 'Tổng công nợ', value: <MoneyText value={meta.tongHop.tongCongNo} /> },
            ]}
          />
        ) : null
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<NhaCungCap>
          className="rs-clickable-rows"
          rowKey="maNhaCungCap"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 1000 }}
          expandable={{
            expandedRowKeys: expanded,
            expandRowByClick: true,
            onExpand: (open, r) => setExpanded(open ? [r.maNhaCungCap] : []),
            expandedRowRender: (r) => <NccDetail ma={r.maNhaCungCap} />,
          }}
          pagination={{
            current: page,
            pageSize: 20,
            total: meta?.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Không có nhà cung cấp nào khớp bộ lọc" />,
          }}
        />
      )}
      <NccFormDrawer
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(n) => {
          patch({ q: n.maNhaCungCap })
          setExpanded([n.maNhaCungCap])
        }}
      />
    </ListPageLayout>
  )
}
