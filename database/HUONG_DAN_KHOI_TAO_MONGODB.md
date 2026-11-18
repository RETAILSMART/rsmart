# Hướng dẫn khởi tạo MongoDB cho RSMart (dành cho người mới)

> Mục tiêu: trên máy Mac của bạn có một MongoDB **riêng cho RSMart**, chứa database `rsmart` với đầy đủ 32 collection và dữ liệu đã kiểm chứng.
> Thời gian: khoảng **5 phút**. Bạn chỉ cần gõ **2 lệnh chính** (bước 2 và bước 3).
> Mọi lệnh dưới đây đã được chạy thử trọn vẹn trên chính máy này (MongoDB 9.0.2, mongosh 2.12.0).

---

## 0. Hiểu nhanh 5 khái niệm

| Khái niệm | Nghĩa dễ hiểu | Trong RSMart |
|---|---|---|
| **Server MongoDB** (`mongod`) | Chương trình chạy ngầm, giữ dữ liệu, lắng nghe ở một **cổng** (port) | Server RSMart chạy ở cổng **27020** |
| **Database** | Một "kho" dữ liệu bên trong server | `rsmart` |
| **Collection** | Giống một "bảng" trong Excel | `San_pham`, `Lo_hang`, `Hoa_don`… (32 cái) |
| **Document** | Giống một "dòng", viết dạng JSON | 1 sản phẩm, 1 lô hàng, 1 hóa đơn |
| **Replica set** | Chế độ cho phép **transaction**: một hóa đơn ghi vào nhiều collection cùng lúc, lỗi giữa chừng thì hủy hết | `rs_rsmart` (1 máy) |

**`mongosh`** là cửa sổ gõ lệnh để nói chuyện với MongoDB. **MongoDB Compass** là ứng dụng có giao diện để xem dữ liệu bằng chuột (bước 4).

---

## 1. Trên máy bạn đang có gì (quan trọng, đọc kỹ)

Máy bạn **đã có sẵn nhiều MongoDB** của hệ thống cũ:

| Cổng | Là gì | RSMart dùng không? |
|---|---|---|
| `127.0.0.1:27017` | MongoDB của hệ thống cũ RETAILSMART (tự bật khi mở máy, có mật khẩu) | ❌ Không động vào |
| `127.0.0.1:27018` | MongoDB "lab" của hệ thống cũ | ❌ |
| Docker `mongodb`, `mongo-dev` | Hai container Docker cũng chiếm cổng 27017/27018 | ❌ |
| **`127.0.0.1:27020`** | **MongoDB riêng của RSMart (sẽ tạo ở bước 2)** | ✅ |

> ⚠️ **Luôn dùng `127.0.0.1`, không gõ `localhost`.** Trên máy bạn, `localhost:27017` có thể đi vào container Docker thay vì MongoDB bạn nghĩ. Script và các chuỗi kết nối bên dưới đều đã dùng `127.0.0.1` sẵn.

Vì sao tạo server riêng? Hệ thống RSMart là hệ thống mới. Tách riêng thì không lẫn dữ liệu cũ, không cần mật khẩu admin cũ, và xóa đi làm lại thoải mái mà không ảnh hưởng gì.

---

## 2. Bước 1 — Mở Terminal và vào thư mục dự án

1. Mở **Terminal** (nhấn `⌘ + Space`, gõ `Terminal`, Enter). Trong VS Code thì dùng menu **Terminal → New Terminal**.
2. Gõ:
```bash
cd ~/Downloads/retailsmart
```
3. Kiểm tra đã có đủ công cụ (máy bạn đã có sẵn):
```bash
mongod --version | head -1 && mongosh --version && mongoimport --version | head -1
```
Kết quả mong đợi (số phiên bản có thể khác):
```
db version v9.0.2
2.12.0
mongoimport version: 100.16.1
```
> Nếu báo `command not found`, cài bằng:
> `brew tap mongodb/brew && brew install mongodb-community mongosh mongodb-database-tools`

---

## 3. Bước 2 — Tạo server MongoDB riêng cho RSMart (chỉ làm 1 lần)

```bash
./database/local/rsmart-mongo.sh setup
```

Script tự làm 6 việc:

| # | Việc | Giải thích |
|---|---|---|
| 1 | Tạo thư mục dữ liệu `~/.rsmart/mongodb/` | Nơi MongoDB lưu file dữ liệu và log (thư mục ẩn trong thư mục cá nhân) |
| 2 | Tạo **keyfile** | Khóa nội bộ mà replica set bắt buộc phải có khi bật đăng nhập |
| 3 | Ghi file cấu hình `mongod.conf` | Cổng 27020, chỉ nhận kết nối từ chính máy này (`127.0.0.1`), bật đăng nhập |
| 4 | Khởi động server + bật replica set `rs_rsmart` | Để dùng được transaction |
| 5 | Sinh **mật khẩu ngẫu nhiên** và lưu vào `database/local/.env.local` | File chỉ tài khoản của bạn đọc được; đã được loại khỏi git |
| 6 | Tạo **3 tài khoản** | Xem bảng dưới |

| Tài khoản | Quyền | Dùng cho |
|---|---|---|
| `rsmart_admin` | Toàn quyền | Bạn: tạo collection, nạp dữ liệu, xem mọi thứ |
| `rsmart_app` | Đọc + ghi **chỉ** database `rsmart` | Backend Node.js sau này |
| `rsmart_ai` | **Chỉ đọc** database `rsmart` | Lớp AI (AI không bao giờ được ghi vào DB) |

Kết quả mong đợi:
```
==> 1/6 Tạo thư mục dữ liệu: /Users/nguyenphanvinh/.rsmart/mongodb
==> 2/6 Tạo keyfile (khóa nội bộ của replica set)
==> 3/6 Ghi cấu hình /Users/nguyenphanvinh/.rsmart/mongodb/mongod.conf
==> 4/6 Khởi động server lần đầu
    Replica set 'rs_rsmart' đã sẵn sàng.
==> 5/6 Tạo file mật khẩu .../database/local/.env.local (chỉ bạn đọc được)
==> 6/6 Tạo 3 tài khoản
     rsmart_admin (root) · rsmart_app (readWrite rsmart) · rsmart_ai (read rsmart)
==> XONG. Bước tiếp theo: ./database/local/rsmart-mongo.sh init-db
```

> 🔐 **File `database/local/.env.local` chứa mật khẩu.** Không gửi cho ai, không đưa lên GitHub. Mất file này thì xem mục 8 để làm lại.

---

## 4. Bước 3 — Tạo database `rsmart` và nạp dữ liệu

```bash
./database/local/rsmart-mongo.sh init-db
```

Lệnh này mất khoảng 10–30 giây, gồm 5 bước:
1. Sinh lại dữ liệu seed.
2. Kiểm chứng offline 24 quy tắc.
3. Kiểm tra database đích còn trống.
4. Tạo 32 collection kèm validator và 69 index, rồi nạp 20 file dữ liệu.
5. Kiểm chứng trên MongoDB thật, có thử chèn dữ liệu sai để chắc chắn bị chặn.

Kết quả mong đợi (rút gọn):
```
==> 2/5 Kiểm chứng seed offline
Tổng: 0 lỗi
==> 4/5 Tạo collection + validator + index, nạp seed
apply_schema: 32 collection, 69 index trên DB 'rsmart'
    đã nạp 20 file seed
==> 5/5 Xác minh trên DB thật
[PASS] Số bản ghi San_pham — 696/696
[PASS] Ton_kho = Σ Lo_hang.soLuongTon
[PASS] Test: San_pham trùng mã vạch — mã lỗi 11000, mong đợi 11000
...
verify_db: TẤT CẢ ĐẠT
```
**Chỉ cần thấy dòng cuối `verify_db: TẤT CẢ ĐẠT` là thành công.** 🎉

Kiểm tra nhanh:
```bash
./database/local/rsmart-mongo.sh status
```
```
==> Đang chạy: PID 12345, cổng 27020, replica set rs_rsmart, dữ liệu tại /Users/nguyenphanvinh/.rsmart/mongodb/data
    Database "rsmart": 32 collection
      Danh_muc            84
      Lo_hang             1000
      San_pham            696
      Ton_kho             696
      ...
```

---

## 5. Bước 4 — Xem dữ liệu

### Cách A: MongoDB Compass (giao diện, khuyên dùng cho người mới)
1. Cài: `brew install --cask mongodb-compass` (hoặc tải ở trang chủ MongoDB).
2. Lấy chuỗi kết nối:
   ```bash
   ./database/local/rsmart-mongo.sh uri
   ```
   Copy dòng **AI (chỉ đọc)** để chỉ xem, không lỡ tay sửa dữ liệu. Copy dòng **Quản trị** nếu cần sửa.
3. Mở Compass → **New Connection** → dán chuỗi vào ô URI → **Connect**.
4. Ở cột trái chọn database **rsmart** → bấm vào collection (ví dụ `San_pham`) để xem từng document. Ô **Filter** cho phép lọc, ví dụ `{ maDanhMuc: "DM_BIA" }`.

### Cách B: mongosh (gõ lệnh)
```bash
./database/local/rsmart-mongo.sh shell ai      # mở với quyền CHỈ ĐỌC (an toàn)
```
Dấu nhắc sẽ là `rs_rsmart [primary] rsmart>`. Thử các lệnh:

| Muốn | Gõ |
|---|---|
| Xem các collection | `show collections` |
| Đếm sản phẩm | `db.San_pham.countDocuments()` → `696` |
| Xem 1 sản phẩm | `db.San_pham.findOne({ maSKU: "SP000580" })` |
| Liệt kê bia (chỉ tên + giá) | `db.San_pham.find({ maDanhMuc: "DM_BIA" }, { _id: 0, tenSanPham: 1, giaBan: 1 })` |
| Tìm theo tên (chứa chữ "sữa") | `db.San_pham.find({ tenSanPham: /sữa/i }, { _id: 0, maSKU: 1, tenSanPham: 1 })` |
| Đếm lô đã hết hạn tại ngày khởi tạo | `db.Lo_hang.countDocuments({ hanSuDung: { $lte: "2026-11-12" } })` → `209` |
| Sản phẩm chưa có tồn | `db.Ton_kho.countDocuments({ soLuongTon: 0 })` → `23` |
| Xem cấu hình cửa hàng | `db.Cua_hang.findOne()` |
| Thoát | `exit` (hoặc `Ctrl + D`) |

> `shell` (không ghi gì) hoặc `shell admin` mở với **toàn quyền**: lệnh xóa/sửa sẽ chạy thật. Người mới nên dùng `shell ai` để tìm hiểu.

---

## 6. Dùng hằng ngày

| Tình huống | Lệnh |
|---|---|
| **Mở máy lại** (server RSMart không tự bật) | `./database/local/rsmart-mongo.sh start` |
| Xem server có đang chạy không | `./database/local/rsmart-mongo.sh status` |
| Tắt server (tiết kiệm pin/RAM) | `./database/local/rsmart-mongo.sh stop` |
| Lấy chuỗi kết nối | `./database/local/rsmart-mongo.sh uri` |
| **Đưa dữ liệu về trạng thái ban đầu** (xóa mọi thứ bạn đã thêm/sửa) | `./database/local/rsmart-mongo.sh init-db --force` |
| Sao lưu | `set -a; . database/local/.env.local; set +a; mongodump --uri "$MONGODB_URI_ADMIN" --db rsmart --out ~/rsmart-backup-$(date +%F)` |
| Khôi phục bản sao lưu | `mongorestore --uri "$MONGODB_URI_ADMIN" --drop ~/rsmart-backup-YYYY-MM-DD` |

**File quan trọng ở đâu:**
- Dữ liệu: `~/.rsmart/mongodb/data`
- Log: `~/.rsmart/mongodb/log/mongod.log`
- Cấu hình: `~/.rsmart/mongodb/mongod.conf`
- Mật khẩu: `database/local/.env.local`

Thư mục `.rsmart` là thư mục ẩn: trong Finder nhấn `⌘ + Shift + .` để hiện.

---

## 7. Xử lý sự cố

| Thông báo | Nguyên nhân | Cách xử lý |
|---|---|---|
| `Chưa có lệnh 'mongod'` | Chưa cài MongoDB | `brew tap mongodb/brew && brew install mongodb-community mongosh mongodb-database-tools` |
| `Cổng 27020 đang bận` (khi setup) | Chương trình khác dùng cổng | Dùng cổng khác: `RSMART_MONGO_PORT=27021 ./database/local/rsmart-mongo.sh setup` (script tự nhớ cổng mới) |
| `MongoDB RSMart KHÔNG chạy` | Vừa khởi động lại máy | `./database/local/rsmart-mongo.sh start` |
| `MongoDB không khởi động được` + vài dòng log | Thường do ổ đĩa đầy, hoặc máy tắt đột ngột | Đọc log hiện ra; giải phóng ổ đĩa; chạy lại `start`. Vẫn lỗi thì làm lại theo mục 8 (dữ liệu demo tạo lại được) |
| `DB 'rsmart' đã có 32 collection. Dùng --force…` | Đã nạp rồi | Bình thường. Muốn làm lại từ đầu thì `init-db --force` |
| `Authentication failed` | File `.env.local` bị sửa/xóa, hoặc dùng nhầm chuỗi kết nối | Lấy lại chuỗi bằng lệnh `uri`. Mất file thì làm lại theo mục 8 |
| Compass báo `connect ECONNREFUSED 127.0.0.1:27020` | Server chưa chạy | `./database/local/rsmart-mongo.sh start` |
| Thấy dữ liệu lạ, không có `rsmart` | Đang kết nối nhầm server cũ (27017/27018) | Chỉ dùng chuỗi kết nối từ lệnh `uri` (cổng 27020) |
| `Thư mục ~/.rsmart/mongodb đã có dữ liệu nhưng thiếu file .env.local` | Đã xóa file mật khẩu | Làm lại theo mục 8 |

---

## 8. Làm lại từ đầu / gỡ bỏ hoàn toàn

```bash
./database/local/rsmart-mongo.sh destroy     # hỏi xác nhận: gõ XOA
./database/local/rsmart-mongo.sh setup
./database/local/rsmart-mongo.sh init-db
```
`destroy` chỉ xóa server RSMart (`~/.rsmart/mongodb`) và file mật khẩu. **Không ảnh hưởng** tới MongoDB cũ ở cổng 27017/27018 hay các container Docker.

---

## 9. (Tùy chọn) Các MongoDB cũ trên máy

RSMart không cần các server cũ. Nếu **chắc chắn** không dùng hệ thống RETAILSMART cũ nữa và muốn giải phóng RAM:
```bash
brew services stop mongodb-community   # tắt MongoDB cũ cổng 27017 (dữ liệu cũ vẫn còn, bật lại bằng: brew services start mongodb-community)
docker stop mongodb mongo-dev          # tắt 2 container Docker (bật lại: docker start mongodb mongo-dev)
```
Không bắt buộc. Hai lệnh này không xóa dữ liệu, chỉ tắt.

---

## 10. Bước sau

Khi `verify_db: TẤT CẢ ĐẠT` và mở được dữ liệu trong Compass, database đã sẵn sàng. Bước tiếp theo theo [plan.md](../plan.md) là **Phase 0**: dựng giao diện `web/` (React + Ant Design). Giao diện sẽ đọc dữ liệu từ `database/seed` trước, rồi chuyển sang đọc MongoDB thật khi có backend (Phase 5, dùng tài khoản `rsmart_app`).

## Bắt đầu bán thật (chế độ bán thật)

Khi sẵn sàng bán thật tại cửa hàng:

1. `./database/local/rsmart-mongo.sh init-db --ban-that` — tự sao lưu database hiện có, tạo lại database, bỏ toàn bộ tồn / lô / khuyến mại / sự kiện hết hàng mô phỏng (giữ danh mục 691 mặt hàng, nhà cung cấp, người dùng, cấu hình). Lệnh từ chối nếu database đã có hóa đơn thật.
2. Chạy backend (`cd backend && npm start`), đăng nhập chủ cửa hàng.
3. **Hàng hóa › Tồn đầu kỳ**: tải file mẫu, điền số đếm thực tế (mỗi hạn sử dụng một dòng, ngày dd/mm/yyyy, giá vốn để trống nếu chưa biết), tải lên, sửa dòng lỗi, ghi. Ghi nhiều lần theo từng khu vực kệ được — cho tới khi bán hóa đơn đầu tiên.
4. Chép khóa sao lưu `RSMART_BACKUP_KEY` trong `backend/.env.local` ra nơi an toàn.
