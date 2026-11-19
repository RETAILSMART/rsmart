import { EditOutlined, ExportOutlined } from '@ant-design/icons'
import {
  Button,
  Descriptions,
  type DescriptionsProps,
  Flex,
  Result,
  Skeleton,
  Space,
  Table,
  type TableColumnsType,
  Tabs,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useCauHinh, useLichSuGia, useSanPham, useTheKho } from '../../api/hooks.ts'
import type { LichSuGiaDong, LoHangChiTiet, SanPhamChiTiet, TheKhoDong } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { BAO_QUAN_LABEL, LOAI_GIAO_DICH_LABEL, LOAI_HANG_LABEL, NGUON_GIA_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { compareDecimal, isPositiveDecimal } from '../../domain/decimal.ts'
import { type ExpiryRules, expiryRulesForSku, expiryStatus } from '../../domain/expiry.ts'
import { grossMarginBps } from '../../domain/pricing.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { SanPhamAiTab } from '../ai/SanPhamAiTab.tsx'
import { SanPhamFormDrawer } from './SanPhamFormDrawer.tsx'

const yesNo = (v: boolean) => (v ? 'Có' : 'Không')
const formatBps = (bps: number) => `${(bps / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`

function ThongTinTab({ sp, rules }: { sp: SanPhamChiTiet; rules: ExpiryRules | undefined }) {
  const hasCost = 'giaVonBinhQuan' in sp
  const items: DescriptionsProps['items'] = [
    { key: 'ma', label: 'Mã hàng', children: <span className="rs-mono">{sp.maSKU}</span> },
    {
      key: 'maCu',
      label: 'Mã cũ',
      children: sp.maSKUCu.length ? <span className="rs-mono">{sp.maSKUCu.join(', ')}</span> : '—',
    },
    { key: 'vach', label: 'Mã vạch', children: <span className="rs-mono">{sp.maVach}</span> },
    { key: 'plu', label: 'Mã PLU (cân)', children: sp.maPLU ?? '—' },
    {
      key: 'nhom',
      label: 'Nhóm hàng',
      children: sp.tenDanhMucCha ? `${sp.tenDanhMucCha} › ${sp.tenDanhMuc}` : sp.tenDanhMuc,
    },
    { key: 'th', label: 'Thương hiệu', children: sp.tenThuongHieu ?? 'Không thương hiệu' },
    { key: 'loai', label: 'Loại hàng', children: LOAI_HANG_LABEL[sp.loaiHang] },
    { key: 'dvt', label: 'Đơn vị cơ bản', children: sp.donVi.tenDonVi },
    { key: 'quyCach', label: 'Quy cách', children: sp.quyCach ?? '—' },
    { key: 'giaBan', label: 'Giá bán', children: <MoneyText value={sp.giaBan} /> },
  ]
  if (sp.loaiHang === 'COMBO') {
    // DMC-27: combo — thành phần + số bộ ghép được (không có tồn / lô riêng)
    items.push({
      key: 'thanhPhan',
      label: 'Thành phần combo',
      span: 'filled',
      children: (
        <span aria-label="Thành phần combo">
          {(sp.thanhPhanComboChiTiet ?? []).map((c, i) => (
            <span key={c.maSKU}>
              {i ? ' + ' : ''}
              <QtyText value={c.soLuong} unit={c.tenDonVi} /> {c.tenSanPham}
              {c.dangKinhDoanh ? '' : ' (ngừng kinh doanh)'}
            </span>
          ))}
          {sp.canhBaoCombo ? <Typography.Text type="danger"> — {sp.canhBaoCombo}</Typography.Text> : null}
          <br />
          <Typography.Text type="secondary">
            Có thể bán: <QtyText value={sp.soLuongCoTheBan} unit={sp.donVi.tenDonVi} /> (số bộ ghép được từ
            tồn thành phần)
          </Typography.Text>
        </span>
      ),
    })
    if (hasCost && sp.giaVonKiemSanBien !== undefined)
      items.push({
        key: 'giaVonCombo',
        label: 'Giá vốn combo',
        children: <MoneyText value={sp.giaVonKiemSanBien} />,
      })
  }
  if (hasCost && sp.loaiHang !== 'COMBO') {
    items.push(
      {
        key: 'giaVon',
        label: 'Giá vốn bình quân',
        children: sp.giaVonBinhQuan == null ? '—' : <MoneyText value={sp.giaVonBinhQuan} />,
      },
      {
        key: 'bien',
        label: 'Biên lãi gộp',
        children: sp.giaVonBinhQuan == null ? '—' : formatBps(grossMarginBps(sp.giaBan, sp.giaVonBinhQuan)),
      },
    )
  }
  items.push(
    { key: 'hsd', label: 'Theo dõi HSD', children: yesNo(sp.theoDoiHanSuDung) },
    {
      key: 'canhBao',
      label: 'Cảnh báo trước HSD',
      children: sp.theoDoiHanSuDung
        ? `${sp.soNgayCanhBaoHSD ?? rules?.soNgayCanhBaoHetHan ?? '…'} ngày${sp.soNgayCanhBaoHSD === null ? ' (theo cấu hình chung)' : ''}`
        : '—',
    },
    { key: 'deHong', label: 'Hàng dễ hỏng', children: yesNo(sp.deHong) },
    { key: 'baoQuan', label: 'Bảo quản', children: BAO_QUAN_LABEL[sp.dieuKienBaoQuan] },
    {
      key: 'tuoi',
      label: 'Giới hạn độ tuổi',
      children: sp.hanCheDoTuoi ? <BrandTag tone="orange">Từ {sp.hanCheDoTuoi} tuổi</BrandTag> : 'Không',
    },
    {
      key: 'thue',
      label: 'Thuế suất GTGT',
      children: sp.thueSuatGTGT === null ? '—' : `${sp.thueSuatGTGT}%`,
    },
    {
      key: 'kd',
      label: 'Trạng thái',
      children: sp.dangKinhDoanh ? (
        <BrandTag tone="green">Đang kinh doanh</BrandTag>
      ) : (
        <BrandTag tone="neutral">Ngừng kinh doanh</BrandTag>
      ),
    },
    {
      key: 'nguon',
      label: 'Nguồn dữ liệu',
      children:
        sp.loaiDuLieu === 'MO_PHONG' ? (
          <BrandTag tone="orange">Mô phỏng</BrandTag>
        ) : (
          <BrandTag tone="green">Thật</BrandTag>
        ),
    },
    { key: 'moTa', label: 'Mô tả', children: sp.moTa ?? '—', span: 'filled' },
  )
  return <Descriptions size="small" bordered column={{ xs: 1, md: 2, xl: 3 }} items={items} />
}

function DonViTab({ sp }: { sp: SanPhamChiTiet }) {
  const rows = [
    {
      maDonVi: sp.maDonVi,
      tenDonVi: sp.donVi.tenDonVi,
      heSoQuyDoi: '1',
      giaBan: sp.giaBan,
      maVach: sp.maVach,
      coBan: true,
    },
    ...sp.donViQuyDoi.map((d) => ({ ...d, coBan: false })),
  ]
  return (
    <Flex vertical gap={12}>
      <Table
        size="small"
        rowKey="maDonVi"
        pagination={false}
        dataSource={rows}
        columns={[
          {
            title: 'Đơn vị',
            render: (_: unknown, r) => (
              <Space size={6}>
                {r.tenDonVi}
                {r.coBan ? <BrandTag tone="green">Cơ bản</BrandTag> : null}
              </Space>
            ),
          },
          {
            title: 'Quy đổi',
            render: (_: unknown, r) =>
              r.coBan
                ? '—'
                : `1 ${r.tenDonVi.toLowerCase()} = ${formatQuantity(r.heSoQuyDoi)} ${sp.donVi.tenDonVi.toLowerCase()}`,
          },
          {
            title: 'Giá bán',
            dataIndex: 'giaBan',
            align: 'right',
            render: (v: number) => <MoneyText value={v} />,
          },
          {
            title: 'Mã vạch',
            dataIndex: 'maVach',
            render: (v: string) => <span className="rs-mono">{v}</span>,
          },
        ]}
      />
      {sp.maVachPhu.length ? (
        <Typography.Text type="secondary">
          Mã vạch phụ: <span className="rs-mono">{sp.maVachPhu.join(', ')}</span>
        </Typography.Text>
      ) : null}
    </Flex>
  )
}

function TonKhoTab({ sp, rules }: { sp: SanPhamChiTiet; rules: ExpiryRules | undefined }) {
  const today = useToday()
  const unit = sp.donVi.tenDonVi
  const hasCost = sp.lo.some((l) => 'giaNhap' in l)
  const stats: Array<{ label: string; value: string; tone?: string }> = [
    { label: 'Tồn kho', value: sp.tonKho.soLuongTon },
    { label: 'Có thể bán', value: sp.tonKho.soLuongCoTheBan },
    {
      label: 'Hết hạn chờ hủy',
      value: sp.soLuongHetHan,
      tone: isPositiveDecimal(sp.soLuongHetHan) ? BRAND.red : undefined,
    },
    { label: 'Đang giữ cho khách', value: sp.tonKho.soLuongDaGiuCho },
    { label: 'Đặt NCC chờ về', value: sp.tonKho.soLuongDatHangChoNhap },
  ]
  const columns: TableColumnsType<LoHangChiTiet> = [
    {
      title: 'Lô',
      dataIndex: 'maLoHang',
      width: 130,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Trạng thái',
      width: 190,
      render: (_: unknown, l) => {
        if (!rules) return '…'
        if (l.trangThai === 'TAM_KHOA') return <BrandTag tone="neutral">Tạm khóa</BrandTag>
        if (!isPositiveDecimal(l.soLuongTon)) return <BrandTag tone="neutral">Đã hết hàng</BrandTag>
        const status = expiryStatus(l.hanSuDung, today, rules)
        return (
          <Space size={6} wrap>
            <ExpiryTag status={status} hsd={l.hanSuDung} today={today} />
            {l.thuTuFefo === 1 ? (
              <Tooltip title="Theo FEFO, lô này được bán/xuất trước">
                <span>
                  <BrandTag tone="orange">Bán trước</BrandTag>
                </span>
              </Tooltip>
            ) : null}
            {status === 'HET_HAN' ? <Typography.Text type="danger">Chờ xuất hủy</Typography.Text> : null}
          </Space>
        )
      },
    },
    { title: 'HSD', dataIndex: 'hanSuDung', width: 110, render: (v: string | null) => <DateText date={v} /> },
    {
      title: 'NSX',
      dataIndex: 'ngaySanXuat',
      width: 110,
      render: (v: string | null) => <DateText date={v} />,
    },
    {
      title: 'Ngày nhập',
      dataIndex: 'ngayNhap',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    {
      title: 'Nhà cung cấp',
      dataIndex: 'tenNhaCungCap',
      ellipsis: true,
      render: (v: string | null) => v ?? '—',
    },
    {
      title: `Tồn / Nhập (${unit.toLowerCase()})`,
      align: 'right',
      width: 130,
      render: (_: unknown, l) => (
        <span className="rs-num">
          <strong>{formatQuantity(l.soLuongTon)}</strong> / {formatQuantity(l.soLuongNhap)}
        </span>
      ),
    },
  ]
  if (hasCost) {
    columns.push({
      title: 'Giá nhập',
      dataIndex: 'giaNhap',
      align: 'right',
      width: 110,
      render: (v: number | undefined) => (v === undefined ? '—' : <MoneyText value={v} />),
    })
  }
  return (
    <Flex vertical gap={12}>
      <Flex gap={12} wrap>
        {stats.map((s) => (
          <div
            key={s.label}
            style={{
              minWidth: 150,
              padding: '8px 12px',
              border: `1px solid ${BRAND.borderSecondary}`,
              borderRadius: 8,
              background: BRAND.surface,
            }}
          >
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {s.label}
            </Typography.Text>
            <div style={{ fontSize: 18, fontWeight: 600, color: s.tone }}>
              <QtyText value={s.value} unit={unit.toLowerCase()} />
            </div>
          </div>
        ))}
      </Flex>
      {!sp.theoDoiHanSuDung && sp.lo.length > 0 ? (
        <Typography.Text type="secondary">
          Hàng không theo dõi HSD — lô chỉ dùng để truy vết nhập hàng.
        </Typography.Text>
      ) : null}
      <Table
        size="small"
        rowKey="maLoHang"
        columns={columns}
        dataSource={sp.lo}
        pagination={sp.lo.length > 10 ? { pageSize: 10, size: 'small' } : false}
        scroll={{ x: 1000 }}
        locale={{ emptyText: <EmptyState title="Chưa có lô nào — hàng chưa từng được nhập" /> }}
      />
    </Flex>
  )
}

function TheKhoTab({ sp }: { sp: SanPhamChiTiet }) {
  const [page, setPage] = useState(1)
  const pageSize = 10
  const q = useTheKho(sp.maSKU, { pageSize, currentItem: (page - 1) * pageSize })
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const rows = q.data?.data ?? []
  const hasCost = rows.some((r) => 'giaVonDonVi' in r)
  const columns: TableColumnsType<TheKhoDong> = [
    {
      title: 'Thời điểm',
      dataIndex: 'thoiDiem',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    {
      title: 'Chứng từ',
      dataIndex: 'maChungTu',
      width: 110,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Loại giao dịch',
      dataIndex: 'loaiGiaoDich',
      render: (v: TheKhoDong['loaiGiaoDich']) => LOAI_GIAO_DICH_LABEL[v],
    },
    { title: 'Lô', dataIndex: 'maLoHang', render: (v: string) => <span className="rs-mono">{v}</span> },
    {
      title: 'Số lượng',
      dataIndex: 'soLuongThayDoi',
      align: 'right',
      render: (v: string) => {
        const positive = compareDecimal(v, '0') > 0
        return (
          <span className="rs-num" style={{ color: positive ? BRAND.green : BRAND.red, fontWeight: 600 }}>
            {positive ? '+' : ''}
            {formatQuantity(v)}
          </span>
        )
      },
    },
    {
      title: 'Tồn cuối',
      dataIndex: 'tonSauGiaoDich',
      align: 'right',
      render: (v: string) => <QtyText value={v} />,
    },
  ]
  if (hasCost) {
    columns.push(
      {
        title: 'Giá vốn',
        dataIndex: 'giaVonDonVi',
        align: 'right',
        render: (v: number | undefined) => (v === undefined ? '—' : <MoneyText value={v} />),
      },
      {
        title: 'Giá trị',
        dataIndex: 'giaTriThayDoi',
        align: 'right',
        render: (v: number | undefined) => (v === undefined ? '—' : <MoneyText value={v} />),
      },
    )
  }
  columns.push({ title: 'Người thực hiện', dataIndex: 'nguoiThucHien', width: 120 })
  return (
    <Table
      size="small"
      rowKey="thuTu"
      loading={q.isFetching}
      columns={columns}
      dataSource={rows}
      scroll={{ x: 900 }}
      pagination={{
        current: page,
        pageSize,
        total: q.data?.meta.total ?? 0,
        onChange: setPage,
        size: 'small',
        showTotal: (t) => `${t} bút toán`,
        hideOnSinglePage: true,
      }}
      locale={{ emptyText: <EmptyState title="Chưa có giao dịch kho nào" /> }}
    />
  )
}

function LichSuGiaTab({ sp }: { sp: SanPhamChiTiet }) {
  const q = useLichSuGia(sp.maSKU)
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  return (
    <Table<LichSuGiaDong>
      size="small"
      rowKey={(r) => `${r.maDonVi}-${r.hieuLucTu}`}
      loading={q.isPending}
      dataSource={q.data?.data ?? []}
      pagination={false}
      columns={[
        { title: 'Đơn vị', dataIndex: 'tenDonVi' },
        {
          title: 'Giá bán',
          dataIndex: 'giaBan',
          align: 'right',
          render: (v: number) => <MoneyText value={v} />,
        },
        { title: 'Hiệu lực từ', dataIndex: 'hieuLucTu', render: (v: string) => <DateText instant={v} /> },
        {
          title: 'Đến',
          dataIndex: 'hieuLucDen',
          render: (v: string | null) =>
            v ? <DateText instant={v} /> : <BrandTag tone="green">Đang áp dụng</BrandTag>,
        },
        { title: 'Nguồn', dataIndex: 'nguon', render: (v: LichSuGiaDong['nguon']) => NGUON_GIA_LABEL[v] },
        { title: 'Ghi chú', dataIndex: 'ghiChu', render: (v: string | null) => v ?? '—' },
      ]}
      locale={{ emptyText: <EmptyState title="Chưa có lịch sử giá" /> }}
    />
  )
}

/** Chi tiết một hàng hóa dạng tab — dùng cả khi mở rộng dòng trong danh sách lẫn trang /hang-hoa/:maSKU. */
export function SanPhamDetail({ maSKU, embedded = false }: { maSKU: string; embedded?: boolean }) {
  const q = useSanPham(maSKU)
  const cauHinh = useCauHinh()
  const { can } = usePermissions()
  const [editing, setEditing] = useState(false)
  const rules = cauHinh.data
    ? {
        soNgayCanhBaoHetHan: cauHinh.data.tonKho.soNgayCanhBaoHetHan,
        soNgayNgungBanTruocHSD: cauHinh.data.tonKho.soNgayNgungBanTruocHSD,
      }
    : undefined
  if (q.isPending) return <Skeleton active paragraph={{ rows: 5 }} />
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.status === 404) {
      return <Result status="404" title="Không tìm thấy hàng hóa" subTitle={q.error.message} />
    }
    return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  }
  const sp = q.data
  const rulesForSku = rules ? expiryRulesForSku(rules, sp.soNgayCanhBaoHSD) : undefined
  return (
    <>
      <SanPhamFormDrawer open={editing} sanPham={sp} onClose={() => setEditing(false)} />
      <Tabs
        size="small"
        tabBarExtraContent={
          <Space size={12}>
            {can('HANG_HOA_SUA') ? (
              <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(true)}>
                Sửa
              </Button>
            ) : null}
            {embedded ? (
              <Link to={`/hang-hoa/${encodeURIComponent(sp.maSKU)}`}>
                <ExportOutlined /> Mở trang chi tiết
              </Link>
            ) : null}
          </Space>
        }
        items={[
          { key: 'thong-tin', label: 'Thông tin', children: <ThongTinTab sp={sp} rules={rulesForSku} /> },
          { key: 'don-vi', label: 'Đơn vị & mã vạch', children: <DonViTab sp={sp} /> },
          {
            key: 'ton-kho',
            label: `Tồn kho & lô (${sp.lo.length})`,
            children: <TonKhoTab sp={sp} rules={rulesForSku} />,
          },
          { key: 'the-kho', label: 'Thẻ kho', children: <TheKhoTab sp={sp} /> },
          { key: 'lich-su-gia', label: 'Lịch sử giá', children: <LichSuGiaTab sp={sp} /> },
          ...(can('AI_XEM') ? [{ key: 'ai', label: 'AI', children: <SanPhamAiTab maSKU={sp.maSKU} /> }] : []),
        ]}
      />
    </>
  )
}
