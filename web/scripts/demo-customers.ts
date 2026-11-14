/**
 * ~300 khách hàng MÔ PHỎNG cho giao diện (chủ dự án duyệt 13/11/2026 — plan.md 0.5 / 2.15).
 * - Chỉ sinh trong dữ liệu demo của web; database/seed vẫn 0 khách hàng (DATA_MODEL D12).
 * - Tên & SĐT sinh ngẫu nhiên có seed cố định (42) → chạy lại giống hệt. SĐT ngẫu nhiên CÓ THỂ trùng số của người
 *   thật: không dùng để gọi/nhắn tin; mọi bản ghi gắn loaiDuLieu = MO_PHONG (đề xuất DMC-09) và ghi chú cảnh báo.
 * - Chưa có lịch sử mua (tongChiTieu = 0): lịch sử bán demo sinh ở Sprint UI-4.
 */
import { createHash } from 'node:crypto'

export const DEMO_CUSTOMER_COUNT = 300
export const DEMO_CUSTOMER_VERSION = 'khach-hang-mo-phong-v1'
const CREATED = '2026-11-11T17:00:00.000Z'

/** PRNG mulberry32 — đủ tốt cho dữ liệu demo, deterministic. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HO = [
  ['Nguyễn', 30],
  ['Trần', 11],
  ['Lê', 9],
  ['Phạm', 7],
  ['Hoàng', 5],
  ['Huỳnh', 5],
  ['Phan', 4],
  ['Võ', 5],
  ['Vũ', 3],
  ['Đặng', 3],
  ['Bùi', 3],
  ['Đỗ', 3],
  ['Hồ', 3],
  ['Ngô', 3],
  ['Dương', 2],
  ['Lý', 1],
] as const
const DEM_NAM = ['Văn', 'Hữu', 'Đức', 'Minh', 'Quang', 'Thành', 'Công', 'Xuân', 'Anh', 'Gia']
const DEM_NU = ['Thị', 'Ngọc', 'Thu', 'Thanh', 'Mỹ', 'Kim', 'Bảo', 'Diệu', 'Hồng', 'Phương']
const TEN_NAM = [
  'An',
  'Bình',
  'Cường',
  'Dũng',
  'Đạt',
  'Hải',
  'Hiếu',
  'Hoàng',
  'Huy',
  'Khánh',
  'Long',
  'Nam',
  'Phong',
  'Phúc',
  'Quân',
  'Sơn',
  'Tài',
  'Thắng',
  'Toàn',
  'Trung',
  'Tuấn',
  'Việt',
  'Khoa',
  'Lộc',
]
const TEN_NU = [
  'Anh',
  'Châu',
  'Dung',
  'Giang',
  'Hà',
  'Hạnh',
  'Hằng',
  'Hương',
  'Lan',
  'Linh',
  'Loan',
  'Mai',
  'My',
  'Nga',
  'Ngân',
  'Nhung',
  'Oanh',
  'Phương',
  'Quyên',
  'Thảo',
  'Trang',
  'Trinh',
  'Tuyết',
  'Vy',
  'Yến',
]
/** Đầu số di động Việt Nam đang dùng (10 chữ số). */
const DAU_SO = [
  '032',
  '033',
  '034',
  '035',
  '036',
  '037',
  '038',
  '039',
  '056',
  '058',
  '059',
  '070',
  '076',
  '077',
  '078',
  '079',
  '081',
  '082',
  '083',
  '084',
  '085',
  '086',
  '088',
  '089',
  '090',
  '091',
  '093',
  '094',
  '096',
  '097',
  '098',
]

const objectId = (ma: string) => createHash('md5').update(`Khach_hang:${ma}`).digest('hex').slice(0, 24)

export function buildDemoCustomers(count = DEMO_CUSTOMER_COUNT): Array<Record<string, unknown>> {
  const r = rng(42)
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] as T
  const weighted = () => {
    const total = HO.reduce((s, [, w]) => s + w, 0)
    let x = r() * total
    for (const [ho, w] of HO) if ((x -= w) < 0) return ho
    return 'Nguyễn'
  }
  const phones = new Set<string>()
  const out: Array<Record<string, unknown>> = []
  for (let i = 1; i <= count; i++) {
    const nu = r() < 0.55
    const ten = `${weighted()} ${pick(nu ? DEM_NU : DEM_NAM)} ${pick(nu ? TEN_NU : TEN_NAM)}`
    let phone: string
    do phone = pick(DAU_SO) + String(Math.floor(r() * 10_000_000)).padStart(7, '0')
    while (phones.has(phone))
    phones.add(phone)
    const g = r()
    const nhom = g < 0.8 ? 'NKH_THANH_VIEN' : g < 0.92 ? 'NKH_VIP' : null
    let ngaySinh: string | null = null
    if (r() < 0.7) {
      const y = 1960 + Math.floor(r() * 47)
      const m = 1 + Math.floor(r() * 12)
      const d = 1 + Math.floor(r() * 28)
      ngaySinh = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
    const ma = `KH${String(i).padStart(6, '0')}`
    out.push({
      _id: objectId(ma),
      maKhachHang: ma,
      tenKhachHang: ten,
      soDienThoai: phone,
      maNhom: nhom,
      gioiTinh: r() < 0.1 ? null : nu ? 'NU' : 'NAM',
      ngaySinh,
      diaChi: null,
      email: null,
      diemTichLuy: 0,
      congNo: 0,
      tongChiTieu: 0,
      dangHoatDong: r() >= 0.03,
      ghiChu: 'Dữ liệu mô phỏng — tên và số điện thoại sinh ngẫu nhiên, không dùng để liên hệ.',
      loaiDuLieu: 'MO_PHONG',
      ngayTao: CREATED,
      ngayCapNhat: CREATED,
    })
  }
  return out
}
