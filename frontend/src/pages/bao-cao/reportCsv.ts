import type { CuoiNgay } from '../../api/types.ts'
import { PHUONG_THUC_THANH_TOAN } from '../../api/types.ts'
import { NHOM_THU_CHI_LABEL, PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { type CsvCell, toCsv } from '../../lib/csv.ts'

/** CSV báo cáo cuối ngày (mở được bằng Excel). */
export function cuoiNgayToCsv(d: CuoiNgay, withProfit: boolean): string {
  const rows: CsvCell[][] = [
    ['Tổng hợp', 'Số đơn', '', d.kpi.soDon, ''],
    ['Tổng hợp', 'Doanh thu', '', d.kpi.doanhThu, ''],
    ['Tổng hợp', 'Trả hàng', '', d.kpi.traHang, ''],
    ['Tổng hợp', 'Doanh thu thuần', '', d.kpi.doanhThuThuan, ''],
    ...(withProfit && d.kpi.laiGop !== undefined
      ? [['Tổng hợp', 'Lãi gộp', '', d.kpi.laiGop, ''] as CsvCell[]]
      : []),
    ...PHUONG_THUC_THANH_TOAN.map((p): CsvCell[] => [
      'Phương thức thanh toán',
      PHUONG_THUC_LABEL[p],
      '',
      d.theoPhuongThuc[p],
      '',
    ]),
    ...d.theoCa.map((c): CsvCell[] => ['Ca', c.maCa, c.tenNguoiDung, c.doanhThu, `${c.soHoaDon} hóa đơn`]),
    ...d.hangBan.map((h): CsvCell[] => [
      'Hàng bán',
      h.maSKU,
      h.tenSanPham,
      h.doanhThu,
      `${h.soLuong} ${h.tenDonVi}`,
    ]),
    ...d.thuChi.map((t): CsvCell[] => [
      'Thu chi',
      t.loaiPhieu,
      NHOM_THU_CHI_LABEL[t.nhomThuChi],
      t.soTien,
      `${t.soPhieu} phiếu`,
    ]),
  ]
  return toCsv(['Nhóm', 'Mục', 'Chi tiết', 'Số tiền (VND)', 'Ghi chú'], rows)
}
