import { CloudUploadOutlined, DisconnectOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Drawer, Flex, Space, Table, Tag, Typography } from 'antd'
import { useState } from 'react'
import { DateText, MoneyText } from '../../components/format.tsx'
import { type HoaDonOffline, offlineWarnings } from './offline.ts'
import { posNow, syncOfflineNow, useOfflineQueue } from './useOffline.ts'

/**
 * Trạng thái bán offline trên POS: mất kết nối / còn hóa đơn chưa gửi / hóa đơn cần xử lý, cảnh báo phạm vi 1 ca
 * (> 8 giờ, > 300 hóa đơn), và danh sách hóa đơn offline (gửi lại / bỏ, đối chiếu mã tạm ↔ mã chính thức).
 */
export function OfflineBanner({ userKey }: { userKey: string }) {
  const { snap } = useOfflineQueue(userKey)
  const [open, setOpen] = useState(false)
  const choGui = snap.hangDoi.filter((h) => h.trangThai === 'CHO_GUI').length
  const canXuLy = snap.hangDoi.length - choGui
  const warnings = offlineWarnings(snap, posNow())
  const show = !snap.mangOn || snap.hangDoi.length > 0
  return (
    <>
      {show ? (
        <Alert
          type={canXuLy ? 'error' : !snap.mangOn ? 'warning' : 'info'}
          showIcon
          icon={snap.mangOn ? <CloudUploadOutlined /> : <DisconnectOutlined />}
          title={
            !snap.mangOn
              ? 'Mất kết nối máy chủ — đang bán offline'
              : snap.dangGui
                ? 'Đang gửi hóa đơn offline…'
                : 'Còn hóa đơn offline chưa ghi vào hệ thống'
          }
          description={
            <>
              {choGui} hóa đơn chờ gửi{canXuLy ? ` · ${canXuLy} hóa đơn cần xử lý` : ''}. Hóa đơn tự gửi khi
              có mạng lại. Trả hàng, hủy hóa đơn, chọn khách hàng và kết ca cần có mạng.
            </>
          }
          action={
            <Button size="small" onClick={() => setOpen(true)}>
              Xem hóa đơn offline
            </Button>
          }
        />
      ) : null}
      {warnings.map((w) => (
        <Alert key={w.message} type={w.type} showIcon title={w.message} />
      ))}
      <OfflineDrawer userKey={userKey} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function OfflineDrawer({ userKey, open, onClose }: { userKey: string; open: boolean; onClose: () => void }) {
  const { modal, message } = App.useApp()
  const qc = useQueryClient()
  const { q, snap } = useOfflineQueue(userKey)
  const resend = async (maTam: string) => {
    q.retry(maTam)
    const sent = await syncOfflineNow(userKey, qc)
    if (sent.some((s) => s.maTam === maTam)) message.success(`Đã ghi ${maTam}`)
  }
  const discard = (h: HoaDonOffline) =>
    modal.confirm({
      title: `Bỏ hóa đơn ${h.maTam}?`,
      content:
        'Hóa đơn sẽ KHÔNG được ghi vào hệ thống (không trừ kho, không vào sổ quỹ). Tiền đã thu của hóa đơn này sẽ thành chênh lệch khi kết ca — cần quản lý duyệt. Nếu khách vẫn mua, bán lại hóa đơn mới khi có mạng.',
      okText: 'Bỏ hóa đơn',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: () => q.discard(h.maTam),
    })
  return (
    <Drawer title="Hóa đơn bán offline" open={open} onClose={onClose} size={720}>
      <Flex vertical gap={16}>
        <Table<HoaDonOffline>
          rowKey="maTam"
          size="small"
          pagination={false}
          dataSource={[...snap.hangDoi]}
          locale={{ emptyText: 'Không còn hóa đơn nào chờ gửi' }}
          columns={[
            {
              title: 'Mã tạm',
              dataIndex: 'maTam',
              render: (v: string) => <span className="rs-mono">{v}</span>,
            },
            { title: 'Lúc bán', dataIndex: 'thoiDiemBan', render: (v: string) => <DateText instant={v} /> },
            {
              title: 'Khách trả',
              dataIndex: 'tongThanhToan',
              align: 'right',
              render: (v: number) => <MoneyText value={v} />,
            },
            {
              title: 'Trạng thái',
              key: 'trangThai',
              render: (_, h) =>
                h.trangThai === 'CHO_GUI' ? (
                  <Tag color="blue">Chờ gửi</Tag>
                ) : (
                  <Space orientation="vertical" size={2}>
                    <Tag color="red">Cần xử lý</Tag>
                    <Typography.Text type="danger" style={{ fontSize: 12 }}>
                      {h.loi?.message}
                    </Typography.Text>
                  </Space>
                ),
            },
            {
              title: '',
              key: 'thaoTac',
              render: (_, h) =>
                h.trangThai === 'CAN_XU_LY' ? (
                  <Space>
                    <Button size="small" onClick={() => void resend(h.maTam)} disabled={!snap.mangOn}>
                      Gửi lại
                    </Button>
                    <Button size="small" danger onClick={() => discard(h)}>
                      Bỏ
                    </Button>
                  </Space>
                ) : null,
            },
          ]}
        />
        {snap.daGui.length ? (
          <div>
            <Typography.Title level={5}>Đã ghi vào hệ thống gần đây</Typography.Title>
            <Table
              rowKey="maTam"
              size="small"
              pagination={false}
              dataSource={[...snap.daGui]}
              columns={[
                {
                  title: 'Mã tạm',
                  dataIndex: 'maTam',
                  render: (v: string) => <span className="rs-mono">{v}</span>,
                },
                {
                  title: 'Mã hóa đơn',
                  dataIndex: 'maHoaDon',
                  render: (v: string) => <span className="rs-mono">{v}</span>,
                },
                {
                  title: 'Khách trả',
                  dataIndex: 'tongThanhToan',
                  align: 'right',
                  render: (v: number) => <MoneyText value={v} />,
                },
                {
                  title: 'Lưu ý',
                  dataIndex: 'canhBao',
                  render: (v: string[]) =>
                    v.length ? <Typography.Text type="warning">{v.join(' · ')}</Typography.Text> : '—',
                },
              ]}
            />
          </div>
        ) : null}
        <Alert
          type="info"
          showIcon
          title="Cần xử lý là gì?"
          description="Máy chủ từ chối hóa đơn (VD giá trên máy POS không phải giá có hiệu lực lúc bán, hoặc hàng không còn lô nào để ghi kiểm kê). Quản lý xử lý nguyên nhân (nhập hàng, kiểm kho…) rồi Gửi lại; không xử lý được thì Bỏ và bán lại hóa đơn mới."
        />
      </Flex>
    </Drawer>
  )
}
