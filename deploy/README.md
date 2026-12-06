# Đưa RSMart lên máy chủ (VPS) — dùng qua đường link

Hệ thống chạy trên một máy chủ thuê (VPS), cửa hàng và người quản lý mở `https://<tên-miền>` từ máy tính / điện
thoại. Một lệnh dựng đủ 3 phần (Docker):

| Phần | Việc |
|---|---|
| `mongo` | MongoDB 8, một node replica set (bắt buộc cho giao dịch), có đăng nhập, **không mở ra Internet** |
| `app` | Máy chủ RSMart: giao diện + API + lớp AI (02:00) + sao lưu mã hóa (01:30) |
| `caddy` | Cổng vào Internet, tự xin và gia hạn chứng chỉ HTTPS |

Công cụ quản lý: [`deploy/rsmart.sh`](rsmart.sh). Mật khẩu và khóa nằm trong `deploy/.env` (tự sinh, quyền 600,
**không commit**).

## 1. Chuẩn bị

- **VPS** Ubuntu 24.04, **2 vCPU, 4 GB RAM, 40 GB SSD** (2 GB RAM chạy được nhưng chậm khi AI huấn luyện lại).
  Nên đặt ở Việt Nam để POS phản hồi nhanh.
- **Tên miền**, ví dụ `quanly.rsmart.vn`: tạo bản ghi **A** trỏ về IP của VPS.
- Bật **sao lưu ảnh chụp (snapshot) tự động** của nhà cung cấp VPS, nếu có. Đây là lớp bảo vệ thứ hai, ngoài
  bản sao lưu của RSMart.

## 2. Cài trên VPS (một lần)

```bash
ssh root@<IP-VPS>
curl -fsSL https://get.docker.com | sh                      # Docker + Docker Compose
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
apt install -y git unattended-upgrades                      # tự cài bản vá bảo mật

git clone https://github.com/RETAILSMART/rsmart.git /opt/rsmart     # kho Private: dùng Personal Access Token
cd /opt/rsmart
./deploy/rsmart.sh setup quanly.rsmart.vn
```

`setup` sẽ hỏi **khóa sao lưu của máy cũ**:
- Nếu sẽ chuyển dữ liệu từ máy Mac: dán `RSMART_BACKUP_KEY` lấy trong `backend/.env.local` của máy Mac.
- Nếu không: bấm Enter để tạo khóa mới.

Sau đó lệnh dựng image (5–15 phút lần đầu), bật MongoDB và tạo 3 tài khoản MongoDB:

| Tài khoản | Quyền |
|---|---|
| `rsmart_admin` | quản trị |
| `rsmart_app` | đọc/ghi |
| `rsmart_ai` | **chỉ đọc** |

## 3. Dữ liệu: chọn MỘT trong hai

**a) Chuyển dữ liệu đang có trên máy Mac**

```bash
# Trên máy Mac:
cd ~/RSMart/backend && npm run sao-luu                  # tạo bản sao lưu mới nhất (in tên file)
scp ~/RSMart/database/local/backups/rsmart_<…>.rsmb root@<IP-VPS>:/root/
npm run tu-khoi-dong -- tat                             # TẮT máy chủ trên Mac, tránh hai nơi cùng bán

# Trên VPS:
cd /opt/rsmart && ./deploy/rsmart.sh khoi-phuc /root/rsmart_<…>.rsmb
```

Lệnh `khoi-phuc` kiểm tra file, nạp vào database đang trống, rồi chạy đối soát sổ kho / tồn kho.

**b) Database mới, ở chế độ bán thật**

```bash
./deploy/rsmart.sh init-db --ban-that      # rồi vào Hàng hóa › Tồn đầu kỳ để nhập số đếm thực tế
```

## 4. Chạy

```bash
./deploy/rsmart.sh up                      # lần đầu chờ ~1 phút để lấy chứng chỉ HTTPS
./deploy/rsmart.sh mat-khau                # đặt mật khẩu chu_cua_hang (nhập ẩn)
./deploy/rsmart.sh mat-khau thu_ngan_1 --bat-buoc-doi
```

Mở `https://quanly.rsmart.vn`. Hệ thống tự chạy lại khi VPS khởi động lại.

## 5. Vận hành hằng ngày

| Việc | Lệnh / thao tác |
|---|---|
| Xem tình trạng | `./deploy/rsmart.sh status` |
| Xem nhật ký | `./deploy/rsmart.sh logs app` (hoặc `mongo`, `caddy`) |
| Cập nhật phiên bản mới | `./deploy/rsmart.sh cap-nhat`: lấy code, sao lưu trước, dựng lại, cập nhật validator, chạy lại |
| Sao lưu ngay | `./deploy/rsmart.sh sao-luu` (máy chủ tự sao lưu lúc 01:30 giờ VN) |
| **Giữ bản sao lưu ngoài VPS** | **Mỗi tuần**: Thiết lập › Sao lưu dữ liệu › **Tải về** bản mới nhất, cất ở máy tại cửa hàng / ổ ngoài. File đã mã hóa |
| Đối soát sổ kho | `./deploy/rsmart.sh doi-soat` |
| Trợ lý hỏi Claude (tùy chọn) | `./deploy/rsmart.sh claude` — dán khóa Claude API (console.anthropic.com → API Keys), ẩn ký tự; tối đa 200 câu/ngày (`RSMART_TRO_LY_GIOI_HAN_NGAY` trong `deploy/.env`). `./deploy/rsmart.sh claude --tat` để tắt |
| Tự xác nhận tiền chuyển khoản — SePay (tùy chọn) | `./deploy/rsmart.sh sepay` — dán API token SePay (my.sepay.vn › Cấu hình Công ty › API Access), ẩn ký tự. Lệnh in URL webhook + khóa webhook (một lần) để thêm ở my.sepay.vn › Tích hợp WebHooks (chứng thực **API Key**, nội dung **JSON**). Tài khoản liên kết trên SePay phải trùng tài khoản nhận tiền ở Thiết lập › Cửa hàng. `./deploy/rsmart.sh sepay --tat` để tắt |
| Mở MongoDB (Compass) | `ssh -L 27020:127.0.0.1:27020 root@<IP-VPS>`, rồi kết nối `127.0.0.1:27020` với tài khoản `rsmart_admin` (mật khẩu trong `deploy/.env` trên VPS) |

## 6. Lưu ý khi cửa hàng dùng máy chủ trên mạng

- **Mất Internet tại quầy:** POS vẫn bán được ở chế độ offline, trong phạm vi **1 máy, tối đa 1 ca**. Hóa đơn được
  lưu trên máy và gửi lên khi có mạng lại. Hai điều kiện:
  - Trang POS phải được mở ít nhất một lần khi còn mạng.
  - Dữ liệu offline trên máy (phiên, cấu hình, khuyến mại) được giữ tối đa 24 giờ.

  Nên có đường mạng dự phòng, ví dụ bộ phát 4G.
- **Các màn khác** (hàng hóa, nhập hàng, báo cáo, AI) cần có mạng.
- **Khóa sao lưu** `RSMART_BACKUP_KEY` (trong `deploy/.env`): chép ra giấy hoặc trình quản lý mật khẩu. Mất VPS mà
  vẫn còn khóa và bản sao lưu đã tải về thì khôi phục được trên VPS mới bằng `setup` (dán khóa), rồi `khoi-phuc`.
- **Bảo mật VPS:** đăng nhập SSH bằng khóa, tắt đăng nhập bằng mật khẩu (`PasswordAuthentication no`). Không mở
  cổng 27020 ra Internet.

## 7. Thử trên máy phát triển (có Docker)

```bash
./deploy/rsmart.sh setup localhost && ./deploy/rsmart.sh init-db && ./deploy/rsmart.sh up
# mở https://localhost:8443 (chứng chỉ nội bộ — trình duyệt cảnh báo, chọn tiếp tục)
./deploy/rsmart.sh down            # dừng; dữ liệu giữ trong Docker volume (xóa hẳn: docker compose -p rsmart down -v)
```
