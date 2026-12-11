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

## 8. Máy chủ miễn phí: Oracle Cloud Always Free + tên miền DuckDNS

Gói Always Free của Oracle có máy ảo ARM (tối đa 4 OCPU, 24 GB RAM, 200 GB ổ đĩa), đủ cho RSMart. Image RSMart dựng
được trên ARM.

**Trên trang web (chủ cửa hàng làm):**

1. Đăng ký tại oracle.com/cloud/free.
   - Cần thẻ Visa/Master để xác minh. Thẻ không bị trừ tiền khi dùng trong hạn mức miễn phí.
   - **Home region** chọn **Singapore**. Vùng này không đổi được sau khi đăng ký.
2. Nên nâng tài khoản lên **Pay As You Go** (Billing › Upgrade). Vẫn miễn phí nếu ở trong hạn mức Always Free.
   - Lý do: tài khoản miễn phí thuần có thể bị Oracle **thu hồi máy ảo "rảnh"** (CPU dùng thấp suốt 7 ngày), mà
     cửa hàng nhỏ thường như vậy.
   - Đặt thêm Budget báo động 1 USD để biết ngay nếu có gì tính phí.
3. Compute › Instances › **Create instance**:
   - **Image:** Ubuntu 24.04 (bản aarch64).
   - **Shape:** Ampere `VM.Standard.A1.Flex`, 2 OCPU / 12 GB là đủ.
     - Báo "Out of capacity" thì thử Availability Domain khác, hoặc thử lại sau vài giờ.
   - **Networking:** để tạo VCN mới, bật **Assign a public IPv4 address**.
   - **SSH keys:** chọn Paste public key, dán nội dung file `~/.ssh/rsmart_oracle.pub` của máy Mac.
   - **Boot volume:** 50–100 GB.
4. Mở cổng web. Vào Networking › Virtual Cloud Networks › (VCN vừa tạo) › Security Lists › Default › **Add Ingress
   Rules**, thêm 2 dòng:
   - Source `0.0.0.0/0`, TCP, Destination port `80`.
   - Source `0.0.0.0/0`, TCP, Destination port `443`.
5. Giữ IP cố định. Instance › Attached VNICs › IPv4 Addresses › đổi Public IP sang **Reserved public IP**.
   - Không làm bước này thì IP có thể đổi khi tạo lại máy.
6. Tạo tên miền ở **duckdns.org**: đăng nhập bằng Google, tạo tên (ví dụ `rsmart-tdt`), dán IP máy ảo vào ô
   *current ip*, bấm *update ip*.

**Trên máy Mac (dòng lệnh):**

```bash
# ~/.ssh/config — thêm:
#   Host rsmart-vps
#     HostName <IP-máy-ảo>
#     User ubuntu
#     IdentityFile ~/.ssh/rsmart_oracle
scp deploy/oracle-chuan-bi.sh rsmart-vps: && ssh rsmart-vps 'sudo bash oracle-chuan-bi.sh'

# Đưa code lên (máy chủ không cần quyền GitHub); cập nhật về sau: git push vps main && ssh rsmart-vps 'cd /opt/rsmart && ./deploy/rsmart.sh cap-nhat'
git remote add vps rsmart-vps:/opt/rsmart.git && git push vps main
ssh rsmart-vps 'git clone -q /opt/rsmart.git /opt/rsmart'

# Dựng, chuyển khóa sao lưu của Mac sang (không hiện ra màn hình)
grep '^RSMART_BACKUP_KEY=' backend/.env.local | cut -d= -f2 \
  | ssh rsmart-vps 'cd /opt/rsmart && ./deploy/rsmart.sh setup <tên>.duckdns.org --khoa-stdin'

# Chuyển dữ liệu: tắt máy chủ trên Mac trước, rồi sao lưu, chép lên, khôi phục
cd backend && npm run tu-khoi-dong -- tat && npm run sao-luu && cd ..
scp database/local/backups/<file mới nhất>.rsmb rsmart-vps:/tmp/
ssh rsmart-vps 'cd /opt/rsmart && ./deploy/rsmart.sh khoi-phuc /tmp/<file>.rsmb && ./deploy/rsmart.sh up'
```

Mật khẩu người dùng RSMart nằm trong database, nên đi cùng bản sao lưu. Bật lại SePay / Claude trên máy chủ:
`ssh -t rsmart-vps 'cd /opt/rsmart && ./deploy/rsmart.sh sepay'`.

## 9. Miễn phí, không cần máy ảo: Render + MongoDB Atlas (chủ dự án chọn 10/12/2026)

Phân vai: [`render.yaml`](../render.yaml) dựng image `deploy/Dockerfile` trên Render (gói Free, Singapore); database
là MongoDB Atlas gói M0 miễn phí. Neon không dùng được vì Neon là PostgreSQL, còn RSMart dùng MongoDB.

**Giới hạn của gói miễn phí:**

| Giới hạn | Hệ quả |
|---|---|
| Máy ngủ sau 15 phút không có ai dùng | Lần mở đầu tiên chờ 30–60 giây. Muốn giữ máy luôn thức: tạo monitor HTTP trên uptimerobot.com gọi `https://<tên>.onrender.com/healthz` mỗi 5 phút. 750 giờ miễn phí / tháng đủ cho 1 dịch vụ chạy cả tháng |
| RAM 512 MB | Render không chạy Python (`RSMART_AI=off`). Lớp AI chạy trên Mac tại cửa hàng lúc 02:00 (§10) rồi đẩy kết quả lên Atlas; màn AI trên web hiện kết quả đó. Màn AI › Vận hành AI hiện lịch "02:00 · trên máy tính tại cửa hàng" và lệnh chạy tay thay cho nút "Chạy AI ngay" |
| Không có ổ đĩa giữ lâu | Bản sao lưu tự động lúc 01:30 mất khi máy khởi động lại hoặc deploy lại. **Mỗi tuần**: Thiết lập › Sao lưu › **Sao lưu ngay** → **Tải về** |
| Atlas M0: 512 MB dữ liệu, không có sao lưu tự động | Đủ nhiều năm cho 1 cửa hàng (bản sao lưu hiện tại 228 KB). Bản tải về hằng tuần là bản sao lưu duy nhất |

**Các bước:**

1. **Atlas** (cloud.mongodb.com, đăng nhập bằng Google):
   - Create cluster: chọn **M0 Free**, nhà cung cấp **AWS**, vùng **Singapore (ap-southeast-1)**.
   - Database Access › Add New Database User:
     - Tài khoản `rsmart_app`.
     - Mật khẩu: bấm Autogenerate rồi chép lại.
     - Quyền: **Read and write to any database**.
   - Network Access › Add IP Address › **Allow access from anywhere** (`0.0.0.0/0`). Render miễn phí không có IP
     cố định; mật khẩu dài ngẫu nhiên là lớp bảo vệ.
   - Connect › Drivers: chép chuỗi `mongodb+srv://rsmart_app:<db_password>@…`, thay `<db_password>` bằng mật khẩu
     thật.
2. **Chuyển dữ liệu từ Mac lên Atlas:** chạy `./deploy/render-chuyen-du-lieu.sh`, dán chuỗi kết nối (nhập ẩn).
   Script làm lần lượt:
   - Tắt máy chủ trên Mac.
   - Sao lưu.
   - Nạp vào Atlas.
   - Đối soát sổ kho.
   - Chép khóa sao lưu vào clipboard.
3. **Render** (render.com, đăng nhập bằng GitHub, cho phép truy cập kho `rsmart`):
   - New › **Blueprint** › chọn kho `rsmart` (Render tự đọc `render.yaml`).
   - Điền các ô bí mật:
     - `RSMART_BACKEND_MONGODB_URI` = chuỗi Atlas.
     - `RSMART_BACKUP_KEY` = Cmd+V từ clipboard.
     - SePay / Claude để trống nếu chưa dùng.
   - Bấm Apply. Lần dựng đầu mất 10–20 phút.
   - Mở `https://<tên>.onrender.com`, đăng nhập bằng mật khẩu cũ (mật khẩu đi cùng dữ liệu).
4. **SePay (tùy chọn):** trên Render › Environment:
   - Điền `SEPAY_API_TOKEN` (token mới).
   - Điền `SEPAY_WEBHOOK_KEY` (chuỗi ngẫu nhiên dài, ví dụ lệnh `openssl rand -hex 24`).
   - Trên my.sepay.vn › WebHooks:
     - URL `https://<tên>.onrender.com/api/v1/sepay/webhook`.
     - Chứng thực API Key = đúng chuỗi trên.
     - Kiểu nội dung JSON.

**Cập nhật phiên bản:** `git push origin main`, Render tự dựng lại.
- Nhớ **Sao lưu ngay → Tải về** trước khi đẩy.
- Đổi schema thì chạy validator vào Atlas:
  `mongosh "<chuỗi Atlas>" --file database/scripts/apply_schema.js` (biến `DB_NAME=rsmart`,
  `SCHEMA_DIR=database/schema`).

## 10. Lớp AI chạy trên Mac tại cửa hàng (cho Render + Atlas)

Render không có ổ đĩa giữ lâu và không đủ RAM cho Python, nên lớp AI chạy trên Mac:

```
Mac 02:00:
  lớp AI (Python) ──đọc, tài khoản rsmart_ai CHỈ ĐỌC──► Atlas
        │
        ▼
  ai/outputs-atlas/*.json  (envelope, ghi nguyên tử như trước)
        │  npm run ai-atlas (công cụ backend, tài khoản ghi rsmart_app)
        ▼
  Atlas › collection AI_ket_qua  ◄──đọc── máy chủ Render ──► màn AI trên web
```

- **Python không bao giờ ghi DB** (INV-01): gặp tài khoản có quyền ghi thì Python từ chối chạy.
- Mỗi file envelope được đẩy lên nguyên văn (nén gzip), nên giữ đúng định dạng.
- Web cập nhật trong vòng 30 giây sau khi đẩy.
- Lịch sử đầu ra để theo dõi (`history/`) ở lại Mac.

**Cài một lần:**

1. Atlas › Database Access › Add New Database User:
   - Tài khoản `rsmart_ai`.
   - Mật khẩu: Autogenerate, rồi chép lại.
   - Quyền: **Only read any database**.
2. Trên Mac, lưu 2 chuỗi kết nối:
   - Lệnh `cd backend && npm run ai-atlas:khoa`. Nhập ẩn; chuỗi lưu trong `backend/.env.local`, không commit.
   - Chuỗi 1: `mongodb+srv://rsmart_ai:<mật khẩu>@cluster0.….mongodb.net/`.
   - Chuỗi 2: chuỗi `rsmart_app`, đúng chuỗi đã dán vào Render.
3. Thử ngay (dùng khi demo): `npm run ai-atlas`. Chạy khoảng 10–30 giây, in từng file "đã cập nhật".
4. Hẹn giờ 02:00 hằng ngày: `npm run ai-atlas -- lich bat`.
   - Xem trạng thái: `npm run ai-atlas -- lich trang-thai`.
   - Tắt: `npm run ai-atlas -- lich tat`.
   - Nhật ký: `~/Library/Logs/RSMart/ai-atlas.out.log`.

**Lưu ý:**

- Mac phải bật lúc 02:00. Nếu Mac đang ngủ, lượt chạy diễn ra khi Mac thức; nếu Mac tắt hẳn, lượt đó bị bỏ.
- Muốn Mac tự thức dậy: `sudo pmset repeat wakeorpoweron MTWRFSU 01:58:00`.
- Kết quả cũ hơn 36 giờ: web gắn cảnh báo "dữ liệu AI cũ" như trước.
- Thứ Hai lệnh tự thêm bước huấn luyện lại (chỉ chạy khi đủ 90 ngày hóa đơn thật). Ép chạy bước này:
  `npm run ai-atlas -- chay --huan-luyen`.
- Đổi mật khẩu Atlas thì chạy lại `npm run ai-atlas:khoa`.
