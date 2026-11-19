import { PlusOutlined, UserOutlined } from '@ant-design/icons'
import { App, Button, Flex, Input, type InputRef, Modal, Typography } from 'antd'
import { BRAND } from '../../app/brand.ts'
import { useEffect, useRef, useState } from 'react'
import { fetchKhachHang, fetchKhachHangList, useKhachHangList } from '../../api/hooks.ts'
import type { KhachHangChiTiet } from '../../api/types.ts'
import { MoneyText } from '../../components/format.tsx'
import { KhachHangFormDrawer } from '../doi-tac/KhachHangPage.tsx'
import type { PosCustomer } from './posStore.ts'

const toPos = (k: KhachHangChiTiet): PosCustomer => ({
  maKhachHang: k.maKhachHang,
  tenKhachHang: k.tenKhachHang,
  soDienThoai: k.soDienThoai,
  maNhom: k.maNhom,
  luotDaDungKhuyenMai: k.luotDaDungKhuyenMai,
})

/** Chọn khách hàng cho hóa đơn (F4): gõ SĐT hoặc tên, Enter chọn kết quả đầu; thêm nhanh khách mới. */
export function PosCustomerModal({
  open,
  current,
  onClose,
  onPick,
}: {
  open: boolean
  current: PosCustomer | null
  onClose: () => void
  onPick: (k: PosCustomer | null) => void
}) {
  const { message } = App.useApp()
  const inputRef = useRef<InputRef>(null)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  const list = useKhachHangList(
    { q, pageSize: 8, currentItem: 0, dangHoatDong: true },
    { enabled: open && q.length >= 2 },
  )
  const rows = q.length >= 2 ? (list.data?.data ?? []) : []
  const pick = async (ma: string) => {
    try {
      onPick(toPos(await fetchKhachHang(ma)))
      onClose()
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e))
    }
  }
  // Enter: chọn kết quả đầu của ĐÚNG chữ vừa gõ — gõ nhanh rồi Enter trước khi danh sách kịp tìm vẫn chọn được
  const enter = async () => {
    const t = text.trim()
    if (t.length < 2) return
    if (t === q && rows[0] && !list.isFetching) return void pick(rows[0].maKhachHang)
    try {
      const r = await fetchKhachHangList({ q: t, pageSize: 1, currentItem: 0, dangHoatDong: true })
      if (r.data[0]) await pick(r.data[0].maKhachHang)
      else message.info(`Không tìm thấy khách "${t}" — bấm "Thêm khách mới"`)
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <>
      <Modal
        open={open && !adding}
        onCancel={onClose}
        afterOpenChange={(o) => (o ? inputRef.current?.focus() : setText(''))}
        title="Khách hàng (F4)"
        footer={
          <Flex justify="space-between">
            <Button
              disabled={!current}
              onClick={() => {
                onPick(null)
                onClose()
              }}
            >
              Bỏ chọn — khách lẻ
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => setAdding(true)}>
              Thêm khách mới
            </Button>
          </Flex>
        }
        destroyOnHidden
      >
        <Input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPressEnter={() => void enter()}
          placeholder="Gõ số điện thoại hoặc tên khách (Enter chọn kết quả đầu)"
          prefix={<UserOutlined aria-hidden="true" />}
          aria-label="Tìm khách hàng"
          allowClear
        />
        <div role="list" aria-label="Kết quả tìm khách" style={{ marginTop: 8, minHeight: 120 }}>
          {list.isFetching && !rows.length ? (
            <Typography.Text type="secondary">Đang tìm…</Typography.Text>
          ) : !rows.length ? (
            <Typography.Text type="secondary">
              {q.length >= 2 ? 'Không tìm thấy — bấm "Thêm khách mới"' : 'Gõ ít nhất 2 ký tự'}
            </Typography.Text>
          ) : (
            rows.map((k, i) => (
              <div
                key={k.maKhachHang}
                role="listitem"
                tabIndex={0}
                className="rs-pick-row"
                onClick={() => void pick(k.maKhachHang)}
                onKeyDown={(e) => e.key === 'Enter' && void pick(k.maKhachHang)}
                style={{
                  cursor: 'pointer',
                  padding: '8px 4px',
                  borderBottom: `1px solid ${BRAND.borderSecondary}`,
                  background: i === 0 ? BRAND.greenBg : undefined,
                }}
              >
                <Flex justify="space-between" gap={8}>
                  <span>
                    <strong>{k.tenKhachHang}</strong>{' '}
                    <Typography.Text type="secondary">· {k.soDienThoai ?? 'không SĐT'}</Typography.Text>
                  </span>
                  <Typography.Text type="secondary">{k.tenNhom ?? ''}</Typography.Text>
                </Flex>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <span className="rs-mono">{k.maKhachHang}</span> · đã mua{' '}
                  <MoneyText value={k.tongChiTieu} />
                  {k.loaiDuLieu === 'MO_PHONG' ? ' · khách mô phỏng' : ''}
                </Typography.Text>
              </div>
            ))
          )}
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Chưa hỗ trợ ghi nợ và tích điểm. Gắn khách để áp dụng khuyến mại theo nhóm khách và theo dõi lịch sử
          mua.
        </Typography.Text>
      </Modal>
      <KhachHangFormDrawer
        open={adding}
        compact
        initialPhone={/^\d{6,}$/.test(text.trim()) ? text.trim() : undefined}
        onClose={() => setAdding(false)}
        onSaved={(k) => {
          onPick(toPos(k))
          setAdding(false)
          onClose()
        }}
      />
    </>
  )
}
