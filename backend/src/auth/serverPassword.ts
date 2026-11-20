/**
 * Đặt mật khẩu từ MÁY CHỦ (người có quyền vào máy chủ — chủ cửa hàng): khởi tạo mật khẩu ban đầu cho chủ cửa hàng, hoặc
 * cứu hộ khi quên. Nhân viên được đặt mật khẩu tạm ngay trong màn Người dùng (POST /nguoi-dung/:ma/mat-khau-tam).
 * Ghi một giao dịch: Nguoi_dung (hash argon2id, kích hoạt) + Audit_log (người thực hiện = hệ thống, không có mật khẩu).
 */
import type { Db, MongoClient } from 'mongodb'
import { ObjectId } from 'mongodb'
import { passwordError } from '../../../frontend/src/domain/password.ts'
import { argon2Hasher } from './password.ts'

export interface ServerPasswordOptions {
  /** Người dùng phải đổi mật khẩu ở lần đăng nhập tới (mặc định: không — dùng cho chủ cửa hàng tự đặt). */
  batBuocDoiMatKhau?: boolean
  /** Mở khóa tài khoản đang KHOA (mặc định: từ chối, để không vô tình mở lại tài khoản đã khóa). */
  moKhoa?: boolean
}

export interface ServerPasswordResult {
  maNguoiDung: string
  hoTen: string
  maVaiTro: string
  trangThaiTruoc: string
}

export class ServerPasswordError extends Error {}

export async function setPasswordOnServer(
  client: MongoClient,
  db: Db,
  tenDangNhapNhap: string,
  matKhau: string,
  options: ServerPasswordOptions = {},
): Promise<ServerPasswordResult> {
  const tenDangNhap = tenDangNhapNhap.trim().toLowerCase()
  const users = db.collection('Nguoi_dung')
  const user = await users.findOne({ tenDangNhap })
  if (!user) throw new ServerPasswordError(`Không có tài khoản "${tenDangNhap}".`)
  if (user.trangThai === 'KHOA' && !options.moKhoa)
    throw new ServerPasswordError(`Tài khoản "${tenDangNhap}" đang bị khóa — thêm --mo-khoa nếu muốn mở lại.`)
  const err = passwordError(matKhau, tenDangNhap)
  if (err) throw new ServerPasswordError(err)
  const matKhauHash = await argon2Hasher.hash(matKhau)
  const now = new Date()
  const session = client.startSession()
  try {
    await session.withTransaction(
      async () => {
        await users.updateOne(
          { _id: user._id },
          {
            $set: {
              matKhauHash,
              batBuocDoiMatKhau: options.batBuocDoiMatKhau ?? false,
              trangThai: 'HOAT_DONG',
            },
          },
          { session },
        )
        await db.collection('Audit_log').insertOne(
          {
            _id: new ObjectId(),
            thoiDiem: now,
            maNguoiDung: null,
            hanhDong: 'DAT_MAT_KHAU_MAY_CHU',
            doiTuong: { collection: 'Nguoi_dung', ma: user.maNguoiDung },
            truoc: { trangThai: user.trangThai },
            sau: { trangThai: 'HOAT_DONG', batBuocDoiMatKhau: options.batBuocDoiMatKhau ?? false },
            diaChiIP: null,
            ghiChu: 'Đặt mật khẩu bằng công cụ dòng lệnh trên máy chủ',
          },
          { session },
        )
      },
      { writeConcern: { w: 'majority' } },
    )
  } finally {
    await session.endSession()
  }
  return {
    maNguoiDung: String(user.maNguoiDung),
    hoTen: String(user.hoTen),
    maVaiTro: String(user.maVaiTro),
    trangThaiTruoc: String(user.trangThai),
  }
}
