/**
 * Chuyển database sang chế độ bán thật (chủ dự án chốt 18/11/2026): bỏ tồn / lô / khuyến mại / sự kiện hết hàng mô phỏng,
 * giữ danh mục, NCC, người dùng, cấu hình. Thường gọi qua: ./database/local/rsmart-mongo.sh init-db --ban-that
 *
 *   npm run ban-that                 # xem trước sẽ đổi gì (không ghi)
 *   npm run ban-that -- --xac-nhan   # sao lưu rồi chuyển (từ chối nếu database đã có hóa đơn / phiếu nhập mua / kiểm kho…)
 *   --kiem-tra                       # mã thoát 0 nếu database có dữ liệu để sao lưu (dùng trong script)
 *   --khong-sao-luu                  # bỏ bước sao lưu (database vừa tạo mới)
 * Không in chuỗi kết nối (INV-14).
 */
import { chuyenSangBanThat, lyDoKhongChuyen, xemTruocBanThat } from '../src/banThat.ts'
import { createBackup, parseKey } from '../src/backup.ts'
import { loadConfig } from '../src/config.ts'
import { doiSoatKho } from '../src/doiSoat.ts'
import { connectMongo } from '../src/install.ts'

const args = process.argv.slice(2)
const cfg = loadConfig()
let client: import('mongodb').MongoClient | null = null
try {
  const conn = await connectMongo(cfg)
  client = conn.client
  const db = conn.db
  if (args.includes('--kiem-tra')) {
    const n = await db.collection('San_pham').countDocuments({}, { limit: 1 })
    process.exitCode = n ? 0 : 1
  } else {
    const why = await lyDoKhongChuyen(db)
    const plan = await xemTruocBanThat(db)
    console.log(
      `Sẽ bỏ ${plan.loMoPhong} lô mô phỏng, ${plan.soKho} bút toán sổ kho, ${plan.phieuTonDauKy} phiếu tồn đầu kỳ demo, ` +
        `${plan.khuyenMai} khuyến mại, ${plan.suKienHetHang} sự kiện hết hàng, ${plan.khachHang} khách demo; ` +
        `giữ ${plan.doiNhanSanPham} mặt hàng và ${plan.doiNhanNhaCungCap} NCC (đổi nhãn sang dữ liệu thật); tính lại ${plan.tonKhoTinhLai} dòng tồn.`,
    )
    if (why) throw new Error(why)
    if (!args.includes('--xac-nhan')) console.log('Xem trước — thêm --xac-nhan để thực hiện.')
    else {
      if (!args.includes('--khong-sao-luu')) {
        const b = await createBackup({
          mongoUri: cfg.mongoUri,
          dbName: cfg.dbName,
          key: parseKey(cfg.backupKey),
          dir: cfg.backupDir,
          copyDir: cfg.backupCopyDir,
          truoc: 'ban-that',
        })
        console.log(`Đã sao lưu trước khi chuyển (giữ vĩnh viễn): ${b.file}`)
      }
      await chuyenSangBanThat(db, conn.client)
      const ds = await doiSoatKho(db)
      if (ds.chenhLech.length)
        throw new Error(`Đối soát kho sau khi chuyển còn ${ds.chenhLech.length} chênh lệch`)
      console.log('Đã chuyển sang chế độ bán thật — sổ kho khớp tồn. Tiếp: Hàng hóa › Tồn đầu kỳ.')
    }
  }
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e))
  process.exitCode = 1
} finally {
  await client?.close()
}
