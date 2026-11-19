/**
 * POS › "Lấy đơn đặt" (DMC-26): tìm đơn đang giữ hàng (mã đơn, tên, SĐT khách) → mở thành hóa đơn với đúng hàng và giá
 * đã chốt; khách trả phần còn lại sau tiền cọc. Cần có mạng.
 */
import { InboxOutlined } from '@ant-design/icons'
import { App, Flex, Input, type InputRef, Modal, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useDatHangList } from '../../api/hooks.ts'
import { BRAND } from '../../app/brand.ts'
import { DateText, MoneyText } from '../../components/format.tsx'
import { TrangThaiDatHangTag } from '../giao-dich/DatHangPages.tsx'
import { type DonDatDaTai, taiDonDat } from './donDat.ts'

export function LayDonDatModal({
  open,
  onClose,
  onLoad,
}: {
  open: boolean
  onClose: () => void
  onLoad: (d: DonDatDaTai) => void
}) {
  const { message } = App.useApp()
  const inputRef = useRef<InputRef>(null)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState<string | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  const list = useDatHangList(
    { trangThai: 'DA_XAC_NHAN', q: q || undefined, pageSize: 20, currentItem: 0 },
    open,
  )
  const rows = list.data?.data ?? []
  const pick = async (ma: string) => {
    setLoading(ma)
    try {
      onLoad(await taiDonDat(ma))
      onClose()
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(null)
    }
  }
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      title="Lấy đơn đặt — khách đến lấy hàng"
      afterOpenChange={(o) => (o ? inputRef.current?.focus() : setText(''))}
      destroyOnHidden
    >
      <Input
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPressEnter={() => rows[0] && void pick(rows[0].maDatHang)}
        placeholder="Mã đơn, tên hoặc SĐT khách (Enter chọn đơn đầu)"
        prefix={<InboxOutlined aria-hidden="true" />}
        aria-label="Tìm đơn đặt"
        allowClear
      />
      <div
        role="list"
        aria-label="Đơn đang giữ hàng"
        style={{ marginTop: 8, minHeight: 120, maxHeight: 420, overflow: 'auto' }}
      >
        {list.isFetching && !rows.length ? (
          <Typography.Text type="secondary">Đang tải…</Typography.Text>
        ) : !rows.length ? (
          <Typography.Text type="secondary">
            Không có đơn đang giữ hàng{q ? ' khớp tìm kiếm' : ''}.
          </Typography.Text>
        ) : (
          rows.map((d, i) => (
            <div
              key={d.maDatHang}
              role="listitem"
              tabIndex={0}
              aria-busy={loading === d.maDatHang}
              onClick={() => void pick(d.maDatHang)}
              onKeyDown={(e) => e.key === 'Enter' && void pick(d.maDatHang)}
              style={{
                cursor: 'pointer',
                padding: '8px 4px',
                borderBottom: `1px solid ${BRAND.borderSecondary}`,
                background: i === 0 ? BRAND.greenBg : undefined,
                opacity: loading && loading !== d.maDatHang ? 0.5 : 1,
              }}
            >
              <Flex justify="space-between" gap={8}>
                <span>
                  <strong className="rs-mono">{d.maDatHang}</strong> · {d.tenKhachHang}
                  {d.soDienThoai ? (
                    <Typography.Text type="secondary"> · {d.soDienThoai}</Typography.Text>
                  ) : null}
                </span>
                <TrangThaiDatHangTag trangThai={d.trangThai} quaHen={d.quaHen} />
              </Flex>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {d.soDong} dòng · hẹn <DateText instant={d.ngayHenGiao} /> · đã cọc{' '}
                <MoneyText value={d.tienCoc} /> · còn phải trả <MoneyText value={d.conLai} />
              </Typography.Text>
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}
