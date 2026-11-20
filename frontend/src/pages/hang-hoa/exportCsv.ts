import { fetchSanPhamList } from '../../api/hooks.ts'
import type { SanPhamListItem, SanPhamListParams } from '../../api/types.ts'
import { MAX_PAGE_SIZE } from '../../api/types.ts'
import { type LocalDate, formatLocalDate } from '../../domain/date.ts'
import { type CsvCell, toCsv } from '../../lib/csv.ts'

/** Giới hạn an toàn cho xuất file từ trình duyệt (cửa hàng mục tiêu ≤ vài nghìn SKU). */
export const MAX_EXPORT_ROWS = 10_000

/** Tải toàn bộ kết quả lọc theo từng trang 100 dòng (giới hạn pageSize của API). */
export async function fetchAllSanPham(
  filters: Omit<SanPhamListParams, 'pageSize' | 'currentItem'>,
  signal?: AbortSignal,
): Promise<SanPhamListItem[]> {
  const rows: SanPhamListItem[] = []
  for (let currentItem = 0; ; currentItem += MAX_PAGE_SIZE) {
    const page = await fetchSanPhamList({ ...filters, pageSize: MAX_PAGE_SIZE, currentItem }, signal)
    rows.push(...page.data)
    if (rows.length >= page.meta.total || page.data.length === 0) return rows
    if (rows.length >= MAX_EXPORT_ROWS)
      throw new Error(`Quá ${MAX_EXPORT_ROWS} dòng — hãy lọc bớt trước khi xuất file`)
  }
}

/**
 * CSV danh sách hàng hóa. Cột giá vốn chỉ có khi API đã trả giá vốn (vai trò có quyền GIA_VON_XEM) —
 * client không tự thêm dữ liệu nhạy cảm. Tiền xuất dạng số nguyên VND, số lượng dạng số thập phân dấu chấm.
 */
export function sanPhamToCsv(rows: SanPhamListItem[], withCost: boolean): string {
  const headers = [
    'Mã hàng',
    'Mã vạch',
    'Tên hàng',
    'Nhóm hàng cha',
    'Nhóm hàng',
    'Thương hiệu',
    'Đơn vị',
    'Giá bán (VND)',
    ...(withCost ? ['Giá vốn bình quân (VND)'] : []),
    'Tồn kho',
    'Có thể bán',
    'Tồn hết hạn chờ hủy',
    'HSD gần nhất',
    'Theo dõi HSD',
    'Đang kinh doanh',
    'Nguồn dữ liệu',
  ]
  const data = rows.map((r): CsvCell[] => [
    r.maSKU,
    r.maVach,
    r.tenSanPham,
    r.tenDanhMucCha ?? '',
    r.tenDanhMuc,
    r.tenThuongHieu ?? '',
    r.donVi.tenDonVi,
    r.giaBan,
    ...(withCost ? [r.giaVonBinhQuan ?? null] : []),
    r.soLuongTon,
    r.soLuongCoTheBan,
    r.soLuongHetHan,
    r.hsdGanNhat ? formatLocalDate(r.hsdGanNhat) : '',
    r.theoDoiHanSuDung ? 'Có' : 'Không',
    r.dangKinhDoanh ? 'Có' : 'Không',
    r.loaiDuLieu === 'MO_PHONG' ? 'Mô phỏng' : 'Thật',
  ])
  return toCsv(headers, data)
}

export const exportFileName = (today: LocalDate) => `RSMart_hang-hoa_${today}.csv`
