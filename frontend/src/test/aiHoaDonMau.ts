/**
 * BỘ HÓA ĐƠN MẪU cho lớp AI (Phase 6 · S2): 35 ngày bán hàng (02/11 → 06/12/2026) chạy qua ĐÚNG các API của POS
 * (handler + dịch vụ dùng chung với backend, kiểm schema MongoDB) với đồng hồ cố định từng thời điểm → hóa đơn, phiếu trả,
 * sự kiện hết hàng, lịch sử giá, KM, lô, tồn… có hình dạng đúng như POS ghi vào DB `rsmart`.
 *
 * Dùng làm dữ liệu test cho pipeline lịch sử bán của AI (ai/src/rsmart_sales_history.py); file do
 * scripts/ai-hoa-don-mau.test.ts ghi / so khớp. ĐÂY LÀ DỮ LIỆU MẪU: không nạp
 * vào DB thật, không trình bày như số thật (CLAUDE.md §0.8).
 *
 * Kịch bản (tất định — cùng mã nguồn → cùng file):
 * - Ngày 0: mở cửa, nhập tồn đầu cho 12 mặt hàng (nhiều nhóm; 2 mặt hàng bán cả theo thùng 24).
 * - Mỗi ngày: mở ca 00:05, bán theo nhu cầu (thứ 6–CN đông hơn), kết ca 23:55 đúng tiền.
 * - SP000067 tồn ít → hết hàng ngày ~4, nhập lại ngày 9 (sự kiện hết hàng mở / đóng → ngày bị kiểm duyệt).
 * - SP000015 mở bán ngày 19 (mới nhập lần đầu) → chưa đủ 28 ngày lịch sử.
 * - Hóa đơn 23:40 và 00:10 giờ VN (ngày UTC khác ngày VN); 1 hóa đơn bị hủy; trả hàng sau 2 ngày và sau 10 ngày;
 *   1 lần bán theo thùng; đổi giá SP000013 ngày 19; KM giảm 10% SP000197 từ 23/11 đến 27/11; 1 hóa đơn bán offline.
 */
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { CaLamViec, HoaDon, ItemResponse, SanPhamChiTiet } from '../api/types.ts'
import { addDays } from '../domain/date.ts'
import { collection } from '../nghiep-vu/db.ts'
import type { CollectionName } from '../nghiep-vu/records.ts'

export const NGAY_BAT_DAU = '2026-11-02'
export const SO_NGAY = 35

/** Collection AI đọc mà kịch bản có thể đổi (thay nguyên collection trên nền database/seed). */
export const COLLECTIONS_MAU: readonly CollectionName[] = [
  'Hoa_don',
  'Tra_hang',
  'Su_kien_het_hang',
  'Lich_su_gia',
  'Khuyen_mai',
  'Lo_hang',
  'Ton_kho',
  'Phieu_nhap',
]

/** Mặt hàng bán đều + nhu cầu trung bình / ngày (đơn vị cơ bản). */
const HANG: ReadonlyArray<{ maSKU: string; nhuCau: number; hsdNgay: number }> = [
  { maSKU: 'SP000001', nhuCau: 2, hsdNgay: 200 },
  { maSKU: 'SP000013', nhuCau: 3, hsdNgay: 120 },
  { maSKU: 'SP000041', nhuCau: 1.5, hsdNgay: 300 },
  { maSKU: 'SP000043', nhuCau: 1.2, hsdNgay: 200 },
  { maSKU: 'SP000048', nhuCau: 1, hsdNgay: 150 },
  { maSKU: 'SP000086', nhuCau: 0.8, hsdNgay: 300 },
  { maSKU: 'SP000089', nhuCau: 2.5, hsdNgay: 300 },
  { maSKU: 'SP000178', nhuCau: 1, hsdNgay: 400 },
  { maSKU: 'SP000193', nhuCau: 6, hsdNgay: 300 },
  { maSKU: 'SP000196', nhuCau: 8, hsdNgay: 300 },
  { maSKU: 'SP000197', nhuCau: 4, hsdNgay: 200 },
  { maSKU: 'SP000233', nhuCau: 2, hsdNgay: 45 },
]
const HET_HANG = { maSKU: 'SP000067', nhuCau: 3, nhapLaiNgay: 9, soLuong: 60 }
const HANG_MOI = { maSKU: 'SP000015', nhuCau: 2, moBanNgay: 19, soLuong: 80 }
const DOI_GIA = { maSKU: 'SP000013', ngay: 19, giaMoi: 49_000 }
const KM = { maSKU: 'SP000197', taoNgay: 20, tuNgay: 21, denNgay: 25 }
const NCC = 'NCC001'

/** Giờ Việt Nam → thời điểm UTC. */
const luc = (ngay: string, gio: string) => new Date(`${ngay}T${gio}:00+07:00`).toISOString()

/** Số giả ngẫu nhiên tất định trong [0, 1): FNV-1a + trộn bit (fmix32) — chuỗi gần giống nhau vẫn cho số khác hẳn. */
function ngauNhien(key: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 0x1_0000_0000
}

const heSoThu = (ngay: string) =>
  [1.25, 1, 1, 1, 1, 1.15, 1.3][new Date(`${ngay}T12:00:00+07:00`).getUTCDay()] ?? 1

function nhuCau(maSKU: string, tb: number, ngay: string, i: number): number {
  const kmTu = addDays(NGAY_BAT_DAU, KM.tuNgay)
  const kmDen = addDays(NGAY_BAT_DAU, KM.denNgay)
  const km = maSKU === KM.maSKU && ngay >= kmTu && ngay <= kmDen ? 1.5 : 1
  const gia = maSKU === DOI_GIA.maSKU && i >= DOI_GIA.ngay ? 0.9 : 1
  return Math.floor(tb * heSoThu(ngay) * km * gia * (0.3 + 1.4 * ngauNhien(`${maSKU}|${ngay}`)) + 0.5)
}

interface Dong {
  maSKU: string
  maDonVi: string
  soLuong: string
  donGia: number
}

/** Chạy kịch bản; `setNow` đặt đồng hồ (giả) của API giả lập. Trả các collection đã bỏ `_id`. */
export async function sinhHoaDonMau(
  setNow: (iso: string) => void,
): Promise<{ meta: Record<string, unknown>; collections: Record<string, unknown[]> }> {
  const gia = new Map<string, Map<string, number>>() // maSKU → đơn vị → giá bán
  const ton = new Map<string, number>() // tồn bán được ước tính (đơn vị cơ bản) — để không bán quá
  const ten = new Map<string, string>()
  const docSP = async (maSKU: string) => {
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${maSKU}`)).data
    gia.set(
      maSKU,
      new Map([
        [sp.maDonVi, sp.giaBan],
        ...sp.donViQuyDoi.map((d) => [d.maDonVi, d.giaBan] as [string, number]),
      ]),
    )
    ten.set(maSKU, sp.maDonVi)
    return sp
  }

  const nhap = async (
    ngay: string,
    gio: string,
    dong: Array<{ maSKU: string; soLuong: number; hsdNgay: number }>,
  ) => {
    setNow(luc(ngay, gio))
    const chiTiet = []
    for (const d of dong) {
      const sp = await docSP(d.maSKU)
      chiTiet.push({
        maSKU: d.maSKU,
        maDonVi: sp.maDonVi,
        soLuong: String(d.soLuong),
        donGia: Math.round((sp.giaBan * 0.7) / 100) * 100,
        giamGia: 0,
        ngaySanXuat: sp.theoDoiHanSuDung ? addDays(ngay, -5) : null,
        hanSuDung: sp.theoDoiHanSuDung ? addDays(ngay, d.hsdNgay) : null,
        soLoNhaSanXuat: null,
      })
      ton.set(d.maSKU, (ton.get(d.maSKU) ?? 0) + d.soLuong)
    }
    await apiSend('POST', '/phieu-nhap', {
      maNhaCungCap: NCC,
      maDatHangNhap: null,
      chiTiet,
      giamGiaPhieu: 0,
      chiPhiNhap: 0,
      daTra: 0,
      phuongThucTra: 'TIEN_MAT',
      ghiChu: 'Bộ hóa đơn mẫu cho AI',
      hoanThanh: true,
    })
  }

  let soHoaDon = 0
  const ban = async (
    ngay: string,
    gio: string,
    dong: Dong[],
    o: { chuyenKhoan?: boolean; offlineLuc?: string; key?: string } = {},
  ): Promise<HoaDon> => {
    setNow(luc(ngay, gio))
    soHoaDon += 1
    const tong = dong.reduce((s, d) => s + Number(d.soLuong) * d.donGia, 0)
    const body = (soTien: number) => ({
      idempotencyKey: o.key ?? `hoa-don-mau-${String(soHoaDon).padStart(5, '0')}`,
      maKhachHang: null,
      chiTiet: dong.map((d) => ({ ...d, giamGiaDong: 0, lo: null })),
      giamGiaHoaDon: 0,
      thanhToan: [
        o.chuyenKhoan
          ? {
              phuongThuc: 'CHUYEN_KHOAN' as const,
              soTien,
              maGiaoDich: `CK${String(soHoaDon).padStart(6, '0')}`,
            }
          : { phuongThuc: 'TIEN_MAT' as const, soTien, maGiaoDich: null },
      ],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
      ...(o.offlineLuc ? { banOffline: true, thoiDiemBan: luc(ngay, o.offlineLuc) } : {}),
    })
    try {
      return (await apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', body(tong))).data
    } catch (e) {
      // KM tự áp dụng → máy chủ báo số tiền đúng, POS thu lại đúng số đó
      if (!(e instanceof ApiError) || e.code !== 'TONG_TIEN_DA_THAY_DOI') throw e
      const dung = (e.details as { tongThanhToan: number }).tongThanhToan
      return (await apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', body(dung))).data
    }
  }

  const hoaDonTheoNgay = new Map<number, HoaDon[]>()

  for (let i = 0; i < SO_NGAY; i++) {
    const ngay = addDays(NGAY_BAT_DAU, i)
    setNow(luc(ngay, '00:05'))
    const ca = (
      await apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 1_000_000, ghiChu: null })
    ).data

    if (i === 0) {
      // Tồn đầu: đủ ~1,6 lần nhu cầu 35 ngày (trừ phần đang có)
      const dong = []
      for (const h of HANG) {
        const sp = await docSP(h.maSKU)
        ton.set(h.maSKU, Number(sp.soLuongCoTheBan))
        const can = Math.ceil(h.nhuCau * SO_NGAY * 1.6) - Number(sp.soLuongCoTheBan)
        if (can > 0) dong.push({ maSKU: h.maSKU, soLuong: can, hsdNgay: h.hsdNgay })
      }
      await nhap(ngay, '00:20', dong)
      const het = await docSP(HET_HANG.maSKU)
      ton.set(HET_HANG.maSKU, Number(het.soLuongCoTheBan))
      await docSP(HANG_MOI.maSKU)
      ton.set(HANG_MOI.maSKU, 0)
    }
    if (i === HET_HANG.nhapLaiNgay)
      await nhap(ngay, '09:00', [{ maSKU: HET_HANG.maSKU, soLuong: HET_HANG.soLuong, hsdNgay: 200 }])
    if (i === HANG_MOI.moBanNgay)
      await nhap(ngay, '08:00', [{ maSKU: HANG_MOI.maSKU, soLuong: HANG_MOI.soLuong, hsdNgay: 200 }])
    if (i === DOI_GIA.ngay) {
      setNow(luc(ngay, '06:00'))
      await apiSend('PATCH', '/bang-gia', {
        thayDoi: [{ maSKU: DOI_GIA.maSKU, maDonVi: ten.get(DOI_GIA.maSKU), giaBan: DOI_GIA.giaMoi }],
        ghiChu: 'Nhà cung cấp tăng giá',
      })
      await docSP(DOI_GIA.maSKU)
    }
    if (i === KM.taoNgay) {
      setNow(luc(ngay, '10:00'))
      await apiSend('POST', '/khuyen-mai', {
        tenKhuyenMai: 'Giảm 10% trà xanh',
        moTa: null,
        hinhThuc: 'GIAM_GIA_HANG',
        apDungCho: {
          loai: 'SAN_PHAM',
          maDanhMuc: [],
          baoGomDanhMucCon: false,
          maDanhMucLoaiTru: [],
          maSKU: [KM.maSKU],
        },
        dieuKien: { soLuongToiThieuMoiDong: null, giaTriDonToiThieu: null },
        uuDai: {
          phanTramGiam: '10',
          soTienGiam: null,
          giamToiDaMoiDong: null,
          giamToiDaHoaDon: null,
          hangTang: null,
        },
        tuNgay: addDays(NGAY_BAT_DAU, KM.tuNgay),
        denNgay: addDays(NGAY_BAT_DAU, KM.denNgay),
        lichApDung: { thuTrongTuan: null, khungGio: null },
        nhomKhachHangApDung: null,
        choPhepCongDon: false,
        uuTien: 100,
        gioiHanLuotMoiKhach: null,
        tongLuotToiDa: null,
        kichHoat: true,
      })
    }

    // Nhu cầu trong ngày → các dòng (không bán quá tồn — phần thiếu là nhu cầu bị mất)
    const dongNgay: Dong[] = []
    const ds = [
      ...HANG,
      HET_HANG,
      ...(i >= HANG_MOI.moBanNgay ? [{ maSKU: HANG_MOI.maSKU, nhuCau: HANG_MOI.nhuCau }] : []),
    ]
    for (const h of ds) {
      const muon = nhuCau(h.maSKU, h.nhuCau, ngay, i)
      const coThe = Math.min(muon, ton.get(h.maSKU) ?? 0)
      if (coThe <= 0) continue
      ton.set(h.maSKU, (ton.get(h.maSKU) ?? 0) - coThe)
      const donVi = ten.get(h.maSKU) as string
      dongNgay.push({
        maSKU: h.maSKU,
        maDonVi: donVi,
        soLuong: String(coThe),
        donGia: gia.get(h.maSKU)?.get(donVi) ?? 0,
      })
    }
    // Gom 1–3 dòng / hóa đơn, rải từ 06:30 tới 22:30
    const nhom: Dong[][] = []
    for (let k = 0; k < dongNgay.length;) {
      const n = 1 + Math.floor(ngauNhien(`nhom|${ngay}|${k}`) * 3)
      nhom.push(dongNgay.slice(k, k + n))
      k += n
    }
    const hoaDon: HoaDon[] = []
    for (const [k, dong] of nhom.entries()) {
      const phut = 390 + Math.floor((k * 960) / Math.max(1, nhom.length))
      const gio = `${String(Math.floor(phut / 60)).padStart(2, '0')}:${String(phut % 60).padStart(2, '0')}`
      hoaDon.push(await ban(ngay, gio, dong, { chuyenKhoan: k % 5 === 4 }))
    }

    // Tình huống đặc biệt
    if (i === 3) hoaDon.push(await ban(ngay, '23:40', [dongGia('SP000196', '2')])) // 16:40Z — cùng ngày VN
    if (i === 4) hoaDon.push(await ban(ngay, '00:10', [dongGia('SP000196', '3')])) // 17:10Z ngày hôm trước (UTC)
    if (i === 14) {
      const thung = gia.get('SP000193')?.get('THUNG') ?? 0
      hoaDon.push(
        await ban(ngay, '17:00', [{ maSKU: 'SP000193', maDonVi: 'THUNG', soLuong: '1', donGia: thung }]),
      )
    }
    if (i === 11) {
      const huy = await ban(ngay, '12:00', [dongGia('SP000089', '4')])
      setNow(luc(ngay, '12:30'))
      await apiSend('POST', `/hoa-don/${huy.maHoaDon}/huy`, { lyDo: 'Khách đổi ý, hủy ngay tại quầy' })
    }
    if (i === 30) {
      hoaDon.push(
        await ban(ngay, '15:00', [dongGia('SP000001', '2'), dongGia('SP000041', '1')], {
          offlineLuc: '14:20',
        }),
      )
    }
    if (i === 9 || i === 24) {
      // Trả hàng: sau 2 ngày (AI trừ vào ngày bán gốc) và sau 10 ngày (AI bỏ qua — quá 7 ngày)
      const goc = hoaDonTheoNgay.get(i === 9 ? 7 : 14)?.[0]
      const dong = goc?.chiTiet[0]
      if (goc && dong) {
        setNow(luc(ngay, '16:00'))
        await apiSend('POST', '/tra-hang', {
          idempotencyKey: `tra-hang-mau-${i}`,
          maHoaDonGoc: goc.maHoaDon,
          chiTiet: [{ dong: dong.dong, soLuong: '1', nhapLaiKho: true }],
          phuongThucHoan: 'TIEN_MAT',
          ghiChu: null,
        })
      }
    }
    hoaDonTheoNgay.set(i, hoaDon)

    setNow(luc(ngay, '23:55'))
    const hienTai = (await apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai')).data
    await apiSend('POST', `/ca-lam-viec/${ca.maCa}/ket-ca`, {
      tienCuoiCaThucTe: hienTai?.tienCuoiCaDuKien ?? 0,
      ghiChu: null,
      maNguoiDuyet: null,
      matKhauNguoiDuyet: null,
    })
  }

  function dongGia(maSKU: string, soLuong: string): Dong {
    const donVi = ten.get(maSKU) as string
    return { maSKU, maDonVi: donVi, soLuong, donGia: gia.get(maSKU)?.get(donVi) ?? 0 }
  }

  const collections: Record<string, unknown[]> = {}
  for (const name of COLLECTIONS_MAU) {
    collections[name] = (await collection(name)).map((d) => {
      const rest: Record<string, unknown> = { ...(d as unknown as Record<string, unknown>) }
      delete rest._id // _id sinh ngẫu nhiên — AI không đọc
      return rest
    })
  }
  return {
    meta: {
      moTa: 'Bộ hóa đơn MẪU cho test AI (Phase 6 · S2) — sinh qua API POS, KHÔNG phải số thật',
      sinhBoi: 'frontend/src/test/aiHoaDonMau.ts (npm run fixtures:ai-hoa-don)',
      tuNgay: NGAY_BAT_DAU,
      denNgay: addDays(NGAY_BAT_DAU, SO_NGAY - 1),
      thayCollection: COLLECTIONS_MAU,
    },
    collections,
  }
}
