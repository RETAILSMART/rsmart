// RSMart — kiểm chứng DB thật sau khi nạp seed (chỉ đọc, trừ phần test âm chạy trong transaction rồi hủy).
// Dùng: DB_NAME=rsmart SEED_DIR=database/seed mongosh "<MONGODB_URI>" --quiet --file database/scripts/verify_db.js
const fs = require('fs');
const path = require('path');

const dbName = process.env.DB_NAME;
const seedDir = process.env.SEED_DIR;
const d = db.getSiblingDB(dbName);
let failed = 0;
const ok = (name, cond, detail) => {
  print(`${cond ? '[PASS]' : '[FAIL]'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failed += 1;
};

// 1. Số bản ghi khớp file seed
for (const f of fs.readdirSync(seedDir).filter((x) => x.endsWith('.json')).sort()) {
  const name = f.replace(/\.json$/, '');
  const expected = JSON.parse(fs.readFileSync(path.join(seedDir, f), 'utf8')).length;
  const got = d.getCollection(name).countDocuments();
  ok(`Số bản ghi ${name}`, got === expected, `${got}/${expected}`);
}

// 2. Kiểu dữ liệu lưu thật trong BSON
const t = (coll, filter) => d.getCollection(coll).countDocuments(filter);
ok('San_pham.giaBan là int', t('San_pham', { giaBan: { $not: { $type: 'int' } } }) === 0);
ok('Ton_kho.soLuongTon là Decimal128', t('Ton_kho', { soLuongTon: { $not: { $type: 'decimal' } } }) === 0);
ok('Lo_hang.ngayNhap là Date, hanSuDung là string/null',
  t('Lo_hang', { $or: [{ ngayNhap: { $not: { $type: 'date' } } }, { hanSuDung: { $not: { $type: ['string', 'null'] } } }] }) === 0);

// 3. Ton_kho = Σ Lo_hang = Σ The_kho
const mismatch = (from, field) => d.Ton_kho.aggregate([
  { $lookup: { from, localField: 'maSKU', foreignField: 'maSKU', as: 'x' } },
  { $project: { maSKU: 1, soLuongTon: 1, s: { $sum: `$x.${field}` } } },
  { $match: { $expr: { $ne: [{ $toDecimal: '$soLuongTon' }, { $toDecimal: '$s' }] } } },
]).toArray();
let m1 = mismatch('Lo_hang', 'soLuongTon');
ok('Ton_kho = Σ Lo_hang.soLuongTon', m1.length === 0, m1.slice(0, 3).map((x) => x.maSKU).join(','));
let m2 = mismatch('The_kho', 'soLuongThayDoi');
ok('Ton_kho = Σ The_kho.soLuongThayDoi', m2.length === 0, m2.slice(0, 3).map((x) => x.maSKU).join(','));

// 4. Khóa ngoại sản phẩm
const fk = d.San_pham.aggregate([
  { $lookup: { from: 'Danh_muc', localField: 'maDanhMuc', foreignField: 'maDanhMuc', as: 'dm' } },
  { $lookup: { from: 'Thuong_hieu', localField: 'maThuongHieu', foreignField: 'maThuongHieu', as: 'th' } },
  { $lookup: { from: 'Don_vi_tinh', localField: 'maDonVi', foreignField: 'maDonVi', as: 'dv' } },
  { $match: { $or: [{ dm: { $size: 0 } }, { 'dm.laDanhMucLa': false }, { th: { $size: 0 } }, { dv: { $size: 0 } }] } },
]).toArray();
ok('San_pham → Danh_muc (lá), Thuong_hieu, Don_vi_tinh', fk.length === 0, fk.slice(0, 3).map((x) => x.maSKU).join(','));
const lotFk = d.Lo_hang.aggregate([
  { $lookup: { from: 'San_pham', localField: 'maSKU', foreignField: 'maSKU', as: 's' } },
  { $lookup: { from: 'Phieu_nhap', localField: 'maChungTuNhap', foreignField: 'maPhieuNhap', as: 'p' } },
  { $match: { $or: [{ s: { $size: 0 } }, { p: { $size: 0 } }] } },
]).toArray();
ok('Lo_hang → San_pham, Phieu_nhap', lotFk.length === 0);

// 5. Mã vạch duy nhất trên mọi field
const dupBarcode = d.San_pham.aggregate([
  { $project: { c: { $concatArrays: [['$maVach'], '$maVachPhu', { $map: { input: '$donViQuyDoi', in: '$$this.maVach' } }] } } },
  { $unwind: '$c' }, { $group: { _id: '$c', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } },
]).toArray();
ok('Mã vạch duy nhất (maVach ∪ maVachPhu ∪ donViQuyDoi.maVach)', dupBarcode.length === 0);

// 6. Không còn WinMart/VinMart
const re = /(vin|win)\s?mart|leader\s+price/i;
const textHits = ['San_pham', 'Thuong_hieu', 'Danh_muc', 'Khuyen_mai', 'Nha_cung_cap', 'Cua_hang'].reduce((acc, c) => acc
  + d.getCollection(c).find().toArray().filter((doc) => re.test(JSON.stringify(doc))).length, 0);
ok('Không còn chuỗi WinMart/VinMart/Leader Price', textHits === 0, `${textHits} document`);

// 7. Test âm: validator & unique index phải CHẶN dữ liệu sai — mỗi ca một transaction riêng, luôn hủy.
//    Mã lỗi mong đợi: 121 = DocumentValidationFailure, 11000 = DuplicateKey, null = phải được chấp nhận (đối chứng dương).
const sample = d.San_pham.findOne({ donViQuyDoi: { $size: 0 } });
const lot = d.Lo_hang.findOne();
const cases = [
  ['Đối chứng dương: bản sao San_pham hợp lệ (đổi khóa) được chấp nhận', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP999990', maVach: '2009999999901' }, null],
  ['Đối chứng dương: bản sao Lo_hang hợp lệ được chấp nhận', 'Lo_hang', { ...lot, _id: ObjectId(), maLoHang: 'LH209912_0009' }, null],
  ['San_pham giá lẻ không bội 100', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP999991', maVach: '2009999999918', giaBan: 12345 }, 121],
  ['San_pham giá kiểu double', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP999992', maVach: '2009999999925', giaBan: Double(12000.5) }, 121],
  ['San_pham field lạ (gõ sai tên field)', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP999993', maVach: '2009999999932', giaban: 1 }, 121],
  ['San_pham mã SKU sai định dạng', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP_1', maVach: '2009999999956' }, 121],
  ['San_pham trùng mã vạch', 'San_pham', { ...sample, _id: ObjectId(), maSKU: 'SP999994' }, 11000],
  ['San_pham trùng maSKU', 'San_pham', { ...sample, _id: ObjectId(), maVach: '2009999999949' }, 11000],
  ['Lo_hang tồn âm', 'Lo_hang', { ...lot, _id: ObjectId(), maLoHang: 'LH209912_0001', soLuongTon: NumberDecimal('-1') }, 121],
  ['Lo_hang số lượng kiểu double', 'Lo_hang', { ...lot, _id: ObjectId(), maLoHang: 'LH209912_0003', soLuongTon: Double(1.5) }, 121],
  ['Lo_hang HSD sai định dạng', 'Lo_hang', { ...lot, _id: ObjectId(), maLoHang: 'LH209912_0002', hanSuDung: '12/11/2026' }, 121],
  ['Khuyen_mai giảm 150%', 'Khuyen_mai', (() => { const k = d.Khuyen_mai.findOne({ 'uuDai.phanTramGiam': { $ne: null } }); k._id = ObjectId(); k.maKhuyenMai = 'KM_CH001_999'; k.uuDai.phanTramGiam = NumberDecimal('150'); return k; })(), 121],
  ['Lich_su_gia: 2 giá cùng đang hiệu lực', 'Lich_su_gia', { ...d.Lich_su_gia.findOne(), _id: ObjectId(), hieuLucTu: new Date() }, 11000],
  ['Su_kien_het_hang: 2 sự kiện cùng mở', 'Su_kien_het_hang', { ...d.Su_kien_het_hang.findOne(), _id: ObjectId(), batDau: new Date() }, 11000],
  ['Hoa_don thiếu dòng hàng', 'Hoa_don', { _id: ObjectId(), maHoaDon: 'HD000001' }, 121],
  ['Cau_hinh biên lãi < sàn 5%', 'Cau_hinh', (() => { const c = d.Cau_hinh.findOne(); c._id = ObjectId(); c.maCuaHang = 'CH002'; c.quyTacGiamGia.bienLaiGopToiThieuPhanTram = 3; return c; })(), 121],
  // Thay đổi đã duyệt ở Phase 3 (docs/data-model-changes.md) — schema v2
  ['DMC-07: Cau_hinh thiếu ngưỡng giảm giá thu ngân', 'Cau_hinh', (() => { const c = d.Cau_hinh.findOne(); c._id = ObjectId(); c.maCuaHang = 'CH002'; delete c.quyTacGiamGia.nguongGiamGiaThuNganPhanTram; return c; })(), 121],
  ['DMC-18: Cau_hinh mẫu in khổ giấy lạ', 'Cau_hinh', (() => { const c = d.Cau_hinh.findOne(); c._id = ObjectId(); c.maCuaHang = 'CH002'; c.mauIn.khoGiay = '76'; return c; })(), 121],
  ['DMC-08: Cua_hang tài khoản nhận tiền hợp lệ được chấp nhận', 'Cua_hang', (() => { const c = d.Cua_hang.findOne(); c._id = ObjectId(); c.maCuaHang = 'CH002'; c.taiKhoanNhanTien = { maNganHang: '970436', soTaiKhoan: '0123456789', tenChuTaiKhoan: 'NGUYEN VAN A' }; return c; })(), null],
  ['DMC-08: Cua_hang mã BIN ngân hàng sai', 'Cua_hang', (() => { const c = d.Cua_hang.findOne(); c._id = ObjectId(); c.maCuaHang = 'CH002'; c.taiKhoanNhanTien = { maNganHang: 'VCB', soTaiKhoan: '0123456789', tenChuTaiKhoan: 'NGUYEN VAN A' }; return c; })(), 121],
  ['DMC-13: Nhom_khach_hang còn giảm giá mặc định', 'Nhom_khach_hang', { ...d.Nhom_khach_hang.findOne(), _id: ObjectId(), maNhom: 'NKH_THU', phanTramGiamMacDinh: NumberDecimal('5') }, 121],
  ['DMC-02: phiếu nhập KIEM_KE_THUA (không NCC, trỏ phiếu kiểm kho) được chấp nhận', 'Phieu_nhap', (() => { const p = d.Phieu_nhap.findOne(); p._id = ObjectId(); p.maPhieuNhap = 'PN999999'; p.loaiPhieu = 'KIEM_KE_THUA'; p.maNhaCungCap = null; p.maPhieuKiemKho = 'KK999999'; return p; })(), null],
  ['Phieu_nhap loại phiếu lạ', 'Phieu_nhap', (() => { const p = d.Phieu_nhap.findOne(); p._id = ObjectId(); p.maPhieuNhap = 'PN999998'; p.loaiPhieu = 'NHAP_KHAC'; return p; })(), 121],
  ['DMC-10: phiếu nhập tạm chưa có mã lô được chấp nhận', 'Phieu_nhap', (() => { const p = d.Phieu_nhap.findOne(); p._id = ObjectId(); p.maPhieuNhap = 'PN999997'; p.trangThai = 'PHIEU_TAM'; p.chiTiet = p.chiTiet.map((l) => ({ ...l, maLoHang: null })); return p; })(), null],
  ['DMC-01: phiếu kiểm kho tạm chưa đếm (tonThucTe null) được chấp nhận', 'Phieu_kiem_kho', { _id: ObjectId(), maPhieuKiemKho: 'KK999999', maCuaHang: 'CH001', trangThai: 'PHIEU_TAM', chiTiet: [{ maSKU: lot.maSKU, maLoHang: lot.maLoHang, tonHeThong: lot.soLuongTon, tonThucTe: null, chenhLech: null, giaVonDonVi: NumberInt(1000), giaTriChenhLech: null, maLoHangThua: null }], tongChenhLechTang: NumberDecimal('0'), tongChenhLechGiam: NumberDecimal('0'), tongGiaTriChenhLech: NumberInt(0), maPhieuNhapThua: null, ngayNghiepVu: '2026-11-15', thoiDiemCanBang: null, ghiChu: null, nguoiTao: 'ND001', thoiDiemTao: new Date() }, null],
  ['DMC-16: sổ kho không còn loại HUY_PHIEU_NHAP', 'The_kho', { ...d.The_kho.findOne(), _id: ObjectId(), loaiGiaoDich: 'HUY_PHIEU_NHAP', idempotencyKey: 'verify-db-huy-pn', thuTu: NumberInt(999999) }, 121],
  ['DMC-12: phiếu thu chênh lệch kết ca được chấp nhận', 'So_quy', { _id: ObjectId(), maPhieu: 'PT999999', maCuaHang: 'CH001', loaiPhieu: 'THU', nhomThuChi: 'CHENH_LECH_KET_CA', phuongThuc: 'TIEN_MAT', soTien: NumberInt(2000), maChungTuLienQuan: 'CA000001', doiTac: null, maCa: 'CA000001', thoiDiem: new Date(), ngayNghiepVu: '2026-11-15', hachToanKetQuaKinhDoanh: true, trangThai: 'HOAN_THANH', ghiChu: null, nguoiTao: 'ND001' }, null],
];
for (const [label, coll, doc, expectCode] of cases) {
  const session = d.getMongo().startSession();
  session.startTransaction();
  let code = null;
  try {
    session.getDatabase(dbName).getCollection(coll).insertOne(doc);
  } catch (e) {
    code = e.code;
  }
  try { session.abortTransaction(); } catch (e) { /* đã bị server hủy */ }
  session.endSession();
  ok(`Test: ${label}`, code === expectCode, `mã lỗi ${code === null ? 'không có (chấp nhận)' : code}, mong đợi ${expectCode === null ? 'chấp nhận' : expectCode}`);
}
ok('Test không để lại dữ liệu', d.San_pham.countDocuments({ maSKU: /^SP9999/ }) === 0 && d.Hoa_don.countDocuments() === 0
  && d.Lo_hang.countDocuments({ maLoHang: /^LH2099/ }) === 0 && d.Phieu_nhap.countDocuments({ maPhieuNhap: /^PN9999/ }) === 0
  && d.Phieu_kiem_kho.countDocuments() === 0 && d.So_quy.countDocuments() === 0 && d.Cua_hang.countDocuments() === 1
  && d.Cau_hinh.countDocuments() === 1);

print(failed === 0 ? '\nverify_db: TẤT CẢ ĐẠT' : `\nverify_db: ${failed} kiểm tra KHÔNG đạt`);
if (failed) quit(1);
