import {
  App,
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Input,
  Result,
  Select,
  Skeleton,
  Table,
  Typography,
} from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useCaHienTai, useKetCa, useNguoiDuyetKetCa } from '../../api/hooks.ts'
import { type CaLamViec, PHUONG_THUC_THANH_TOAN } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { ENV } from '../../config/env.ts'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { formatVnd } from '../../domain/money.ts'
import { useOfflineQueue, useOfflineSync } from './useOffline.ts'

function ShiftSummary({ ca }: { ca: CaLamViec }) {
  return (
    <Flex vertical gap={12}>
      <Descriptions
        size="small"
        bordered
        column={{ xs: 1, md: 2 }}
        items={[
          { label: 'Ca', children: <span className="rs-mono">{ca.maCa}</span> },
          { label: 'Thu ngân', children: ca.tenNguoiDung },
          { label: 'Mở ca', children: <DateText instant={ca.thoiDiemMo} /> },
          { label: 'Kết ca', children: <DateText instant={ca.thoiDiemDong} /> },
          { label: 'Số hóa đơn', children: ca.soHoaDon },
          { label: 'Doanh thu (khách trả)', children: <MoneyText value={ca.doanhThu} /> },
          { label: 'Phiếu trả hàng', children: `${ca.soPhieuTra} phiếu · hoàn ${formatVnd(ca.tienHoan)}` },
        ]}
      />
      <Table
        size="small"
        pagination={false}
        rowKey="pt"
        dataSource={PHUONG_THUC_THANH_TOAN.map((pt) => ({
          pt,
          label: PHUONG_THUC_LABEL[pt],
          soTien: ca.theoPhuongThuc[pt],
        }))}
        columns={[
          { title: 'Phương thức', dataIndex: 'label' },
          {
            title: 'Đã thu',
            dataIndex: 'soTien',
            align: 'right',
            render: (v: number) => <MoneyText value={v} />,
          },
        ]}
      />
      <Descriptions
        size="small"
        bordered
        column={1}
        title="Đối chiếu tiền mặt trong két"
        items={[
          { label: 'Tiền đầu ca', children: <MoneyText value={ca.tienDauCa} /> },
          { label: '+ Tiền mặt thu', children: <MoneyText value={ca.tienMatThuTrongCa} /> },
          { label: '− Tiền mặt chi (hoàn trả hàng)', children: <MoneyText value={ca.tienMatChiTrongCa} /> },
          {
            label: '= Tiền mặt dự kiến',
            children: (
              <strong>
                <MoneyText value={ca.tienCuoiCaDuKien} />
              </strong>
            ),
          },
          ...(ca.tienCuoiCaThucTe === null
            ? []
            : [
                { label: 'Tiền đếm thực tế', children: <MoneyText value={ca.tienCuoiCaThucTe} /> },
                {
                  label: 'Chênh lệch',
                  children: (
                    <span style={{ color: ca.chenhLech ? BRAND.red : BRAND.green, fontWeight: 600 }}>
                      {formatVnd(ca.chenhLech ?? 0)}
                      {ca.nguoiDuyet ? ` · duyệt bởi ${ca.nguoiDuyet}` : ''}
                    </span>
                  ),
                },
              ]),
        ]}
      />
    </Flex>
  )
}

/** /ban-hang/ket-ca — kết ca, đối chiếu tiền mặt (CLAUDE.md §8.7). */
export function KetCaPage() {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const perm = usePermissions()
  const { can } = perm
  // Hóa đơn bán offline phải ghi xong vào ca trước khi kết ca (tiền mặt dự kiến tính từ hóa đơn đã ghi)
  const userKey = perm.taiKhoan?.nguoiDung.maNguoiDung ?? ''
  const offline = useOfflineQueue(userKey).snap
  useOfflineSync(userKey)
  const conHoaDonOffline = offline.hangDoi.length
  const q = useCaHienTai()
  const ketCa = useKetCa()
  const duyet = useNguoiDuyetKetCa()
  const [thucTe, setThucTe] = useState<number | null>(null)
  const [ghiChu, setGhiChu] = useState('')
  const [nguoiDuyet, setNguoiDuyet] = useState<string>()
  // Mật khẩu người duyệt chỉ giữ trong bộ nhớ của trang, gửi một lần khi kết ca (không lưu, không log)
  const [matKhauDuyet, setMatKhauDuyet] = useState('')
  const canMatKhau = !ENV.useMock
  const [closed, setClosed] = useState<CaLamViec | null>(null)

  if (closed) {
    return (
      <Flex justify="center">
        <Card style={{ width: 720 }}>
          <Result
            status="success"
            title={`Đã kết ca ${closed.maCa}`}
            extra={
              <Button type="primary" onClick={() => navigate('/ban-hang')}>
                Mở ca mới
              </Button>
            }
          />
          <ShiftSummary ca={closed} />
        </Card>
      </Flex>
    )
  }
  if (q.isPending) return <Skeleton active />
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  const ca = q.data
  if (!ca) {
    return (
      <Result
        title="Chưa mở ca"
        subTitle="Không có ca nào đang mở."
        extra={
          <Button type="primary" onClick={() => navigate('/ban-hang')}>
            Về màn hình bán hàng
          </Button>
        }
      />
    )
  }
  const chenhLech = thucTe === null ? null : thucTe - ca.tienCuoiCaDuKien
  const needApprover = chenhLech !== null && chenhLech !== 0 && !can('KET_CA_DUYET')
  const canSubmit =
    !conHoaDonOffline &&
    thucTe !== null &&
    (!chenhLech || (ghiChu.trim() && (!needApprover || (nguoiDuyet && (!canMatKhau || matKhauDuyet)))))

  const submit = () =>
    modal.confirm({
      title: `Kết ca ${ca.maCa}?`,
      content:
        chenhLech === 0
          ? 'Tiền mặt khớp. Sau khi kết ca sẽ không bán thêm vào ca này.'
          : `Chênh lệch ${formatVnd(chenhLech ?? 0)} sẽ được ghi lại kèm người duyệt.`,
      okText: 'Kết ca',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const r = await ketCa.mutateAsync({
            maCa: ca.maCa,
            body: {
              tienCuoiCaThucTe: thucTe ?? 0,
              ghiChu: ghiChu.trim() || null,
              maNguoiDuyet: needApprover ? (nguoiDuyet ?? null) : null,
              matKhauNguoiDuyet: needApprover && canMatKhau ? matKhauDuyet : null,
            },
          })
          setClosed(r)
          message.success(`Đã kết ca ${r.maCa}`)
        } catch (e) {
          setMatKhauDuyet('')
          message.error(e instanceof ApiError ? e.message : String(e))
        }
      },
    })

  return (
    <div className="rs-doc-layout" style={{ maxWidth: 1200, margin: '0 auto' }}>
      <Card title={`Ca đang mở — ${ca.maCa}`}>
        <ShiftSummary ca={ca} />
      </Card>
      <Card title="Kết ca" className="rs-doc-summary">
        <Flex vertical gap={12}>
          {conHoaDonOffline ? (
            <Alert
              type="error"
              showIcon
              title={`Còn ${conHoaDonOffline} hóa đơn bán offline chưa ghi vào ca`}
              description={
                offline.mangOn
                  ? 'Đang gửi lên máy chủ — hóa đơn cần xử lý thì mở màn hình bán hàng → Xem hóa đơn offline. Ghi xong mới kết ca được.'
                  : 'Đang mất mạng — có mạng lại, hóa đơn tự gửi; ghi xong mới kết ca được.'
              }
            />
          ) : null}
          <div>
            <Typography.Text strong>Tiền mặt đếm thực tế</Typography.Text>
            <MoneyInput
              size="large"
              step={1000}
              value={thucTe}
              onChange={setThucTe}
              autoFocus
              aria-label="Tiền mặt đếm thực tế"
            />
          </div>
          {chenhLech !== null ? (
            <Typography.Title
              level={4}
              style={{ margin: 0, color: chenhLech === 0 ? BRAND.green : BRAND.red }}
            >
              {chenhLech === 0
                ? 'Khớp tiền mặt'
                : `Chênh lệch: ${chenhLech > 0 ? '+' : ''}${formatVnd(chenhLech)}`}
            </Typography.Title>
          ) : null}
          {chenhLech ? (
            <>
              <Input.TextArea
                value={ghiChu}
                onChange={(e) => setGhiChu(e.target.value)}
                placeholder="Bắt buộc: lý do chênh lệch"
                rows={2}
                maxLength={300}
                status={ghiChu.trim() ? undefined : 'error'}
                aria-label="Lý do chênh lệch"
              />
              {needApprover ? (
                <>
                  <Alert type="warning" showIcon title="Lệch tiền mặt — cần quản lý duyệt kết ca" />
                  <Select
                    value={nguoiDuyet}
                    onChange={setNguoiDuyet}
                    placeholder="Chọn quản lý duyệt"
                    options={(duyet.data ?? []).map((u) => ({
                      value: u.maNguoiDung,
                      label: `${u.hoTen} (${u.maNguoiDung})`,
                    }))}
                    aria-label="Người duyệt"
                  />
                  {canMatKhau ? (
                    <Input.Password
                      value={matKhauDuyet}
                      onChange={(e) => setMatKhauDuyet(e.target.value)}
                      placeholder="Người duyệt nhập mật khẩu của mình"
                      autoComplete="off"
                      aria-label="Mật khẩu người duyệt"
                    />
                  ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Khi chạy với máy chủ, người duyệt nhập mật khẩu của mình tại quầy (bản demo không có mật
                      khẩu).
                    </Typography.Text>
                  )}
                </>
              ) : null}
            </>
          ) : null}
          <CtaButton size="large" disabled={!canSubmit} loading={ketCa.isPending} onClick={submit}>
            Kết ca
          </CtaButton>
        </Flex>
      </Card>
    </div>
  )
}
