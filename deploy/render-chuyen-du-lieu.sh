#!/usr/bin/env bash
# Chuyển dữ liệu RSMart từ máy Mac lên MongoDB Atlas (dùng với Render) — chạy MỘT lần trên máy Mac, từ gốc repo:
#   ./deploy/render-chuyen-du-lieu.sh
#
# 1. Hỏi chuỗi kết nối Atlas (nhập ẩn, không lưu, không in).
# 2. Kiểm kết nối + database 'rsmart' trên Atlas phải TRỐNG.
# 3. Tắt máy chủ RSMart trên Mac (tránh hai nơi cùng bán), bật lại riêng MongoDB, sao lưu bản mới nhất.
# 4. Nạp bản sao lưu vào Atlas, đối soát sổ kho / tồn kho trên Atlas.
# 5. Chép khóa sao lưu RSMART_BACKUP_KEY vào clipboard (không hiện ra) để dán vào Render.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[LỖI]\033[0m %s\n' "$*" >&2; exit 1; }

printf 'Dán chuỗi kết nối Atlas (mongodb+srv://rsmart_app:<mật khẩu>@…), Enter: '
read -rs ATLAS_URI; echo
[[ "$ATLAS_URI" =~ ^mongodb(\+srv)?://[^@[:space:]]+@[^[:space:]]+$ ]] \
  || die "Chuỗi kết nối không đúng dạng (cần mongodb+srv://tài-khoản:mật-khẩu@…). Nhớ thay <db_password> bằng mật khẩu thật."
export ATLAS_URI

say "Kiểm kết nối Atlas..."
( cd "$ROOT/backend" && node --input-type=module -e "
  import { MongoClient } from 'mongodb'
  const c = new MongoClient(process.env.ATLAS_URI, { serverSelectionTimeoutMS: 15000 })
  try {
    await c.connect()
    const n = (await c.db('rsmart').listCollections({}, { nameOnly: true }).toArray()).length
    if (n > 0) { console.error('    Database rsmart trên Atlas đã có ' + n + ' collection — chỉ nạp vào database trống.'); process.exit(2) }
    console.log('    Kết nối được, database rsmart đang trống.')
  } catch (e) {
    console.error('    Không kết nối được Atlas: ' + String(e.message).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://***'))
    console.error('    Kiểm tra: mật khẩu, Network Access có 0.0.0.0/0, tài khoản có quyền Read and write.')
    process.exit(1)
  } finally { await c.close() }
" ) || die "Dừng — chưa đụng gì tới dữ liệu."

printf '\nSẽ TẮT máy chủ RSMart trên Mac (từ giờ bán trên Render). Tiếp tục? Gõ "co": '
read -r ok; [ "$ok" = "co" ] || die "Đã hủy — chưa đụng gì tới dữ liệu."

say "Tắt máy chủ trên Mac..."
( cd "$ROOT/backend" && npm run --silent tu-khoi-dong -- tat ) || true
# MongoDB vừa bị dừng có thể chưa tắt hẳn → bật lại tới khi "status" báo đang chạy (tối đa ~60 giây)
for i in $(seq 1 12); do
  sleep 5
  "$ROOT/database/local/rsmart-mongo.sh" status >/dev/null 2>&1 && break
  "$ROOT/database/local/rsmart-mongo.sh" start >/dev/null 2>&1 || true
done
"$ROOT/database/local/rsmart-mongo.sh" status >/dev/null 2>&1 || die "MongoDB trên Mac không bật lại được: ./database/local/rsmart-mongo.sh start"

say "Sao lưu dữ liệu mới nhất..."
( cd "$ROOT/backend" && npm run --silent sao-luu )
FILE="$(ls -t "$ROOT"/database/local/backups/rsmart_*.rsmb | head -1)"
[ -f "$FILE" ] || die "Không thấy file sao lưu."
say "Nạp $(basename "$FILE") vào Atlas..."
( cd "$ROOT/backend" && RSMART_RESTORE_MONGODB_URI="$ATLAS_URI" npm run --silent khoi-phuc -- "$FILE" --vao rsmart )

say "Đối soát sổ kho / tồn kho trên Atlas..."
( cd "$ROOT/backend" && RSMART_BACKEND_MONGODB_URI="$ATLAS_URI" RSMART_DB_NAME=rsmart npm run --silent doi-soat ) \
  || printf '\033[1;33m[!]\033[0m Đối soát báo lệch — xem kết quả ở trên trước khi bán.\n'

grep '^RSMART_BACKUP_KEY=' "$ROOT/backend/.env.local" | cut -d= -f2 | tr -d '\n' | pbcopy
say "XONG. Khóa sao lưu RSMART_BACKUP_KEY đã nằm trong clipboard — dán vào ô RSMART_BACKUP_KEY trên Render (Cmd+V)."
say "Ô RSMART_BACKEND_MONGODB_URI trên Render: dán đúng chuỗi kết nối Atlas vừa nhập."
