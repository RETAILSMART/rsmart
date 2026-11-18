/**
 * In tem mã vạch (CLAUDE.md §6.1 P0 — chủ dự án chốt 18/11/2026): máy in tem nhiệt dạng cuộn, tem gồm tên hàng + giá bán +
 * mã vạch (mã nội bộ EAN-13 của đơn vị — POS quét được); chọn từ Danh sách hàng hóa. In qua hộp thoại in của trình duyệt
 * (mỗi tem một trang đúng khổ tem). Khổ tem nhớ trên máy này.
 */
import { PrinterOutlined } from '@ant-design/icons'
import { Alert, Button, Flex, InputNumber, Modal, Segmented, Select, Table, Typography } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import type { SanPhamListItem } from '../../api/types.ts'
import { Ean13Svg } from '../../components/print/Ean13Svg.tsx'
import { isValidEan13 } from '../../domain/barcode.ts'
import { formatVnd } from '../../domain/money.ts'
import { readJson, writeJson } from '../../lib/storage.ts'
import { KHO_TEM, type KhoTem, MAX_TEM, type TemDong, temCua } from './inTem.ts'

const KHO_KEY = 'rsmart.inTem.khoTem'
const isKho = (v: unknown): v is KhoTem => typeof v === 'string' && v in KHO_TEM

function Tem({ d, kho }: { d: ReturnType<typeof temCua>; kho: KhoTem }) {
  const k = KHO_TEM[kho]
  return (
    <div className="rs-tem" style={{ width: `${k.w}mm`, height: `${k.h}mm` }}>
      <div className="rs-tem-ten" style={{ fontSize: `${k.ten}pt` }}>
        {d.ten}
      </div>
      <div className="rs-tem-gia" style={{ fontSize: `${k.gia}pt` }}>
        {formatVnd(d.gia)}
        <span style={{ fontSize: `${k.ten}pt`, fontWeight: 400 }}> / {d.donVi}</span>
      </div>
      <Ean13Svg code={d.maVach} widthMm={k.w - 2} heightMm={k.ma} />
    </div>
  )
}

export function InTemModal({
  open,
  items,
  onClose,
}: {
  open: boolean
  items: SanPhamListItem[]
  onClose: () => void
}) {
  const [kho, setKho] = useState<KhoTem>(() => readJson(KHO_KEY, '40x30', isKho))
  const [sua, setSua] = useState<Record<string, { maDonVi?: string; soTem?: number }>>({})
  // Khi in: chỉ còn vùng tem trong bố cục (global.css › body.rs-dang-in-tem)
  useEffect(() => {
    if (!open) return
    document.body.classList.add('rs-dang-in-tem')
    return () => document.body.classList.remove('rs-dang-in-tem')
  }, [open])
  const dong: TemDong[] = useMemo(
    () =>
      items.map((sp) => ({
        sp,
        maDonVi: sua[sp.maSKU]?.maDonVi ?? sp.maDonVi,
        soTem: sua[sp.maSKU]?.soTem ?? 1,
      })),
    [items, sua],
  )
  const tem = dong.flatMap((d) => {
    const t = temCua(d)
    return isValidEan13(t.maVach) ? Array.from({ length: d.soTem }, () => t) : []
  })
  const loiMa = dong.filter((d) => !isValidEan13(temCua(d).maVach))
  const tong = dong.reduce((s, d) => s + d.soTem, 0)
  const k = KHO_TEM[kho]

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`In tem mã vạch — ${items.length} mặt hàng`}
      width={880}
      footer={
        <Flex justify="space-between" align="center">
          <Typography.Text type="secondary">
            Tổng {tong.toLocaleString('vi-VN')} tem · khổ {k.w}×{k.h} mm
          </Typography.Text>
          <Flex gap={8}>
            <Button onClick={onClose}>Đóng</Button>
            <Button
              type="primary"
              icon={<PrinterOutlined />}
              disabled={!tem.length || tong > MAX_TEM}
              onClick={() => window.print()}
            >
              In {tem.length.toLocaleString('vi-VN')} tem
            </Button>
          </Flex>
        </Flex>
      }
    >
      <Flex vertical gap={12}>
        <Flex gap={8} align="center" wrap>
          <Typography.Text>Khổ tem:</Typography.Text>
          <Segmented<KhoTem>
            value={kho}
            options={(Object.keys(KHO_TEM) as KhoTem[]).map((x) => ({
              value: x,
              label: x.replace('x', '×') + ' mm',
            }))}
            onChange={(v) => {
              setKho(v)
              writeJson(KHO_KEY, v)
            }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Trong hộp thoại in: chọn máy in tem, khổ giấy đúng cỡ tem, lề = không, tỷ lệ 100%.
          </Typography.Text>
        </Flex>
        {tong > MAX_TEM ? (
          <Alert type="warning" showIcon title={`Tối đa ${MAX_TEM.toLocaleString('vi-VN')} tem mỗi lần in`} />
        ) : null}
        {loiMa.length ? (
          <Alert
            type="warning"
            showIcon
            title={`${loiMa.length} mặt hàng không có mã vạch EAN-13 hợp lệ ở đơn vị đã chọn — bỏ qua khi in`}
          />
        ) : null}
        <Table<TemDong>
          size="small"
          rowKey={(d) => d.sp.maSKU}
          dataSource={dong}
          pagination={dong.length > 8 ? { pageSize: 8, showSizeChanger: false } : false}
          columns={[
            {
              title: 'Hàng hóa',
              key: 'sp',
              render: (_v, d) => (
                <span>
                  <Typography.Text code>{d.sp.maSKU}</Typography.Text> {d.sp.tenSanPham}
                </span>
              ),
            },
            {
              title: 'Đơn vị',
              key: 'dv',
              width: 140,
              render: (_v, d) => (
                <Select
                  size="small"
                  aria-label={`Đơn vị tem ${d.sp.maSKU}`}
                  value={d.maDonVi}
                  style={{ width: 120 }}
                  options={[
                    { value: d.sp.maDonVi, label: d.sp.donVi.tenDonVi },
                    ...d.sp.donViQuyDoi.map((u) => ({ value: u.maDonVi, label: u.tenDonVi })),
                  ]}
                  onChange={(v) => setSua((s) => ({ ...s, [d.sp.maSKU]: { ...s[d.sp.maSKU], maDonVi: v } }))}
                />
              ),
            },
            {
              title: 'Giá trên tem',
              key: 'gia',
              align: 'right',
              width: 120,
              render: (_v, d) => formatVnd(temCua(d).gia),
            },
            {
              title: 'Số tem',
              key: 'so',
              width: 110,
              render: (_v, d) => (
                <InputNumber
                  size="small"
                  aria-label={`Số tem ${d.sp.maSKU}`}
                  min={0}
                  max={MAX_TEM}
                  precision={0}
                  value={d.soTem}
                  onChange={(v) =>
                    setSua((s) => ({
                      ...s,
                      [d.sp.maSKU]: { ...s[d.sp.maSKU], soTem: typeof v === 'number' ? v : 0 },
                    }))
                  }
                />
              ),
            },
          ]}
        />
        {tem.length ? (
          <div>
            <Typography.Text type="secondary">Xem trước (tem đầu tiên):</Typography.Text>
            <div className="rs-tem-preview">
              <Tem d={tem[0] as ReturnType<typeof temCua>} kho={kho} />
            </div>
          </div>
        ) : null}
      </Flex>
      {/* Vùng in: gắn thẳng vào body (modal có transform làm lệch vị trí khi in); chỉ hiện khi in, mỗi tem một trang */}
      {open
        ? createPortal(
            <div className="rs-tem-in" aria-hidden>
              <style>{`@media print { @page { size: ${k.w}mm ${k.h}mm; margin: 0; } }`}</style>
              {tem.map((t, i) => (
                <Tem key={i} d={t} kho={kho} />
              ))}
            </div>,
            document.body,
          )
        : null}
    </Modal>
  )
}
