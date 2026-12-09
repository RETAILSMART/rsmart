#!/usr/bin/env bash
# RSMart trên máy chủ (VPS Ubuntu + Docker). Chạy từ gốc repo hoặc bất kỳ đâu:
#
#   ./deploy/rsmart.sh setup <tên-miền> [--khoa-stdin]  # lần đầu: tạo deploy/.env (mật khẩu ngẫu nhiên), dựng image, MongoDB + 3 tài khoản
#   ./deploy/rsmart.sh init-db [--ban-that]   # tạo database 'rsmart' từ dữ liệu khởi tạo (--ban-that: bỏ tồn / lô / KM mô phỏng)
#   ./deploy/rsmart.sh khoi-phuc <file.rsmb>  # HOẶC chuyển dữ liệu từ máy cũ: nạp bản sao lưu vào database 'rsmart' (đang trống)
#   ./deploy/rsmart.sh up                     # chạy (MongoDB + máy chủ + HTTPS); tự chạy lại khi VPS khởi động lại
#   ./deploy/rsmart.sh mat-khau [tài-khoản]   # đặt mật khẩu (mặc định chu_cua_hang)
#   ./deploy/rsmart.sh cap-nhat               # lấy code mới (git pull) → dựng lại → cập nhật validator → chạy lại
#   ./deploy/rsmart.sh claude [--tat]         # Trợ lý: dán khóa Claude API (ẩn ký tự) để trả lời câu chưa hiểu; --tat = tắt
#   ./deploy/rsmart.sh sepay [--tat]          # SePay: dán API token (ẩn ký tự) → POS tự báo tiền về + tự đối soát; --tat = tắt
#   ./deploy/rsmart.sh status | logs [dịch-vụ] | down | sao-luu | doi-soat | apply-schema | shell [admin|app|ai]
#
# Mật khẩu / khóa nằm trong deploy/.env (quyền 600) — không in ra màn hình, không commit (CLAUDE.md INV-14).
set -euo pipefail

DEPLOY="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DEPLOY/.." && pwd)"
ENV_FILE="$DEPLOY/.env"

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[LỖI]\033[0m %s\n' "$*" >&2; exit 1; }

dc() { docker compose --project-directory "$DEPLOY" -f "$DEPLOY/docker-compose.yml" "$@"; }

need_docker() {
  command -v docker >/dev/null 2>&1 || die "Chưa có Docker. Cài trên Ubuntu: curl -fsSL https://get.docker.com | sh"
  docker compose version >/dev/null 2>&1 || die "Chưa có Docker Compose (docker compose)."
}

load_env() {
  [ -f "$ENV_FILE" ] || die "Chưa có $ENV_FILE — chạy trước: ./deploy/rsmart.sh setup <tên-miền>"
  set -a; . "$ENV_FILE"; set +a
}

gen_pass() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-24; }

# mongosh trong container MongoDB; mật khẩu qua biến môi trường (không lộ trên dòng lệnh / danh sách tiến trình)
mongo_admin_eval() {
  dc exec -T -e RS_U=rsmart_admin -e RS_P="$RSMART_ADMIN_PASS" mongo \
    mongosh --quiet "mongodb://127.0.0.1:27017/?directConnection=true" \
    --eval "db.getSiblingDB('admin').auth(process.env.RS_U, process.env.RS_P); $1"
}

admin_uri() { echo "mongodb://rsmart_admin:${RSMART_ADMIN_PASS}@mongo:27017/?replicaSet=rs_rsmart&authSource=admin"; }

# Chạy một lệnh một lần trong image máy chủ (cùng mạng với MongoDB), không khởi động máy chủ chính
app_run() { dc run --rm --no-deps "$@"; }

db_collections() {
  mongo_admin_eval "print(db.getSiblingDB('rsmart').getCollectionNames().length)" | tail -n 1
}

wait_mongo() {
  local i=0
  until dc exec -T mongo mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1; do
    i=$((i + 1)); [ $i -gt 60 ] && die "MongoDB không khởi động được — xem: ./deploy/rsmart.sh logs mongo"
    sleep 1
  done
}

cmd_setup() {
  need_docker
  command -v openssl >/dev/null 2>&1 || die "Cần openssl (sudo apt install openssl)."
  if [ ! -f "$ENV_FILE" ]; then
    local domain="" khoa_stdin=0 a
    for a in "$@"; do
      case "$a" in
        --khoa-stdin) khoa_stdin=1 ;;
        -*) die "Tham số không rõ: $a" ;;
        *) domain="$a" ;;
      esac
    done
    [ -n "$domain" ] || die "Cần tên miền: ./deploy/rsmart.sh setup quanly.rsmart.vn  (thử trên máy: setup localhost)"
    local key=""
    if [ "$khoa_stdin" = 1 ]; then
      # Chuyển khóa từ máy cũ không qua màn hình: grep '^RSMART_BACKUP_KEY=' .env.local | cut -d= -f2 | ssh … setup <tên-miền> --khoa-stdin
      read -r key || true
      [ -n "$key" ] || die "--khoa-stdin: không nhận được khóa sao lưu."
    elif [ -t 0 ]; then
      printf 'Dán khóa sao lưu RSMART_BACKUP_KEY của máy cũ (64 ký tự hex) để nạp được bản sao lưu cũ,\n'
      printf 'hoặc Enter để tạo khóa mới: '
      read -r -s key || true; echo
    fi
    if [ -n "$key" ] && ! printf '%s' "$key" | grep -Eq '^[0-9a-fA-F]{64}$'; then
      die "Khóa sao lưu phải là 64 ký tự hex (xem RSMART_BACKUP_KEY trong backend/.env.local của máy cũ)."
    fi
    [ -n "$key" ] || key="$(openssl rand -hex 32)"
    say "Tạo $ENV_FILE (mật khẩu ngẫu nhiên, chỉ chủ máy đọc được)"
    ( umask 077
      cat >"$ENV_FILE" <<EOF
# RSMart trên máy chủ — sinh bởi deploy/rsmart.sh. KHÔNG commit, KHÔNG gửi cho người khác.
# Tên miền trỏ về IP máy chủ (bản ghi A). Caddy tự xin chứng chỉ HTTPS.
RSMART_DOMAIN=$domain
RSMART_ADMIN_PASS=$(gen_pass)
RSMART_APP_PASS=$(gen_pass)
RSMART_AI_PASS=$(gen_pass)
RSMART_SESSION_SECRET=$(openssl rand -hex 32)
# Khóa mã hóa bản sao lưu — CHÉP RA NƠI AN TOÀN (giấy / trình quản lý mật khẩu): mất khóa là KHÔNG khôi phục được.
RSMART_BACKUP_KEY=$key
EOF
    )
    # Thử trên máy phát triển: tránh cổng 80/443 và MongoDB phát triển (27020)
    [ "$domain" = "localhost" ] && printf 'RSMART_HTTP_PORT=8088\nRSMART_HTTPS_PORT=8443\nRSMART_MONGO_PORT=27021\n' >>"$ENV_FILE"
  else
    say "Đã có $ENV_FILE — giữ nguyên mật khẩu / khóa."
  fi
  load_env

  say "Dựng image máy chủ (lần đầu 5–15 phút)..."
  dc build app

  say "Khởi động MongoDB..."
  dc up -d mongo
  wait_mongo
  # Replica set + tài khoản đầu tiên qua "localhost exception" (MongoDB cho phép khi chưa có tài khoản nào)
  dc exec -T -e RS_P="$RSMART_ADMIN_PASS" mongo mongosh --quiet "mongodb://127.0.0.1:27017/?directConnection=true" --eval "
    // Chưa có tài khoản: được khởi tạo replica set + tạo tài khoản đầu tiên. Đã setup trước đó: báo Unauthorized / đã có → bỏ qua
    const ok = (e) => ['AlreadyInitialized', 'Unauthorized'].includes(e.codeName) || /already|first user/i.test(e.message);
    try { rs.initiate({ _id: 'rs_rsmart', members: [{ _id: 0, host: 'mongo:27017' }] }) } catch (e) { if (!ok(e)) throw e }
    let i = 0;
    while (!db.hello().isWritablePrimary && i < 120) { sleep(500); i++; }
    if (!db.hello().isWritablePrimary) { print('Replica set chưa sẵn sàng sau 60 giây'); quit(1); }
    try {
      db.getSiblingDB('admin').createUser({ user: 'rsmart_admin', pwd: process.env.RS_P, roles: [{ role: 'root', db: 'admin' }] });
      print('    đã tạo rsmart_admin');
    } catch (e) { if (!ok(e)) throw e }"
  # Tài khoản máy chủ (đọc/ghi) và AI (chỉ đọc) — chạy lại setup sẽ đặt lại đúng mật khẩu trong deploy/.env
  dc exec -T -e RS_U=rsmart_admin -e RS_P="$RSMART_ADMIN_PASS" -e APP_P="$RSMART_APP_PASS" -e AI_P="$RSMART_AI_PASS" mongo \
    mongosh --quiet "mongodb://127.0.0.1:27017/?directConnection=true" --eval "
    db.getSiblingDB('admin').auth(process.env.RS_U, process.env.RS_P);
    const a = db.getSiblingDB('admin');
    const ensure = (user, pwd, roles) => {
      if (a.getUser(user)) a.updateUser(user, { pwd, roles }); else a.createUser({ user, pwd, roles });
    };
    ensure('rsmart_app', process.env.APP_P, [{ role: 'readWrite', db: 'rsmart' }]);
    ensure('rsmart_ai', process.env.AI_P, [{ role: 'read', db: 'rsmart' }]);
    print('    rsmart_admin (root) · rsmart_app (đọc/ghi rsmart) · rsmart_ai (CHỈ ĐỌC rsmart)');"
  say "XONG. Tiếp theo — chọn MỘT:"
  info "Database mới:              ./deploy/rsmart.sh init-db --ban-that"
  info "Chuyển dữ liệu từ máy cũ:  ./deploy/rsmart.sh khoi-phuc <file.rsmb>"
  info "rồi: ./deploy/rsmart.sh up  và  ./deploy/rsmart.sh mat-khau"
}

cmd_init_db() {
  load_env; need_docker
  dc up -d mongo; wait_mongo
  local ban_that=0 force=""
  for a in "$@"; do
    case "$a" in
      --ban-that) ban_that=1 ;;
      --force) force="--force" ;;
      *) die "Tham số không rõ: $a" ;;
    esac
  done
  local n; n="$(db_collections)"
  if [ "${n:-0}" != "0" ]; then
    [ -n "$force" ] || die "Database 'rsmart' đã có dữ liệu ($n collection). Muốn XÓA và tạo lại: thêm --force (tự sao lưu trước)."
    say "Sao lưu database hiện tại trước khi xóa..."
    app_run app node backend/scripts/sao-luu.ts --truoc tao-lai
  fi
  say "Tạo database 'rsmart' và nạp dữ liệu khởi tạo..."
  app_run -e MONGODB_URI="$(admin_uri)" -e DB_NAME=rsmart -e SKIP_BUILD_SEED=1 -e PYTHON=/app/ai/.venv/bin/python app \
    bash database/scripts/init_db.sh $force
  if [ "$ban_that" = 1 ]; then
    say "Chế độ bán thật: bỏ tồn / lô / khuyến mại mô phỏng..."
    app_run app node backend/scripts/ban-that.ts --xac-nhan --khong-sao-luu
    info "Sau khi chạy: vào Hàng hóa › Tồn đầu kỳ để nhập số đếm thực tế."
  fi
  say "XONG. Tiếp theo: ./deploy/rsmart.sh up"
}

cmd_khoi_phuc() {
  load_env; need_docker
  local file="${1:-}"
  [ -n "$file" ] && [ -f "$file" ] || die "Cách dùng: ./deploy/rsmart.sh khoi-phuc <file.rsmb>"
  file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  dc up -d mongo; wait_mongo
  local n; n="$(db_collections)"
  [ "${n:-0}" = "0" ] || die "Database 'rsmart' đang có dữ liệu ($n collection) — khôi phục chỉ vào database trống (dừng để không ghi đè)."
  say "Kiểm file và nạp bản sao lưu vào database 'rsmart'..."
  app_run -v "$file:/tmp/khoi-phuc.rsmb:ro" -e RSMART_RESTORE_MONGODB_URI="$(admin_uri)" app \
    node backend/scripts/khoi-phuc.ts /tmp/khoi-phuc.rsmb --vao rsmart
  say "Kiểm sổ kho / tồn kho sau khi nạp..."
  app_run app node backend/scripts/doi-soat.ts || warn "Đối soát báo lệch — xem kết quả ở trên trước khi bán."
  say "XONG. Tiếp theo: ./deploy/rsmart.sh up"
}

cmd_up() {
  load_env; need_docker
  local n; dc up -d mongo; wait_mongo; n="$(db_collections)"
  [ "${n:-0}" != "0" ] || die "Database 'rsmart' chưa có dữ liệu — chạy init-db hoặc khoi-phuc trước."
  dc up -d
  say "Đang chạy. Mở: https://$RSMART_DOMAIN${RSMART_HTTPS_PORT:+:$RSMART_HTTPS_PORT}"
  info "Lần đầu Caddy cần ~1 phút để lấy chứng chỉ HTTPS (tên miền phải trỏ đúng IP, mở cổng 80 + 443)."
}

cmd_mat_khau() {
  load_env
  dc exec app node backend/scripts/dat-mat-khau.ts "$@"
}

# Trợ lý RSMart · C3: lưu / xóa ANTHROPIC_API_KEY trong deploy/.env (quyền 600, không in khóa) rồi chạy lại máy chủ
cmd_claude() {
  load_env; need_docker
  local key="" tmp
  if [ "${1:-}" != "--tat" ]; then
    printf 'Dán khóa Claude API (console.anthropic.com → API Keys), Enter: '
    read -rs key; echo
    [ -n "$key" ] || die "Chưa dán khóa. Muốn tắt: ./deploy/rsmart.sh claude --tat"
    [[ "$key" =~ ^[A-Za-z0-9_-]{20,300}$ ]] || die "Khóa không đúng dạng — dán lại nguyên khóa (một dòng)."
  fi
  tmp="$(mktemp)"
  grep -v -e '^ANTHROPIC_API_KEY=' -e 'Khóa Claude API' "$ENV_FILE" > "$tmp" || true
  if [ -n "$key" ]; then
    printf '# Khóa Claude API cho Trợ lý RSMart (C3) — KHÔNG commit, KHÔNG chia sẻ\nANTHROPIC_API_KEY=%s\n' "$key" >> "$tmp"
  fi
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"; chmod 600 "$ENV_FILE"
  load_env
  dc up -d app
  if [ -n "$key" ]; then
    say "Đã bật Claude cho Trợ lý (tối đa ${RSMART_TRO_LY_GIOI_HAN_NGAY:-200} câu/ngày cả cửa hàng)."
  else
    say "Đã tắt Claude — Trợ lý chỉ dùng bộ hiểu câu có sẵn."
  fi
}

cmd_sepay() {
  load_env; need_docker
  local token="" whk="" moi="" tmp
  if [ "${1:-}" != "--tat" ]; then
    printf 'Dán API token SePay (my.sepay.vn → Cấu hình Công ty → API Access), Enter: '
    read -rs token; echo
    [ -n "$token" ] || die "Chưa dán token. Muốn tắt: ./deploy/rsmart.sh sepay --tat"
    [[ "$token" =~ ^[A-Za-z0-9._-]{20,300}$ ]] || die "Token không đúng dạng — dán lại nguyên token (một dòng)."
    whk="${SEPAY_WEBHOOK_KEY:-}"
    if [ -z "$whk" ]; then whk="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"; moi=1; fi
  fi
  tmp="$(mktemp)"
  grep -v -e '^SEPAY_API_TOKEN=' -e '^SEPAY_WEBHOOK_KEY=' -e 'Khóa SePay' "$ENV_FILE" > "$tmp" || true
  if [ -n "$token" ]; then
    printf '# Khóa SePay (tự xác nhận tiền chuyển khoản) — KHÔNG commit, KHÔNG chia sẻ\nSEPAY_API_TOKEN=%s\nSEPAY_WEBHOOK_KEY=%s\n' "$token" "$whk" >> "$tmp"
  fi
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"; chmod 600 "$ENV_FILE"
  load_env
  dc up -d app
  if [ -z "$token" ]; then
    say "Đã tắt SePay — thu ngân tự xác nhận tiền chuyển khoản như trước."
    return
  fi
  say "Đã bật SePay (hỏi định kỳ). Kiểm tra: Thiết lập › Cửa hàng → \"Tự xác nhận tiền về (SePay)\"."
  say "Thêm webhook để báo tiền ngay (my.sepay.vn → Tích hợp WebHooks → Thêm):"
  say "  URL: https://$RSMART_DOMAIN${RSMART_HTTPS_PORT:+:$RSMART_HTTPS_PORT}/api/v1/sepay/webhook · Chứng thực: API Key · Kiểu nội dung: JSON"
  if [ -n "$moi" ]; then
    say "  API Key (chỉ hiện lần này, dán vào SePay): $whk"
  else
    say "  API Key: giữ khóa webhook cũ (đã dán vào SePay trước đây)."
  fi
}

cmd_cap_nhat() {
  load_env; need_docker
  say "Lấy code mới..."
  git -C "$ROOT" pull --ff-only
  say "Dựng lại image..."
  dc build app
  say "Sao lưu trước khi cập nhật..."
  dc exec -T app node backend/scripts/sao-luu.ts --truoc cap-nhat || warn "Chưa sao lưu được (máy chủ chưa chạy?)"
  cmd_apply_schema
  dc up -d
  say "Đã cập nhật và chạy lại."
}

cmd_apply_schema() {
  load_env
  say "Cập nhật validator + index theo database/schema (giữ nguyên dữ liệu)..."
  app_run -e DB_NAME=rsmart -e SCHEMA_DIR=/app/database/schema -e RS_URI="$(admin_uri)" app \
    bash -c 'mongosh "$RS_URI" --quiet --file database/scripts/apply_schema.js'
}

cmd_status() {
  load_env
  dc ps
  local h; h="$(dc exec -T app node -e "fetch('http://127.0.0.1:3001/healthz').then(r=>r.json()).then(j=>console.log(j.ok?'OK':'LỖI'),()=>console.log('KHÔNG TRẢ LỜI'))" 2>/dev/null || echo 'chưa chạy')"
  say "Máy chủ RSMart: $h · https://$RSMART_DOMAIN${RSMART_HTTPS_PORT:+:$RSMART_HTTPS_PORT}"
  mongo_admin_eval "
    const d = db.getSiblingDB('rsmart');
    print('    Database rsmart: ' + d.getCollectionNames().length + ' collection, ' +
      d.Hoa_don.countDocuments() + ' hóa đơn, ' + d.San_pham.countDocuments() + ' mặt hàng');" 2>/dev/null || true
}

cmd_shell() {
  load_env
  case "${1:-admin}" in
    admin) dc exec -e RS_URI="mongodb://rsmart_admin:${RSMART_ADMIN_PASS}@127.0.0.1:27017/rsmart?authSource=admin&directConnection=true" mongo bash -c 'exec mongosh "$RS_URI"' ;;
    app)   dc exec app bash ;;
    ai)    dc exec -e RS_URI="mongodb://rsmart_ai:${RSMART_AI_PASS}@127.0.0.1:27017/rsmart?authSource=admin&directConnection=true" mongo bash -c 'exec mongosh "$RS_URI"' ;;
    *) die "Dùng: shell [admin|app|ai]" ;;
  esac
}

case "${1:-}" in
  setup)        shift; cmd_setup "$@" ;;
  init-db)      shift; cmd_init_db "$@" ;;
  khoi-phuc)    shift; cmd_khoi_phuc "$@" ;;
  up)           cmd_up ;;
  down)         load_env; dc down ;;
  logs)         shift; load_env; dc logs -f --tail 200 "$@" ;;
  status)       cmd_status ;;
  mat-khau)     shift; cmd_mat_khau "$@" ;;
  sao-luu)      load_env; dc exec -T app node backend/scripts/sao-luu.ts ;;
  doi-soat)     load_env; dc exec -T app node backend/scripts/doi-soat.ts ;;
  apply-schema) cmd_apply_schema ;;
  cap-nhat)     cmd_cap_nhat ;;
  claude)       shift; cmd_claude "$@" ;;
  sepay)        shift; cmd_sepay "$@" ;;
  shell)        shift; cmd_shell "${1:-admin}" ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac
