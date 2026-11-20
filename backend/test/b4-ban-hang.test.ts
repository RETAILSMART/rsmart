/**
 * B4 — POS, trả hàng, sổ quỹ, kết ca trên MongoDB: chuỗi GHI (mở ca → bán tiền mặt có khách → gửi lại cùng
 * idempotencyKey → bán theo thùng, giảm giá dòng, thanh toán tách → trả hàng → hủy hóa đơn → thu/chi tay → kết ca lệch
 * tiền cần người duyệt) chạy song song trên bản demo và backend từ cùng dữ liệu → MỌI phản hồi giống hệt; trạng thái từng
 * bước được khẳng định. Sau đó: bất biến hóa đơn / sổ quỹ / tiền mặt trong ca / sổ kho và đối soát đúng trên MongoDB.
 *
 * Giao dịch ở đây CHỈ nạp document liên quan (phạm vi — services/banHang.ts phamVi*); bản demo lọc y hệt → song sinh
 * khớp nghĩa là phạm vi đủ cho nghiệp vụ.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants, assertPurchaseInvariants } from '../../frontend/src/test/invariants.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { TEST_PASSWORDS, type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const TN = 'THU_NGAN'
const QL = 'QUAN_LY'
const CHU = 'CHU_CUA_HANG'

beforeAll(async () => {
  be = await startBackend('rsmart_test_b4', { demoCustomers: true })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

const banhGoi = (soLuong: string) => ({
  maSKU: 'SP000001',
  maDonVi: 'GOI',
  soLuong,
  donGia: 22_000,
  giamGiaDong: 0,
  lo: null,
})
const hoaDon = (o: Record<string, unknown>) => ({
  giamGiaHoaDon: 0,
  tienKhachDua: null,
  xacNhanDoTuoi: false,
  ghiChu: null,
  maKhachHang: null,
  ...o,
})

describe('B4 — bán hàng: backend trả đúng như bản demo trên cả chuỗi ghi', () => {
  it('mở ca, bán, gửi lại, các lỗi khi bán', async () => {
    const sale1 = hoaDon({
      idempotencyKey: 'pos-may-1-000001',
      chiTiet: [banhGoi('2')],
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 44_000, maGiaoDich: null }],
      tienKhachDua: 50_000,
      maKhachHang: 'KH000001',
    })
    await t.same('POST', '/hoa-don', TN, sale1) // chưa mở ca
    await t.same('POST', '/ca-lam-viec', TN, { tienDauCa: 500_000, ghiChu: 'Ca sáng' })
    await t.same('POST', '/ca-lam-viec', TN, { tienDauCa: 0, ghiChu: null }) // đang có ca
    const hd1 = await t.same('POST', '/hoa-don', TN, sale1)
    expect(hd1.body).toMatchObject({ data: { maHoaDon: 'HD000001', tienThua: 6_000, tongThanhToan: 44_000 } })
    const again = await t.same('POST', '/hoa-don', TN, sale1) // POS gửi lại (mất mạng) → hóa đơn cũ, không ghi trùng
    expect(again.body).toMatchObject({ data: { maHoaDon: 'HD000001' } })
    // Bán theo thùng (24 lon) + giảm giá dòng; thanh toán tách chuyển khoản + tiền mặt
    await t.same(
      'POST',
      '/hoa-don',
      TN,
      hoaDon({
        idempotencyKey: 'pos-may-1-000002',
        chiTiet: [
          {
            maSKU: 'SP000580',
            maDonVi: 'THUNG',
            soLuong: '1',
            donGia: 288_000,
            giamGiaDong: 8_000,
            lo: null,
          },
        ],
        thanhToan: [
          { phuongThuc: 'CHUYEN_KHOAN', soTien: 200_000, maGiaoDich: 'VCB123456' },
          { phuongThuc: 'TIEN_MAT', soTien: 80_000, maGiaoDich: null },
        ],
        tienKhachDua: 100_000,
      }),
    )
    // Lỗi: giá POS cũ, sai tổng tiền, bia chưa xác nhận tuổi, vượt tồn
    await t.same(
      'POST',
      '/hoa-don',
      TN,
      hoaDon({
        idempotencyKey: 'pos-may-1-000003',
        chiTiet: [{ ...banhGoi('1'), donGia: 21_000 }],
        thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 21_000, maGiaoDich: null }],
      }),
    )
    await t.same(
      'POST',
      '/hoa-don',
      TN,
      hoaDon({
        idempotencyKey: 'pos-may-1-000004',
        chiTiet: [banhGoi('1')],
        thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 20_000, maGiaoDich: null }],
      }),
    )
    await t.same(
      'POST',
      '/hoa-don',
      TN,
      hoaDon({
        idempotencyKey: 'pos-may-1-000005',
        chiTiet: [
          { maSKU: 'SP000718', maDonVi: 'LON', soLuong: '1', donGia: 12_000, giamGiaDong: 0, lo: null },
        ],
        thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 12_000, maGiaoDich: null }],
      }),
    )
    await t.same(
      'POST',
      '/hoa-don',
      TN,
      hoaDon({
        idempotencyKey: 'pos-may-1-000006',
        chiTiet: [banhGoi('500')],
        thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 11_000_000, maGiaoDich: null }],
      }),
    )
  })

  it('trả hàng (gửi lại không trùng, trả quá số đã mua), hủy hóa đơn (đã có trả hàng / không có quyền / được)', async () => {
    const tra = {
      idempotencyKey: 'pos-may-1-tra-0001',
      maHoaDonGoc: 'HD000001',
      chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
      phuongThucHoan: 'TIEN_MAT',
      ghiChu: 'Khách đổi ý',
    }
    const th = await t.same('POST', '/tra-hang', TN, tra)
    expect(th.body).toMatchObject({ data: { maTraHang: 'TH000001', tongTienHoan: 22_000 } })
    await t.same('POST', '/tra-hang', TN, tra) // gửi lại
    await t.same('POST', '/tra-hang', TN, {
      ...tra,
      idempotencyKey: 'pos-may-1-tra-0002',
      chiTiet: [{ dong: 1, soLuong: '2', nhapLaiKho: true }],
    })
    await t.same('POST', '/hoa-don/HD000001/huy', QL, { lyDo: 'Nhầm' }) // đã có phiếu trả
    await t.same('POST', '/hoa-don/HD000002/huy', TN, { lyDo: 'Nhầm' }) // thu ngân không có quyền hủy
    await t.same('POST', '/hoa-don/HD000002/huy', QL, { lyDo: '' }) // thiếu lý do
    await t.same('POST', '/hoa-don/HD000002/huy', QL, { lyDo: 'Khách không lấy hàng' })
    await t.same('POST', '/hoa-don/HD000002/huy', QL, { lyDo: 'Lần nữa' }) // đã hủy
  })

  it('thu/chi tay: lập → hủy → hủy lại; phiếu theo chứng từ không hủy tay được', async () => {
    const chi = await t.same('POST', '/so-quy', CHU, {
      loaiPhieu: 'CHI',
      nhomThuChi: 'CHI_PHI_VAN_HANH',
      phuongThuc: 'TIEN_MAT',
      soTien: 30_000,
      doiTac: { loai: 'KHAC', ma: null, ten: 'Điện lực Hải Châu' },
      hachToanKetQuaKinhDoanh: true,
      ghiChu: 'Tiền điện tháng 11',
    })
    const ma = (chi.body as { data: { maPhieu: string } }).data.maPhieu
    await t.same('POST', '/so-quy', CHU, {
      loaiPhieu: 'THU',
      nhomThuChi: 'THU_KHAC',
      phuongThuc: 'CHUYEN_KHOAN',
      soTien: 15_000,
      doiTac: { loai: 'KHACH_HANG', ma: 'KH000002', ten: null },
      hachToanKetQuaKinhDoanh: true,
      ghiChu: 'Thu phí giao hàng',
    })
    await t.same('POST', `/so-quy/${ma}/huy`, CHU, { lyDo: 'Lập nhầm' })
    await t.same('POST', `/so-quy/${ma}/huy`, CHU, { lyDo: 'Lần nữa' })
    const phieuBan = (await t.backend('GET', '/so-quy?nhomThuChi=BAN_HANG', CHU)).body as {
      data: Array<{ maPhieu: string }>
    }
    await t.same('POST', `/so-quy/${phieuBan.data[0]?.maPhieu}/huy`, CHU, { lyDo: 'Thử' })
  })

  it('kết ca: lệch tiền cần người duyệt + lý do; người không có quyền duyệt bị từ chối; kết đúng', async () => {
    const ca = (await t.backend('GET', '/ca-lam-viec/hien-tai', TN)).body as {
      data: { maCa: string; tienCuoiCaDuKien: number }
    }
    const { maCa, tienCuoiCaDuKien } = ca.data
    // 500.000 đầu ca + 44.000 bán tiền mặt − 22.000 hoàn tiền (hóa đơn tách tiền mặt đã hủy)
    expect(tienCuoiCaDuKien).toBe(522_000)
    const thieu = tienCuoiCaDuKien - 2_000
    await t.same('POST', `/ca-lam-viec/${maCa}/ket-ca`, TN, {
      tienCuoiCaThucTe: thieu,
      ghiChu: null,
      maNguoiDuyet: null,
      matKhauNguoiDuyet: null,
    })
    await t.same('POST', `/ca-lam-viec/${maCa}/ket-ca`, TN, {
      tienCuoiCaThucTe: thieu,
      ghiChu: 'Thối nhầm',
      maNguoiDuyet: 'ND004',
      matKhauNguoiDuyet: TEST_PASSWORDS.thu_kho,
    })
    await t.same('POST', `/ca-lam-viec/${maCa}/ket-ca`, TN, {
      tienCuoiCaThucTe: thieu,
      ghiChu: null,
      maNguoiDuyet: 'ND002',
      matKhauNguoiDuyet: TEST_PASSWORDS.quan_ly, // backend kiểm mật khẩu; bản demo bỏ qua
    })
    await t.same('POST', `/ca-lam-viec/${maCa}/ket-ca`, TN, {
      tienCuoiCaThucTe: thieu,
      ghiChu: 'Thối nhầm cho khách',
      maNguoiDuyet: 'ND002',
      matKhauNguoiDuyet: TEST_PASSWORDS.quan_ly, // backend kiểm mật khẩu; bản demo bỏ qua
    })
    await t.same('POST', `/ca-lam-viec/${maCa}/ket-ca`, TN, {
      tienCuoiCaThucTe: thieu,
      ghiChu: 'Lần nữa',
      maNguoiDuyet: 'ND002',
      matKhauNguoiDuyet: TEST_PASSWORDS.quan_ly, // backend kiểm mật khẩu; bản demo bỏ qua
    })
  })

  it('kịch bản đi đúng nhánh ở cả hai bên', () => {
    expect(t.history.filter((h) => !h.includes(' GET '))).toEqual([
      '409 POST /hoa-don', // chưa mở ca
      '201 POST /ca-lam-viec',
      '409 POST /ca-lam-viec', // đang có ca
      '201 POST /hoa-don',
      '200 POST /hoa-don', // gửi lại → hóa đơn cũ
      '201 POST /hoa-don', // thùng + giảm giá dòng + thanh toán tách
      '409 POST /hoa-don', // giá POS cũ
      '400 POST /hoa-don', // sai tổng tiền
      '400 POST /hoa-don', // bia chưa xác nhận tuổi
      '409 POST /hoa-don', // vượt tồn (TON_KHO_KHONG_DU)
      '201 POST /tra-hang',
      '200 POST /tra-hang', // gửi lại
      '400 POST /tra-hang', // trả quá số đã mua
      '409 POST /hoa-don/HD000001/huy', // đã có phiếu trả
      '403 POST /hoa-don/HD000002/huy', // thu ngân
      '400 POST /hoa-don/HD000002/huy', // thiếu lý do
      '200 POST /hoa-don/HD000002/huy',
      '409 POST /hoa-don/HD000002/huy', // đã hủy
      '201 POST /so-quy',
      '201 POST /so-quy',
      '200 POST /so-quy/PC000002/huy', // PC000001 là phiếu hoàn tiền của phiếu trả TH000001
      '409 POST /so-quy/PC000002/huy', // đã hủy
      '409 POST /so-quy/PT000003/huy', // phiếu thu theo hóa đơn — không hủy tay
      '403 POST /ca-lam-viec/CA000001/ket-ca', // lệch tiền, chưa có người duyệt
      '403 POST /ca-lam-viec/CA000001/ket-ca', // thủ kho không có quyền duyệt
      '400 POST /ca-lam-viec/CA000001/ket-ca', // thiếu lý do chênh lệch
      '200 POST /ca-lam-viec/CA000001/ket-ca',
      '409 POST /ca-lam-viec/CA000001/ket-ca', // ca đã kết
    ])
  })
})

describe('B4 — sau chuỗi ghi: đọc giống hệt, dữ liệu nhất quán', () => {
  it.each([
    '/hoa-don',
    '/hoa-don?trangThai=HOAN_THANH',
    '/hoa-don?phuongThuc=CHUYEN_KHOAN',
    '/hoa-don?maKhachHang=KH000001',
    '/hoa-don?tuNgay=2026-11-13&denNgay=2026-11-13',
    '/hoa-don?tuNgay=2026-11-14',
    '/hoa-don/HD000001',
    '/hoa-don/HD000002',
    '/tra-hang',
    '/tra-hang/TH000001',
    '/ca-lam-viec/CA000001',
    '/so-quy',
    '/so-quy?tuNgay=2026-11-13&denNgay=2026-11-13',
    '/so-quy?tuNgay=2026-11-14&denNgay=2026-11-30',
    '/so-quy?loaiQuy=TIEN_MAT',
    '/so-quy?loaiQuy=NGAN_HANG&loaiPhieu=THU',
    '/so-quy/PC000001',
    '/so-quy/PC000002',
    '/khach-hang/KH000001',
    '/khach-hang/KH000002',
    '/san-pham/SP000001/the-kho',
    '/san-pham/SP000580/the-kho',
    '/bao-cao/cuoi-ngay',
  ])('GET %s', async (path) => {
    await t.same('GET', path, CHU)
  })

  it('thu ngân chỉ xem được ca của mình — giống hệt', async () => {
    await t.same('GET', '/ca-lam-viec/hien-tai', TN)
    await t.same('GET', '/ca-lam-viec/CA000001', TN)
  })

  it('bất biến (hóa đơn, phân bổ giảm giá, sổ quỹ ↔ thanh toán, tiền mặt trong ca, sổ kho) và đối soát đúng', async () => {
    await assertInvariants()
    await assertPurchaseInvariants()
    await t.onDemoData(async () => {
      await assertInvariants()
      await assertPurchaseInvariants()
    })
    expect((await doiSoatKho(be.db)).chenhLech).toEqual([])
    expect((await doiSoatBanHang(be.db)).chenhLech).toEqual([])
    expect((await doiSoatMuaHang(be.db)).chenhLech).toEqual([])
  })
})
