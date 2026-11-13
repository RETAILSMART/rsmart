import { CheckOutlined, PlusOutlined, SaveOutlined, WarningOutlined } from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Input,
  Space,
  Table,
  type TableColumnsType,
  Tooltip,
  Typography,
} from 'antd'
import { useState } from 'react'
import { useCauHinh, useSanPhamList } from '../../api/hooks.ts'
import type { SanPhamListItem } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { WCAG_AA_TEXT, contrastRatio } from '../../app/contrast.ts'
import { useToday } from '../../app/useToday.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { CtaButton } from '../../components/CtaButton.tsx'
import { ExpiryTag } from '../../components/ExpiryTag.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { formatLocalDate } from '../../domain/date.ts'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { expiryStatus } from '../../domain/expiry.ts'
import { formatQuantity } from '../../domain/uom.ts'

const PAGE_SIZE = 20

const SWATCHES: Array<{ name: string; hex: string; usage: string; whiteText?: boolean }> = [
  {
    name: 'Xanh lá chính',
    hex: BRAND.green,
    usage: 'Nút chính, menu đang chọn, link, trạng thái tốt',
    whiteText: true,
  },
  { name: 'Xanh lá (hover)', hex: BRAND.greenHover, usage: 'Nút chính khi rê chuột', whiteText: true },
  { name: 'Xanh nhạt', hex: BRAND.greenBg, usage: 'Dòng đang chọn, nền nhãn "Còn hạn"' },
  { name: 'Cam nhấn', hex: BRAND.orange, usage: 'Nút "Bán hàng", khuyến mại, sắp hết hạn', whiteText: true },
  { name: 'Cam (hover)', hex: BRAND.orangeHover, usage: 'Nút cam khi rê chuột', whiteText: true },
  { name: 'Cam sáng', hex: BRAND.orangeBright, usage: 'Chỉ viền/icon/chấm trang trí — không đặt chữ lên' },
  { name: 'Cam nhạt', hex: BRAND.orangeBg, usage: 'Nền nhãn "Sắp hết hạn", khuyến mại' },
  { name: 'Đỏ', hex: BRAND.red, usage: 'Hết hạn, lỗi, xóa', whiteText: true },
  { name: 'Xanh thông tin', hex: BRAND.info, usage: 'Thông báo thông tin', whiteText: true },
  { name: 'Chữ chính', hex: BRAND.text, usage: 'Nội dung', whiteText: true },
  { name: 'Chữ phụ', hex: BRAND.textSecondary, usage: 'Mô tả, chú thích, chữ gợi ý', whiteText: true },
  { name: 'Nền trang', hex: BRAND.bgLayout, usage: 'Nền phía sau các thẻ trắng' },
  { name: 'Trắng', hex: BRAND.surface, usage: 'Header, menu, thẻ, bảng (màu chủ đạo)' },
]

function ratioText(fg: string, bg: string): string {
  return contrastRatio(fg, bg).toFixed(2).replace('.', ',')
}

function Swatch({ name, hex, usage, whiteText }: (typeof SWATCHES)[number]) {
  const fg = whiteText ? BRAND.surface : BRAND.text
  const ratio = contrastRatio(fg, hex)
  return (
    <div
      style={{
        border: `1px solid ${BRAND.borderSecondary}`,
        borderRadius: 8,
        overflow: 'hidden',
        background: BRAND.surface,
      }}
    >
      <div
        style={{
          height: 64,
          background: hex,
          color: fg,
          display: 'flex',
          alignItems: 'flex-end',
          padding: '6px 10px',
          fontWeight: 600,
        }}
      >
        {hex}
      </div>
      <div style={{ padding: '8px 10px' }}>
        <Typography.Text strong>{name}</Typography.Text>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '2px 0 4px' }}>
          {usage}
        </Typography.Paragraph>
        <Typography.Text style={{ fontSize: 12 }}>
          Chữ {whiteText ? 'trắng' : 'đen'}: {ratioText(fg, hex)}:1{' '}
          {ratio >= WCAG_AA_TEXT ? (
            <CheckOutlined style={{ color: BRAND.green }} aria-label="đạt chuẩn" />
          ) : (
            <WarningOutlined style={{ color: BRAND.orange }} aria-label="không dùng cho chữ" />
          )}
        </Typography.Text>
      </div>
    </div>
  )
}

function ProductTable() {
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const today = useToday()
  const cauHinh = useCauHinh()
  const list = useSanPhamList({ pageSize: PAGE_SIZE, currentItem: (page - 1) * PAGE_SIZE, q })
  const rules = cauHinh.data?.tonKho

  const columns: TableColumnsType<SanPhamListItem> = [
    {
      title: 'Mã hàng',
      dataIndex: 'maSKU',
      width: 104,
      render: (v: string) => <span className="rs-mono">{v}</span>,
    },
    {
      title: 'Tên hàng',
      dataIndex: 'tenSanPham',
      render: (_: unknown, r) => (
        <div>
          <Space size={6} wrap>
            <Typography.Text>{r.tenSanPham}</Typography.Text>
            {r.hanCheDoTuoi ? <BrandTag tone="orange">Từ {r.hanCheDoTuoi} tuổi</BrandTag> : null}
          </Space>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            {r.tenThuongHieu ?? 'Không thương hiệu'} · <span className="rs-mono">{r.maVach}</span>
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Nhóm hàng',
      dataIndex: 'tenDanhMuc',
      width: 200,
      render: (_: unknown, r) => (
        <Tooltip title={r.tenDanhMucCha ? `${r.tenDanhMucCha} › ${r.tenDanhMuc}` : r.tenDanhMuc}>
          <span>{r.tenDanhMuc}</span>
        </Tooltip>
      ),
    },
    {
      title: 'Đơn vị',
      width: 150,
      render: (_: unknown, r) => (
        <div>
          {r.donVi.tenDonVi}
          {r.donViQuyDoi.map((d) => (
            <Typography.Text key={d.maDonVi} type="secondary" style={{ display: 'block', fontSize: 12 }}>
              {d.tenDonVi} = {formatQuantity(d.heSoQuyDoi)} {r.donVi.tenDonVi.toLowerCase()}
            </Typography.Text>
          ))}
        </div>
      ),
    },
    {
      title: 'Giá bán',
      dataIndex: 'giaBan',
      align: 'right',
      width: 120,
      render: (v: number) => <MoneyText value={v} />,
    },
    {
      title: 'Tồn kho',
      dataIndex: 'soLuongTon',
      align: 'right',
      width: 110,
      render: (v: string) =>
        isPositiveDecimal(v) ? <QtyText value={v} /> : <BrandTag tone="neutral">Hết hàng</BrandTag>,
    },
    {
      title: 'HSD sớm nhất',
      dataIndex: 'hsdSomNhat',
      width: 210,
      render: (v: string | null, r) => {
        if (!rules) return '…'
        // 3 trường hợp khác nhau: không theo dõi HSD / theo dõi nhưng chưa có lô còn hàng / có lô (tính trạng thái)
        if (!r.theoDoiHanSuDung) return <ExpiryTag status="KHONG_THEO_DOI" hsd={null} today={today} />
        if (!v) {
          return (
            <Tooltip title="Sản phẩm có theo dõi HSD nhưng hiện chưa có lô nào còn hàng">
              <span>
                <BrandTag tone="neutral">Chưa có lô</BrandTag>
              </span>
            </Tooltip>
          )
        }
        return (
          <Space size={8}>
            <ExpiryTag status={expiryStatus(v, today, rules)} hsd={v} today={today} />
            <DateText date={v} />
          </Space>
        )
      },
    },
  ]

  return (
    <Card
      title="Bảng dữ liệu mẫu — hàng hóa thật từ database"
      extra={
        <Input.Search
          allowClear
          placeholder="Tìm tên (gõ không dấu được), mã hàng, mã vạch…"
          aria-label="Tìm hàng hóa"
          style={{ width: 360 }}
          onSearch={(value) => {
            setQ(value.trim())
            setPage(1)
          }}
        />
      }
    >
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        Dữ liệu demo (<code>MO_PHONG</code>) qua API giả lập <code>GET /api/v1/san-pham</code>. Trạng thái hạn
        dùng tính theo ngày <strong>{formatLocalDate(today)}</strong> (giờ Việt Nam) và quy tắc trong Cấu hình
        {rules ? ` (cảnh báo trước ${rules.soNgayCanhBaoHetHan} ngày)` : ''}.
      </Typography.Paragraph>
      {list.isError ? (
        <Alert
          type="error"
          showIcon
          title="Không tải được danh sách hàng hóa"
          description={list.error.message}
        />
      ) : (
        <Table<SanPhamListItem>
          rowKey="maSKU"
          size="small"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            showTotal: (total) => `${total.toLocaleString('vi-VN')} sản phẩm`,
            onChange: setPage,
          }}
        />
      )}
    </Card>
  )
}

export function GiaoDienPage() {
  const today = useToday()
  return (
    <PageContainer
      title="Giao diện & màu sắc"
      description="Trang kiểm tra nhận diện RSMart (Phase 0): duyệt màu, nút, nhãn, kiểu chữ và định dạng trước khi xây các màn hình nghiệp vụ."
    >
      <Card title="Màu thương hiệu — trắng chủ đạo, xanh lá & cam">
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}
        >
          {SWATCHES.map((s) => (
            <Swatch key={s.hex + s.name} {...s} />
          ))}
        </div>
      </Card>

      <Card title="Nút bấm">
        <Space wrap size={12}>
          <Button type="primary" icon={<SaveOutlined />}>
            Lưu
          </Button>
          <CtaButton />
          <Button>Hủy</Button>
          <Button type="dashed" icon={<PlusOutlined />}>
            Thêm dòng
          </Button>
          <Button type="link">Xem chi tiết</Button>
          <Button danger>Xóa</Button>
          <Button type="primary" danger>
            Xuất hủy
          </Button>
          <Button type="primary" loading>
            Đang lưu
          </Button>
          <Button disabled>Không khả dụng</Button>
        </Space>
      </Card>

      <Card title="Nhãn trạng thái">
        <Space wrap size={12}>
          <ExpiryTag status="HET_HAN" hsd="2026-11-10" today={today} />
          <ExpiryTag status="SAP_HET_HAN" hsd={null} today={today} />
          <ExpiryTag status="CON_HAN" hsd={null} today={today} />
          <ExpiryTag status="KHONG_THEO_DOI" hsd={null} today={today} />
          <BrandTag tone="orange">Khuyến mại</BrandTag>
          <BrandTag tone="green">Đang kinh doanh</BrandTag>
          <BrandTag tone="neutral">Ngừng kinh doanh</BrandTag>
          <BrandTag tone="red">Hết hàng</BrandTag>
        </Space>
      </Card>

      <Card title="Kiểu chữ (Be Vietnam Pro — hỗ trợ đầy đủ tiếng Việt)">
        <Typography.Title level={1} style={{ marginTop: 0 }}>
          Tiêu đề 1 — Siêu thị mini RSMart
        </Typography.Title>
        <Typography.Title level={3}>Tiêu đề 3 — Báo cáo cuối ngày</Typography.Title>
        <Typography.Title level={5}>Tiêu đề 5 — Nhóm hàng Sữa & Sản phẩm từ sữa</Typography.Title>
        <Typography.Paragraph>
          Nội dung: Đặng Thị Huyền Trang mua 3 hộp sữa tươi, 1 lốc sữa chua và 2 kg cam sành; thanh toán bằng
          chuyển khoản lúc 21:45.
        </Typography.Paragraph>
        <Typography.Text type="secondary">
          Chữ phụ: dùng cho mô tả, chú thích, thông tin bổ sung.
        </Typography.Text>
      </Card>

      <Card title="Định dạng dữ liệu">
        <Descriptions column={2} size="small" bordered>
          <Descriptions.Item label="Tiền (số nguyên VND)">
            <Space size={16}>
              <MoneyText value={12000} />
              <MoneyText value={1225000} />
              <MoneyText value={-50000} />
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="Số lượng theo đơn vị">
            <Space size={16}>
              <QtyText value="49" unit="lon" />
              <QtyText value="1250.5" unit="kg" />
              <QtyText value="0.375" unit="kg" />
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="Ngày (HSD, ngày nghiệp vụ)">
            <DateText date="2027-03-03" />
          </Descriptions.Item>
          <Descriptions.Item label="Thời điểm (giờ Việt Nam)">
            <DateText instant="2026-11-11T17:00:00.000Z" />{' '}
            <Typography.Text type="secondary">(= 2026-11-11T17:00Z)</Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label="Hôm nay (giờ Việt Nam)" span={2}>
            <DateText date={today} />
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <ProductTable />
    </PageContainer>
  )
}
