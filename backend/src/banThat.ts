/**
 * Chuyển database sang CHẾ ĐỘ BÁN THẬT — chủ dự án chốt 18/11/2026 ("tạo lại database sạch"):
 * giữ danh mục hàng (đổi nhãn MO_PHONG → THAT vì cửa hàng dùng làm danh mục thật), đơn vị, nhóm hàng, nhà cung cấp (đổi
 * nhãn), điều kiện mua, lịch sử giá, người dùng, vai trò, cấu hình; BỎ lô / sổ kho / phiếu tồn đầu kỳ / khuyến mại / sự kiện
 * hết hàng mô phỏng; tồn kho tính lại = Σ lô còn lại (thường = 0). Sau đó nhập tồn đầu kỳ thật ở Hàng hóa › Tồn đầu kỳ.
 *
 * Chỉ chạy trên database CHƯA bán: không hóa đơn, không phiếu trả, không phiếu nhập mua, không kiểm kho / xuất hủy.
 * Toàn bộ trong một giao dịch MongoDB; người gọi sao lưu trước (scripts/ban-that.ts).
 */
import { Decimal128, type Db } from 'mongodb'

export interface KetQuaBanThat {
  loMoPhong: number
  soKho: number
  phieuTonDauKy: number
  khuyenMai: number
  suKienHetHang: number
  khachHang: number
  doiNhanSanPham: number
  doiNhanNhaCungCap: number
  tonKhoTinhLai: number
}

const COUNT_BLOCKERS: Array<[string, Record<string, unknown>, string]> = [
  ['Hoa_don', {}, 'hóa đơn'],
  ['Tra_hang', {}, 'phiếu trả hàng'],
  ['Phieu_nhap', { loaiPhieu: 'NHAP_MUA' }, 'phiếu nhập mua'],
  ['Phieu_kiem_kho', {}, 'phiếu kiểm kho'],
  ['Phieu_xuat_huy', {}, 'phiếu xuất hủy'],
  ['Dat_hang', {}, 'đơn đặt hàng'],
]

/** Lý do không chuyển được (database đã bán / đã có chứng từ thật) hoặc null. */
export async function lyDoKhongChuyen(db: Db): Promise<string | null> {
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name))
  for (const [c, q, ten] of COUNT_BLOCKERS) {
    if (!names.has(c)) continue
    const n = await db.collection(c).countDocuments(q, { limit: 1 })
    if (n) return `Database đã có ${ten} — chỉ chuyển được khi chưa bán / chưa có chứng từ thật`
  }
  return null
}

export async function xemTruocBanThat(db: Db): Promise<KetQuaBanThat> {
  const lots = await db
    .collection('Lo_hang')
    .find({ loaiDuLieu: 'MO_PHONG' }, { projection: { maLoHang: 1 } })
    .toArray()
  const codes = lots.map((l) => l.maLoHang as string)
  return {
    loMoPhong: lots.length,
    soKho: await db.collection('The_kho').countDocuments({ maLoHang: { $in: codes } }),
    phieuTonDauKy: await db
      .collection('Phieu_nhap')
      .countDocuments({ loaiPhieu: 'TON_DAU_KY', 'chiTiet.maLoHang': { $in: codes } }),
    khuyenMai: await db.collection('Khuyen_mai').countDocuments({ loaiDuLieu: 'MO_PHONG' }),
    suKienHetHang: await db.collection('Su_kien_het_hang').countDocuments({}),
    khachHang: await db.collection('Khach_hang').countDocuments({ loaiDuLieu: 'MO_PHONG' }),
    doiNhanSanPham: await db.collection('San_pham').countDocuments({ loaiDuLieu: 'MO_PHONG' }),
    doiNhanNhaCungCap: await db.collection('Nha_cung_cap').countDocuments({ loaiDuLieu: 'MO_PHONG' }),
    tonKhoTinhLai: await db.collection('Ton_kho').countDocuments({}),
  }
}

export async function chuyenSangBanThat(
  db: Db,
  client: import('mongodb').MongoClient,
  opts: { now?: Date; nguoiThucHien?: string } = {},
): Promise<KetQuaBanThat> {
  const why = await lyDoKhongChuyen(db)
  if (why) throw new Error(why)
  const now = opts.now ?? new Date()
  const today = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)
  const session = client.startSession()
  try {
    let out!: KetQuaBanThat
    await session.withTransaction(async () => {
      const s = { session }
      const lots = await db
        .collection('Lo_hang')
        .find({ loaiDuLieu: 'MO_PHONG' }, { ...s, projection: { maLoHang: 1 } })
        .toArray()
      const codes = lots.map((l) => l.maLoHang as string)
      const soKho = (await db.collection('The_kho').deleteMany({ maLoHang: { $in: codes } }, s)).deletedCount
      const pn = (
        await db
          .collection('Phieu_nhap')
          .deleteMany({ loaiPhieu: 'TON_DAU_KY', 'chiTiet.maLoHang': { $in: codes } }, s)
      ).deletedCount
      await db.collection('Lo_hang').deleteMany({ loaiDuLieu: 'MO_PHONG' }, s)
      const km = (await db.collection('Khuyen_mai').deleteMany({ loaiDuLieu: 'MO_PHONG' }, s)).deletedCount
      const sk = (await db.collection('Su_kien_het_hang').deleteMany({}, s)).deletedCount
      const kh = (await db.collection('Khach_hang').deleteMany({ loaiDuLieu: 'MO_PHONG' }, s)).deletedCount
      const sp = (
        await db
          .collection('San_pham')
          .updateMany({ loaiDuLieu: 'MO_PHONG' }, { $set: { loaiDuLieu: 'THAT' } }, s)
      ).modifiedCount
      const ncc = (
        await db
          .collection('Nha_cung_cap')
          .updateMany({ loaiDuLieu: 'MO_PHONG' }, { $set: { loaiDuLieu: 'THAT' } }, s)
      ).modifiedCount
      // Tồn = Σ lô còn lại (lô thật nếu đã nhập); không còn lô → 0, chưa có giá vốn bình quân
      const remain = await db
        .collection('Lo_hang')
        .aggregate<{ _id: string; q: Decimal128 }>(
          [{ $group: { _id: '$maSKU', q: { $sum: '$soLuongTon' } } }],
          s,
        )
        .toArray()
      const qty = new Map(remain.map((r) => [r._id, r.q]))
      const rows = await db
        .collection('Ton_kho')
        .find({}, { ...s, projection: { maSKU: 1, giaVonBinhQuan: 1 } })
        .toArray()
      for (const r of rows) {
        const q = qty.get(r.maSKU as string)
        await db.collection('Ton_kho').updateOne(
          { _id: r._id },
          {
            $set: {
              soLuongTon: q ?? Decimal128.fromString('0'),
              soLuongDaGiuCho: Decimal128.fromString('0'),
              soLuongDatHangChoNhap: Decimal128.fromString('0'),
              ...(q ? {} : { giaVonBinhQuan: null }),
              ngayCapNhat: now,
            },
          },
          s,
        )
      }
      const cfg = await db.collection('Cau_hinh').findOne({}, s)
      if (cfg)
        await db.collection('Cau_hinh').updateOne(
          { _id: cfg._id },
          {
            $set: {
              ngayKhoiTao: today,
              phienBanDuLieu: `${String(cfg.phienBanDuLieu ?? 'rsmart')}+ban_that`,
              ngayCapNhat: now,
            },
          },
          s,
        )
      out = {
        loMoPhong: codes.length,
        soKho,
        phieuTonDauKy: pn,
        khuyenMai: km,
        suKienHetHang: sk,
        khachHang: kh,
        doiNhanSanPham: sp,
        doiNhanNhaCungCap: ncc,
        tonKhoTinhLai: rows.length,
      }
    })
    return out
  } finally {
    await session.endSession()
  }
}
