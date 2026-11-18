import { Alert, App, AutoComplete, Button, Flex, Form, Input, Modal, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client.ts'
import { useGhiKhachHoi, useSanPhamList } from '../../api/hooks.ts'
import type { DonViHienThi } from '../../api/types.ts'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { formatQuantity } from '../../domain/uom.ts'

/** Mặt hàng điền sẵn khi mở (hàng vừa quét mà hết / dòng đang chọn trong giỏ). */
export interface KhachHoiHang {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  soLuongCoTheBan: string
}

const MO_TA = '__mo-ta__'

/**
 * Khách hỏi mà hết hàng (F7 — chủ dự án chốt 18/11/2026): chọn mặt hàng (hết / không đủ số khách cần) hoặc gõ mô tả hàng
 * cửa hàng chưa bán; số lượng khách cần không bắt buộc. Enter để ghi. Cần có mạng.
 */
export function KhachHoiModal({ initial, onClose }: { initial: KhachHoiHang | null; onClose: () => void }) {
  // Dựng mới mỗi lần mở (POS chỉ hiện khi mở) → trạng thái lấy từ hàng điền sẵn lúc mở
  const { message } = App.useApp()
  const ghi = useGhiKhachHoi()
  const [hang, setHang] = useState<KhachHoiHang | null>(initial)
  const [moTa, setMoTa] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [soLuong, setSoLuong] = useState('')
  const [loi, setLoi] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 150)
    return () => clearTimeout(t)
  }, [text])

  const list = useSanPhamList(
    { q, pageSize: 8, currentItem: 0, dangKinhDoanh: true },
    { enabled: q.length > 0 },
  )
  const items = q ? (list.data?.data ?? []) : []
  const chon = hang !== null || moTa !== null

  const submit = async () => {
    if (!chon) return setLoi('Chọn mặt hàng khách hỏi, hoặc gõ mô tả nếu cửa hàng chưa bán mặt hàng đó')
    try {
      const r = await ghi.mutateAsync({
        maSKU: hang?.maSKU ?? null,
        moTaHangHoa: hang ? null : moTa,
        soLuongUocTinh: soLuong.trim() ? soLuong.trim().replace(',', '.') : null,
      })
      const ten = r.tenSanPham ?? r.moTaHangHoa ?? ''
      if (r.trung) message.info(`Đã ghi "${ten}" lúc nãy — không ghi thêm`)
      else message.success(`Đã ghi khách hỏi: ${ten}`)
      onClose()
    } catch (e) {
      setLoi(e instanceof ApiError || e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Modal
      open
      title="Khách hỏi mà hết hàng (F7)"
      onCancel={onClose}
      destroyOnHidden
      footer={
        <Flex justify="end" gap={8}>
          <Button onClick={onClose}>Đóng (Esc)</Button>
          <Button type="primary" loading={ghi.isPending} disabled={!chon} onClick={() => void submit()}>
            Ghi lại (Enter)
          </Button>
        </Flex>
      }
    >
      <Form
        layout="vertical"
        onFinish={() => void submit()}
        onKeyDown={(e) => {
          // Enter ở ô số lượng → ghi (ô tìm hàng dùng Enter để chọn gợi ý)
          if (
            e.key === 'Enter' &&
            (e.target as HTMLElement).getAttribute('aria-label') === 'Số lượng khách cần'
          ) {
            e.preventDefault()
            void submit()
          }
        }}
      >
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          Ghi lại mỗi lần khách hỏi mua mà không có hàng (hết, không đủ số khách cần, hoặc cửa hàng chưa bán)
          — để dự báo và đề xuất nhập hàng biết nhu cầu bị mất.
        </Typography.Paragraph>
        {chon ? (
          <Form.Item label="Hàng khách hỏi">
            <Flex justify="space-between" align="center" gap={8} className="rs-khach-hoi-chon">
              {hang ? (
                <span>
                  <Typography.Text strong>{hang.tenSanPham}</Typography.Text>{' '}
                  <Typography.Text type="secondary" className="rs-mono">
                    {hang.maSKU}
                  </Typography.Text>
                  <Typography.Text
                    type={isPositiveDecimal(hang.soLuongCoTheBan) ? 'warning' : 'danger'}
                    style={{ display: 'block', fontSize: 12 }}
                  >
                    {isPositiveDecimal(hang.soLuongCoTheBan)
                      ? `Còn ${formatQuantity(hang.soLuongCoTheBan)} ${hang.donVi.tenDonVi} — không đủ số khách cần`
                      : 'Hết hàng'}
                  </Typography.Text>
                </span>
              ) : (
                <span>
                  <Typography.Text strong>“{moTa}”</Typography.Text>
                  <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    Hàng cửa hàng chưa kinh doanh
                  </Typography.Text>
                </span>
              )}
              <Button
                size="small"
                onClick={() => {
                  setHang(null)
                  setMoTa(null)
                }}
              >
                Chọn hàng khác
              </Button>
            </Flex>
          </Form.Item>
        ) : (
          <Form.Item label="Hàng khách hỏi" required>
            <AutoComplete
              autoFocus
              value={text}
              onChange={(v) => {
                setText(v)
                setLoi(null)
              }}
              defaultActiveFirstOption
              placeholder="Gõ tên / mã hàng / quét mã vạch; hàng chưa bán thì gõ mô tả"
              aria-label="Hàng khách hỏi"
              style={{ width: '100%' }}
              popupMatchSelectWidth
              onSelect={(v: string) => {
                if (v === MO_TA) {
                  setMoTa(text.trim().replace(/\s+/g, ' '))
                  return
                }
                const sp = items.find((x) => x.maSKU === v)
                if (sp)
                  setHang({
                    maSKU: sp.maSKU,
                    tenSanPham: sp.tenSanPham,
                    donVi: sp.donVi,
                    soLuongCoTheBan: sp.soLuongCoTheBan,
                  })
              }}
              options={[
                ...items.map((sp) => ({
                  value: sp.maSKU,
                  label: (
                    <Flex justify="space-between" gap={12}>
                      <Typography.Text ellipsis>{sp.tenSanPham}</Typography.Text>
                      <Typography.Text
                        type={isPositiveDecimal(sp.soLuongCoTheBan) ? 'secondary' : 'danger'}
                        style={{ whiteSpace: 'nowrap', fontSize: 12 }}
                      >
                        {isPositiveDecimal(sp.soLuongCoTheBan)
                          ? `Còn ${formatQuantity(sp.soLuongCoTheBan)} ${sp.donVi.tenDonVi}`
                          : 'Hết hàng'}
                      </Typography.Text>
                    </Flex>
                  ),
                })),
                ...(text.trim().length >= 2
                  ? [{ value: MO_TA, label: `Hàng chưa kinh doanh: “${text.trim()}”` }]
                  : []),
              ]}
            />
          </Form.Item>
        )}
        <Form.Item
          label={`Số lượng khách cần${hang ? ` (${hang.donVi.tenDonVi})` : ''} — không bắt buộc`}
          style={{ marginBottom: 8 }}
        >
          <Input
            value={soLuong}
            onChange={(e) => setSoLuong(e.target.value)}
            inputMode="decimal"
            aria-label="Số lượng khách cần"
            placeholder="Bỏ trống nếu không hỏi"
            autoFocus={chon}
            style={{ maxWidth: 200 }}
          />
        </Form.Item>
        {loi && <Alert type="error" showIcon title={loi} />}
      </Form>
    </Modal>
  )
}
