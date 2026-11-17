import { PrinterOutlined } from '@ant-design/icons'
import { Button, Modal, Space } from 'antd'
import { useCuaHangHienTai } from '../../api/hooks.ts'
import type { HoaDon } from '../../api/types.ts'
import { formatInstant } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { type MauIn, useMauIn } from './printSettings.ts'

const v = (n: number) => formatVnd(n, { symbol: false })

/**
 * Hóa đơn bán lẻ khổ 80/58 mm theo Mẫu in (xem trước & in bằng trình duyệt; máy in nhiệt ESC/POS ở Phase 5).
 * `mau` truyền vào khi xem trước ở Thiết lập → Mẫu in; mặc định đọc mẫu in của cửa hàng (Cau_hinh.mauIn).
 */
export function HoaDonIn({ hd, mau }: { hd: HoaDon; mau?: MauIn }) {
  const store = useCuaHangHienTai().data
  const saved = useMauIn()
  const m = mau ?? saved
  const giamDong = hd.chiTiet.reduce((s, l) => s + l.giamGiaDong, 0)
  return (
    <div className={`rs-receipt rs-receipt-${m.khoGiay}`} aria-label={`Hóa đơn ${hd.maHoaDon}`}>
      {m.khoGiay === '58' ? (
        <style>{'@media print { @page { size: 58mm auto; margin: 3mm; } }'}</style>
      ) : null}
      <div className="rs-receipt-center">
        <div className="rs-receipt-title">{store?.tenCuaHang ?? 'RSMart'}</div>
        {m.hienDiaChi ? <div>{[store?.diaChi, store?.tinhThanh].filter(Boolean).join(', ')}</div> : null}
        {m.hienSoDienThoai && store?.soDienThoai ? <div>ĐT: {store.soDienThoai}</div> : null}
        {m.hienMaSoThue && store?.maSoThue ? <div>MST: {store.maSoThue}</div> : null}
        <div className="rs-receipt-title" style={{ marginTop: 6 }}>
          HÓA ĐƠN BÁN HÀNG
        </div>
        <div>
          {hd.maHoaDon} · {formatInstant(hd.thoiDiemBan)}
        </div>
        <div>Thu ngân: {hd.tenNguoiBan}</div>
        {hd.maKhachHang ? <div>Khách hàng: {hd.tenKhachHang}</div> : null}
        {hd.trangThai === 'DA_HUY' ? <div className="rs-receipt-title">— ĐÃ HỦY —</div> : null}
        {hd.banOffline ? (
          <div>
            {hd.maHoaDon.startsWith('TAM')
              ? '(Bán khi mất mạng — mã tạm, mã hóa đơn chính thức cấp khi có mạng)'
              : '(Bán khi mất mạng)'}
          </div>
        ) : null}
      </div>
      <hr />
      {hd.chiTiet.map((l) => (
        <div key={l.dong} className="rs-receipt-line">
          <div>
            {l.laHangTang ? '[Quà tặng] ' : ''}
            {l.tenSanPham}
          </div>
          <div className="rs-receipt-row">
            <span>
              {formatQuantity(l.soLuong)} {l.tenDonVi.toLowerCase()} × {v(l.donGia)}
              {l.giamGiaDong ? ` (−${v(l.giamGiaDong)})` : ''}
            </span>
            <span>{v(l.thanhTien)}</span>
          </div>
          {l.laHangTang
            ? null
            : l.khuyenMai.map((k) => (
                <div key={k.maKhuyenMai} className="rs-receipt-row" style={{ fontSize: 11 }}>
                  <span>KM: {k.tenKhuyenMai}</span>
                  <span>−{v(k.soTienGiam)}</span>
                </div>
              ))}
        </div>
      ))}
      <hr />
      <div className="rs-receipt-row">
        <span>Tổng tiền hàng</span>
        <span>{v(hd.tongTienHang)}</span>
      </div>
      {giamDong ? (
        <div className="rs-receipt-row">
          <span>(đã gồm giảm giá dòng)</span>
          <span>−{v(giamDong)}</span>
        </div>
      ) : null}
      {hd.khuyenMaiHoaDon.map((k) => (
        <div key={k.maKhuyenMai} className="rs-receipt-row">
          <span>KM hóa đơn: {k.tenKhuyenMai}</span>
          <span>−{v(k.soTienGiam)}</span>
        </div>
      ))}
      {hd.giamGiaHoaDon ? (
        <div className="rs-receipt-row">
          <span>Giảm giá hóa đơn</span>
          <span>−{v(hd.giamGiaHoaDon)}</span>
        </div>
      ) : null}
      <div className="rs-receipt-row rs-receipt-title">
        <span>KHÁCH CẦN TRẢ</span>
        <span>{v(hd.tongThanhToan)}</span>
      </div>
      {hd.thanhToan.map((t, i) => (
        <div key={i} className="rs-receipt-row">
          <span>{PHUONG_THUC_LABEL[t.phuongThuc]}</span>
          <span>{v(t.soTien)}</span>
        </div>
      ))}
      {hd.tienKhachDua !== null ? (
        <>
          <div className="rs-receipt-row">
            <span>Khách đưa</span>
            <span>{v(hd.tienKhachDua)}</span>
          </div>
          <div className="rs-receipt-row">
            <span>Tiền thừa</span>
            <span>{v(hd.tienThua ?? 0)}</span>
          </div>
        </>
      ) : null}
      <hr />
      {m.loiCamOn ? <div className="rs-receipt-center">{m.loiCamOn}</div> : null}
      {m.ghiChuCuoi ? (
        <div className="rs-receipt-center" style={{ fontSize: 10 }}>
          {m.ghiChuCuoi}
        </div>
      ) : null}
    </div>
  )
}

export function ReceiptModal({
  hd,
  onClose,
  title,
}: {
  hd: HoaDon | null
  onClose: () => void
  title?: string
}) {
  return (
    <Modal
      open={Boolean(hd)}
      title={title ?? (hd ? `Đã thanh toán ${hd.maHoaDon}` : '')}
      onCancel={onClose}
      width={420}
      footer={
        <Space>
          <Button onClick={onClose} autoFocus>
            Đóng (Esc)
          </Button>
          <Button type="primary" icon={<PrinterOutlined />} onClick={() => window.print()}>
            In hóa đơn
          </Button>
        </Space>
      }
    >
      {hd ? <HoaDonIn hd={hd} /> : null}
    </Modal>
  )
}
