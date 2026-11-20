/**
 * Theo dõi chạy thử tại cửa hàng (Phase 7, DMC-25): chỉ tiêu so với mục tiêu (bán 5 món, lệch tồn, mặt hàng có giao dịch,
 * số ngày bán thật) + chỉ số theo dõi (hủy hàng, khách hỏi mà hết hàng, phản hồi đề xuất AI) theo tuần.
 */
import { DownloadOutlined, EditOutlined } from '@ant-design/icons'
import {
  App,
  Button,
  Card,
  Col,
  Flex,
  Form,
  InputNumber,
  Modal,
  Progress,
  Row,
  Skeleton,
  Table,
  Tag,
  Typography,
} from 'antd'
import { useState } from 'react'
import { useBaoCaoChayThu, useDoiMucTieuChayThu } from '../../api/hooks.ts'
import type {
  ChiTieuChayThu,
  ChuanBiMoBan,
  KetQuaChiTieu,
  MucTieuChayThu,
  TuanChayThu,
} from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { MoneyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { xlsxFromRows } from '../../domain/bangTinh.ts'
import { formatLocalDate } from '../../domain/date.ts'

const KET_QUA: Record<KetQuaChiTieu, { color: string; label: string }> = {
  DAT: { color: 'success', label: 'Đạt' },
  CHUA_DAT: { color: 'error', label: 'Chưa đạt' },
  THEO_DOI: { color: 'processing', label: 'Theo dõi' },
  CHUA_CO_DU_LIEU: { color: 'default', label: 'Chưa có dữ liệu' },
}

const dash = (v: number | string | null | undefined, suffix = '') =>
  v === null || v === undefined ? '—' : `${v}${suffix}`

function ChiTieuCard({ c }: { c: ChiTieuChayThu }) {
  const k = KET_QUA[c.ketQua]
  return (
    <Card size="small" style={{ height: '100%' }} data-testid={`chi-tieu-${c.ma}`}>
      <Flex justify="space-between" align="start" gap={8}>
        <Typography.Text type="secondary">{c.ten}</Typography.Text>
        <Tag color={k.color}>{k.label}</Tag>
      </Flex>
      <Typography.Title level={4} style={{ margin: '4px 0' }}>
        {c.giaTri ?? '—'}
      </Typography.Title>
      {c.mucTieu ? <Typography.Text strong>Mục tiêu: {c.mucTieu}</Typography.Text> : null}
      <Typography.Paragraph type="secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
        {c.ghiChu}
      </Typography.Paragraph>
    </Card>
  )
}

/** Danh sách còn thiếu → .xlsx cùng tên cột với file đếm tồn: điền xong tải lên Tồn đầu kỳ và Mã vạch & giá từ file. */
function taiDanhSachConThieu(c: ChuanBiMoBan) {
  const bytes = xlsxFromRows(
    [
      [
        'Nhóm hàng',
        'Mã hàng',
        'Tên hàng',
        'Đơn vị',
        'Còn thiếu',
        'Số lượng',
        'Hạn sử dụng (dd/mm/yyyy)',
        'Ngày sản xuất (dd/mm/yyyy)',
        'Giá vốn (VND)',
        'Mã vạch thật (quét)',
        'Giá bán (VND)',
        'Giá bán hiện tại',
        'Theo dõi HSD',
      ],
      ...c.conThieu.map((r) => [
        r.nhomHang,
        r.maSKU,
        r.tenSanPham,
        r.maDonVi,
        [r.thieuTon && 'tồn', r.thieuGia && 'giá', r.thieuMaVach && 'mã vạch'].filter(Boolean).join(', '),
        null,
        null,
        null,
        null,
        null,
        null,
        r.giaBan,
        r.theoDoiHanSuDung ? 'Có' : 'Không',
      ]),
    ],
    'Con thieu',
  )
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'chuan_bi_con_thieu.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ChuanBiCard({ c }: { c: ChuanBiMoBan }) {
  const tong = c.soMatHangDangBan || 1
  const thanh = (ten: string, n: number, testId: string) => (
    <div data-testid={testId}>
      <Flex justify="space-between">
        <Typography.Text>{ten}</Typography.Text>
        <Typography.Text strong>
          {n.toLocaleString('vi-VN')} / {c.soMatHangDangBan.toLocaleString('vi-VN')}
        </Typography.Text>
      </Flex>
      <Progress
        percent={Math.floor((n / tong) * 100)}
        size="small"
        status={n >= tong ? 'success' : 'active'}
      />
    </div>
  )
  return (
    <Card
      size="small"
      title="Chuẩn bị mở bán (mặt hàng đang kinh doanh)"
      extra={
        c.conThieu.length ? (
          <Button size="small" icon={<DownloadOutlined />} onClick={() => taiDanhSachConThieu(c)}>
            Danh sách còn thiếu ({c.conThieu.length.toLocaleString('vi-VN')})
          </Button>
        ) : (
          <Tag color="success">Đủ</Tag>
        )
      }
    >
      <Row gutter={[24, 8]}>
        <Col xs={24} md={8}>
          {thanh('Đã có tồn (đếm thực tế)', c.coTon, 'chuan-bi-ton')}
        </Col>
        <Col xs={24} md={8}>
          {thanh('Giá bán đã xác minh', c.daXacMinhGia, 'chuan-bi-gia')}
        </Col>
        <Col xs={24} md={8}>
          {thanh('Có mã vạch thật (hoặc mã cân)', c.coMaVachThat, 'chuan-bi-ma-vach')}
        </Col>
      </Row>
      <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12 }}>
        Danh sách còn thiếu có cùng tên cột với file đếm tồn: điền số lượng / hạn sử dụng rồi tải lên Hàng hóa
        › Tồn đầu kỳ; điền mã vạch thật / giá bán rồi tải lên Hàng hóa › Mã vạch &amp; giá từ file. Mặt hàng
        không bán: tắt “Đang kinh doanh” để không tính.
      </Typography.Paragraph>
    </Card>
  )
}

function MucTieuModal({
  open,
  value,
  onClose,
}: {
  open: boolean
  value: MucTieuChayThu
  onClose: () => void
}) {
  const [form] = Form.useForm<MucTieuChayThu>()
  const save = useDoiMucTieuChayThu()
  const { message } = App.useApp()
  const submit = async () => {
    const v = await form.validateFields()
    try {
      await save.mutateAsync(v)
      void message.success('Đã lưu mục tiêu chạy thử')
      onClose()
    } catch (e) {
      void message.error(e instanceof Error ? e.message : 'Không lưu được')
    }
  }
  const field = (name: keyof MucTieuChayThu, label: string, min: number, max: number, suffix: string) => (
    <Form.Item name={name} label={label} rules={[{ required: true, type: 'integer', min, max }]}>
      <InputNumber min={min} max={max} precision={0} addonAfter={suffix} style={{ width: 200 }} />
    </Form.Item>
  )
  return (
    <Modal
      open={open}
      title="Mục tiêu chạy thử"
      okText="Lưu"
      cancelText="Hủy"
      onOk={() => void submit()}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={value} preserve={false}>
        {field('giayBan5Mon', 'Thời gian bán 5 món tối đa', 5, 600, 'giây')}
        {field('lechTonToiDaPhanTram', 'Lệch tồn khi kiểm kê tối đa (theo giá trị)', 0, 100, '%')}
        {field(
          'tyLeMatHangCoGiaoDichPhanTram',
          'Tỷ lệ mặt hàng đang bán có giao dịch tối thiểu',
          0,
          100,
          '%',
        )}
        {field('soNgayBanThatToiThieu', 'Số ngày bán thật tối thiểu', 1, 365, 'ngày')}
      </Form>
    </Modal>
  )
}

export function ChayThuPage() {
  const q = useBaoCaoChayThu()
  const { can } = usePermissions()
  const [sua, setSua] = useState(false)
  const d = q.data
  const xemGiaVon = can('GIA_VON_XEM')
  return (
    <PageContainer
      title="Theo dõi chạy thử"
      description="Chạy thử tại cửa hàng: các chỉ tiêu so với mục tiêu, theo tuần. Số liệu tính từ hóa đơn, kiểm kho, xuất hủy và phản hồi đề xuất AI thật."
      extra={
        can('CAU_HINH_SUA') && d ? (
          <Button icon={<EditOutlined />} onClick={() => setSua(true)}>
            Sửa mục tiêu
          </Button>
        ) : null
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? (
        <Skeleton active />
      ) : d ? (
        <Flex vertical gap={12}>
          <Card size="small">
            {d.batDau ? (
              <Typography.Text>
                Bán thật từ <b>{formatLocalDate(d.batDau)}</b> — {d.soNgayBanThat} ngày ({d.soNgayCoBan} ngày
                có hóa đơn).{' '}
                {d.ngayToiHuanLuyenAi > 0
                  ? `Còn ${d.ngayToiHuanLuyenAi} ngày có hóa đơn nữa thì AI đủ 90 ngày để huấn luyện lại trên dữ liệu thật.`
                  : 'Đã đủ 90 ngày hóa đơn thật để AI huấn luyện lại.'}
              </Typography.Text>
            ) : (
              <Typography.Text>
                Chưa có hóa đơn bán thật. Nhập tồn đầu kỳ (Hàng hóa › Tồn đầu kỳ) rồi mở ca bán — số liệu sẽ
                hiện ở đây từ hóa đơn đầu tiên.
              </Typography.Text>
            )}
          </Card>
          <ChuanBiCard c={d.chuanBi} />
          <Row gutter={[12, 12]}>
            {d.chiTieu.map((c) => (
              <Col key={c.ma} xs={24} sm={12} lg={8} xl={6}>
                <ChiTieuCard c={c} />
              </Col>
            ))}
          </Row>
          <Card size="small" title="Theo tuần (thứ Hai – Chủ nhật)">
            <Table<TuanChayThu>
              size="small"
              rowKey="tu"
              dataSource={d.theoTuan}
              pagination={false}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'Chưa có hóa đơn bán thật' }}
              columns={[
                {
                  title: 'Tuần',
                  key: 'tuan',
                  render: (_, r) => `${formatLocalDate(r.tu)} – ${formatLocalDate(r.den)}`,
                },
                { title: 'Hóa đơn', dataIndex: 'soHoaDon', align: 'right' },
                {
                  title: 'Giây / hóa đơn (trung vị)',
                  key: 'giay',
                  align: 'right',
                  render: (_, r) =>
                    r.soHoaDonCoDo ? `${dash(r.giayMoiHoaDonTrungVi)} (${r.soHoaDonCoDo} đo)` : '—',
                },
                {
                  title: '5 món (ước tính)',
                  key: 'g5',
                  align: 'right',
                  render: (_, r) => dash(r.giay5MonUocTinh, ' giây'),
                },
                {
                  title: 'Lệch tồn',
                  key: 'lech',
                  align: 'right',
                  render: (_, r) =>
                    r.soPhieuKiemKho
                      ? `${dash(r.lechTonPhanTram === null ? null : String(r.lechTonPhanTram).replace('.', ','), '%')} (${r.soPhieuKiemKho} phiếu)`
                      : '—',
                },
                {
                  title: 'Hủy hàng',
                  key: 'huy',
                  align: 'right',
                  render: (_, r) =>
                    r.soPhieuHuy ? (
                      <span>
                        {r.soPhieuHuy} phiếu
                        {xemGiaVon && r.giaTriHuy !== undefined ? (
                          <>
                            {' · '}
                            <MoneyText value={r.giaTriHuy} />
                          </>
                        ) : null}
                      </span>
                    ) : (
                      '0'
                    ),
                },
                { title: 'Khách hỏi hết hàng', dataIndex: 'khachHoiHetHang', align: 'right' },
                {
                  title: 'Đề xuất AI (duyệt / sửa / từ chối)',
                  key: 'ai',
                  align: 'right',
                  render: (_, r) => `${r.deXuatDuyet} / ${r.deXuatSua} / ${r.deXuatTuChoi}`,
                },
              ]}
            />
          </Card>
          {d.lyDoTuChoiAi.length ? (
            <Card size="small" title="Lý do sửa / từ chối đề xuất AI">
              <Table
                size="small"
                rowKey="lyDo"
                dataSource={d.lyDoTuChoiAi}
                pagination={false}
                columns={[
                  { title: 'Lý do', dataIndex: 'lyDo' },
                  { title: 'Số lần', dataIndex: 'soLan', align: 'right', width: 100 },
                ]}
              />
            </Card>
          ) : null}
          <MucTieuModal open={sua} value={d.mucTieu} onClose={() => setSua(false)} />
        </Flex>
      ) : null}
    </PageContainer>
  )
}
