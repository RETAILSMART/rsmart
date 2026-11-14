import { MinusCircleOutlined, PlusCircleOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  Checkbox,
  DatePicker,
  Flex,
  Input,
  Modal,
  Radio,
  Select,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useCreatePhieuThuChi, useHuyPhieuThuChi, useSoQuyList } from '../../api/hooks.ts'
import type { NhomThuChi, PhieuThuChi, PhieuThuChiBody, PhuongThucThanhToan } from '../../api/types.ts'
import { PHUONG_THUC_THANH_TOAN } from '../../api/types.ts'
import { NHOM_THU_CHI_LABEL, PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { NccSelect } from '../../components/NccSelect.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { addDays, isValidLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const NHOM_THU: NhomThuChi[] = ['THU_KHAC']
const NHOM_CHI: NhomThuChi[] = ['CHI_PHI_VAN_HANH', 'CHI_KHAC']

/** Đường dẫn tới chứng từ gốc theo tiền tố mã. */
function ChungTuLink({ ma }: { ma: string | null }) {
  if (!ma) return <span>—</span>
  const to = ma.startsWith('HD')
    ? `/giao-dich/hoa-don?q=${ma}`
    : ma.startsWith('PN')
      ? `/giao-dich/nhap-hang/${ma}`
      : ma.startsWith('THN')
        ? `/giao-dich/tra-hang-nhap/${ma}`
        : ma.startsWith('TH')
          ? `/giao-dich/tra-hang/${ma}`
          : null
  return to ? (
    <Link to={to} className="rs-mono">
      {ma}
    </Link>
  ) : (
    <span className="rs-mono">{ma}</span>
  )
}

function PhieuThuChiModal({ loai, onClose }: { loai: 'THU' | 'CHI'; onClose: () => void }) {
  const { message } = App.useApp()
  const create = useCreatePhieuThuChi()
  const nhomOptions = loai === 'THU' ? NHOM_THU : NHOM_CHI
  const [nhom, setNhom] = useState<NhomThuChi>(nhomOptions[0] as NhomThuChi)
  const [soTien, setSoTien] = useState<number | null>(null)
  const [phuongThuc, setPhuongThuc] = useState<PhuongThucThanhToan>('TIEN_MAT')
  const [doiTacLoai, setDoiTacLoai] = useState<NonNullable<PhieuThuChiBody['doiTac']>['loai']>('KHAC')
  const [doiTacTen, setDoiTacTen] = useState('')
  const [maNcc, setMaNcc] = useState<string | undefined>()
  const [hachToan, setHachToan] = useState(true)
  const [ghiChu, setGhiChu] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  return (
    <Modal
      open
      onCancel={onClose}
      title={loai === 'THU' ? 'Lập phiếu thu khác' : 'Lập phiếu chi'}
      okText={loai === 'THU' ? 'Lập phiếu thu' : 'Lập phiếu chi'}
      cancelText="Đóng"
      confirmLoading={create.isPending}
      okButtonProps={{ disabled: !soTien || !ghiChu.trim() }}
      onOk={async () => {
        try {
          const p = await create.mutateAsync({
            loaiPhieu: loai,
            nhomThuChi: nhom,
            phuongThuc,
            soTien: soTien ?? 0,
            doiTac:
              doiTacLoai === 'NHA_CUNG_CAP'
                ? { loai: 'NHA_CUNG_CAP', ma: maNcc ?? null, ten: null }
                : doiTacTen.trim()
                  ? { loai: doiTacLoai, ma: null, ten: doiTacTen.trim() }
                  : null,
            hachToanKetQuaKinhDoanh: hachToan,
            ghiChu: ghiChu.trim(),
          })
          message.success(`Đã lập ${p.maPhieu}`)
          onClose()
        } catch (e) {
          if (e instanceof ApiError) setErrors(e.fieldErrors)
          message.error(errorText(e))
        }
      }}
      destroyOnHidden
    >
      <Flex vertical gap={10}>
        <Typography.Text type="secondary">
          Phiếu lập tay đi vào <strong>quỹ chung</strong> (không ảnh hưởng tiền trong ca thu ngân). Phiếu theo
          hóa đơn, nhập hàng, trả hàng do hệ thống tự sinh.
        </Typography.Text>
        <Radio.Group
          value={nhom}
          onChange={(e) => setNhom(e.target.value as NhomThuChi)}
          options={nhomOptions.map((n) => ({ value: n, label: NHOM_THU_CHI_LABEL[n] }))}
        />
        <MoneyInput
          value={soTien}
          onChange={setSoTien}
          step={1000}
          size="large"
          placeholder="Số tiền"
          aria-label="Số tiền"
          status={errors.soTien ? 'error' : undefined}
        />
        <Select
          value={phuongThuc}
          onChange={setPhuongThuc}
          aria-label="Phương thức"
          options={PHUONG_THUC_THANH_TOAN.map((p) => ({ value: p, label: PHUONG_THUC_LABEL[p] }))}
        />
        <Flex gap={8}>
          <Select
            value={doiTacLoai}
            onChange={setDoiTacLoai}
            style={{ width: 170 }}
            aria-label="Loại người nộp/nhận"
            options={[
              { value: 'KHAC', label: 'Khác' },
              { value: 'NHAN_VIEN', label: 'Nhân viên' },
              { value: 'NHA_CUNG_CAP', label: 'Nhà cung cấp' },
            ]}
          />
          {doiTacLoai === 'NHA_CUNG_CAP' ? (
            <NccSelect value={maNcc} onChange={setMaNcc} allowInactive />
          ) : (
            <Input
              value={doiTacTen}
              onChange={(e) => setDoiTacTen(e.target.value)}
              placeholder={loai === 'THU' ? 'Người nộp' : 'Người nhận'}
              maxLength={100}
              aria-label="Tên người nộp/nhận"
            />
          )}
        </Flex>
        <Input.TextArea
          value={ghiChu}
          onChange={(e) => setGhiChu(e.target.value)}
          rows={2}
          maxLength={300}
          placeholder="Nội dung (bắt buộc), VD tiền điện tháng 11"
          aria-label="Nội dung thu chi"
          status={errors.ghiChu ? 'error' : undefined}
        />
        <Checkbox checked={hachToan} onChange={(e) => setHachToan(e.target.checked)}>
          Hạch toán vào kết quả kinh doanh (chi phí/thu nhập của cửa hàng)
        </Checkbox>
      </Flex>
    </Modal>
  )
}

/** /so-quy — plan.md 2.17 */
export function SoQuyPage() {
  const { message, modal } = App.useApp()
  const today = useToday()
  const { can } = usePermissions()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const presets: Array<{ value: string; label: string; range: [string, string] | null }> = [
    { value: 'today', label: 'Hôm nay', range: [today, today] },
    { value: '7d', label: '7 ngày qua', range: [addDays(today, -6), today] },
    { value: 'month', label: 'Tháng này', range: [`${today.slice(0, 8)}01`, today] },
    { value: 'all', label: 'Từ đầu', range: null },
  ]
  const ky = params.get('ky') ?? 'month'
  const tuRaw = params.get('tuNgay')
  const denRaw = params.get('denNgay')
  const custom = ky === 'custom' && tuRaw && denRaw && isValidLocalDate(tuRaw) && isValidLocalDate(denRaw)
  const range = custom
    ? ([tuRaw, denRaw] as [string, string])
    : ((presets.find((p) => p.value === ky) ?? presets[2])?.range ?? null)
  const loaiQuy = enumParam(params, 'quy', ['TIEN_MAT', 'NGAN_HANG'] as const)
  const loaiPhieu = enumParam(params, 'loai', ['THU', 'CHI'] as const)
  const q = params.get('q')?.trim() || undefined
  const list = useSoQuyList({
    pageSize: 30,
    currentItem: (page - 1) * 30,
    tuNgay: range?.[0],
    denNgay: range?.[1],
    loaiQuy,
    loaiPhieu,
    q,
  })
  const huy = useHuyPhieuThuChi()
  const [creating, setCreating] = useState<'THU' | 'CHI' | null>(null)
  const meta = list.data?.meta

  const askCancel = (p: PhieuThuChi) => {
    let lyDo = ''
    modal.confirm({
      title: `Hủy ${p.maPhieu}?`,
      content: (
        <Input.TextArea
          rows={2}
          placeholder="Lý do (bắt buộc)"
          onChange={(e) => (lyDo = e.target.value)}
          autoFocus
        />
      ),
      okText: 'Hủy phiếu',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: async () => {
        if (!lyDo.trim()) {
          message.warning('Nhập lý do hủy')
          throw new Error('Thiếu lý do')
        }
        await huy.mutateAsync({ ma: p.maPhieu, lyDo })
        message.success(`Đã hủy ${p.maPhieu}`)
      },
    })
  }

  const columns: TableColumnsType<PhieuThuChi> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maPhieu',
      width: 100,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Thời gian',
      dataIndex: 'thoiDiem',
      width: 140,
      render: (v: string) => <DateText instant={v} />,
    },
    { title: 'Nhóm', dataIndex: 'nhomThuChi', width: 170, render: (v: NhomThuChi) => NHOM_THU_CHI_LABEL[v] },
    {
      title: 'Người nộp / nhận',
      ellipsis: true,
      render: (_: unknown, p) =>
        p.doiTac?.ten ?? (p.doiTac?.ma ? <span className="rs-mono">{p.doiTac.ma}</span> : '—'),
    },
    {
      title: 'Phương thức',
      dataIndex: 'phuongThuc',
      width: 110,
      render: (v: PhuongThucThanhToan) => PHUONG_THUC_LABEL[v],
    },
    {
      title: 'Quỹ',
      dataIndex: 'maCa',
      width: 110,
      render: (v: string | null) =>
        v ? (
          <span>
            Két ca <span className="rs-mono">{v}</span>
          </span>
        ) : (
          'Quỹ chung'
        ),
    },
    {
      title: 'Chứng từ',
      dataIndex: 'maChungTuLienQuan',
      width: 110,
      render: (v: string | null) => <ChungTuLink ma={v} />,
    },
    {
      title: 'Số tiền',
      width: 130,
      align: 'right',
      render: (_: unknown, p) => (
        <Typography.Text
          strong
          type={p.trangThai === 'DA_HUY' ? 'secondary' : p.loaiPhieu === 'CHI' ? 'danger' : undefined}
          delete={p.trangThai === 'DA_HUY'}
          className="rs-num"
        >
          {p.loaiPhieu === 'THU' ? '+' : '−'}
          {formatVnd(p.soTien)}
        </Typography.Text>
      ),
    },
    { title: 'Nội dung', dataIndex: 'ghiChu', ellipsis: true, render: (v: string | null) => v ?? '' },
    {
      title: '',
      width: 70,
      render: (_: unknown, p) =>
        p.trangThai === 'DA_HUY' ? (
          <BrandTag tone="neutral">Đã hủy</BrandTag>
        ) : p.nhapTay && can('SO_QUY_GHI') ? (
          <Button size="small" type="link" danger onClick={() => askCancel(p)}>
            Hủy
          </Button>
        ) : null,
    },
  ]

  return (
    <ListPageLayout
      title="Sổ quỹ"
      storageKey="so-quy"
      filters={
        <>
          <FilterSection title="Thời gian">
            <Radio.Group
              aria-label="Kỳ sổ quỹ"
              value={custom ? 'custom' : ky}
              onChange={(e) =>
                patch({
                  ky: e.target.value === 'month' ? undefined : (e.target.value as string),
                  tuNgay: undefined,
                  denNgay: undefined,
                })
              }
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                ...presets.map((p) => ({ value: p.value, label: p.label })),
                { value: 'custom', label: 'Tùy chọn', disabled: true },
              ]}
            />
            <DatePicker.RangePicker
              size="small"
              format="DD/MM/YYYY"
              style={{ marginTop: 8, width: '100%' }}
              value={range ? [dayjs(range[0]), dayjs(range[1])] : null}
              onChange={(r) =>
                r?.[0] && r[1]
                  ? patch({
                      ky: 'custom',
                      tuNgay: r[0].format('YYYY-MM-DD'),
                      denNgay: r[1].format('YYYY-MM-DD'),
                    })
                  : patch({ ky: undefined, tuNgay: undefined, denNgay: undefined })
              }
              aria-label="Khoảng ngày sổ quỹ"
            />
          </FilterSection>
          <FilterSection title="Quỹ">
            <Radio.Group
              aria-label="Lọc quỹ"
              value={loaiQuy ?? ''}
              onChange={(e) => patch({ quy: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tổng quỹ' },
                { value: 'TIEN_MAT', label: 'Tiền mặt (két ca + quỹ chung)' },
                { value: 'NGAN_HANG', label: 'Ngân hàng, thẻ, ví' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Loại phiếu">
            <Radio.Group
              aria-label="Lọc loại phiếu"
              value={loaiPhieu ?? ''}
              onChange={(e) => patch({ loai: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'THU', label: 'Phiếu thu' },
                { value: 'CHI', label: 'Phiếu chi' },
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
            placeholder="Mã phiếu, chứng từ, người nộp/nhận"
            aria-label="Tìm phiếu thu chi"
            style={{ width: 280 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          {can('SO_QUY_GHI') ? (
            <>
              <Button icon={<PlusCircleOutlined />} onClick={() => setCreating('THU')}>
                Lập phiếu thu
              </Button>
              <Button type="primary" icon={<MinusCircleOutlined />} onClick={() => setCreating('CHI')}>
                Lập phiếu chi
              </Button>
            </>
          ) : null}
        </>
      }
      summary={
        meta ? (
          <SummaryBar
            items={[
              { label: 'Quỹ đầu kỳ', value: <MoneyText value={meta.tongHop.quyDauKy} />, hidden: !range },
              { label: 'Tổng thu', value: <MoneyText value={meta.tongHop.tongThu} /> },
              { label: 'Tổng chi', value: <MoneyText value={meta.tongHop.tongChi} /> },
              {
                label: range ? 'Tồn cuối kỳ' : 'Tồn quỹ',
                value: <MoneyText value={meta.tongHop.tonCuoiKy} />,
              },
            ]}
          />
        ) : null
      }
      banner={
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>
          Tồn quỹ tính từ ngày khởi tạo hệ thống (đầu kỳ 0 ₫), chỉ gồm phiếu hoàn thành. Tiền đầu ca là tiền
          có sẵn trong két nên không ghi phiếu; tiền thừa/thiếu khi kết ca được ghi thành phiếu thu/chi khác
          của ca đó.
        </Typography.Text>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<PhieuThuChi>
          rowKey="maPhieu"
          size="middle"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 1250 }}
          pagination={{
            current: page,
            pageSize: 30,
            total: meta?.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Chưa có phiếu thu/chi trong kỳ này." />,
          }}
        />
      )}
      {creating ? <PhieuThuChiModal loai={creating} onClose={() => setCreating(null)} /> : null}
    </ListPageLayout>
  )
}
