#!/usr/bin/env bash
# RSMart — MongoDB riêng cho môi trường phát triển trên máy bạn.
# Một node replica set (bắt buộc để dùng transaction), BẬT đăng nhập, chỉ nghe trên 127.0.0.1.
# Không đụng tới các MongoDB khác đang chạy trên máy (cổng 27017/27018).
#
#   ./database/local/rsmart-mongo.sh setup          # lần đầu: tạo server + 3 tài khoản + file mật khẩu
#   ./database/local/rsmart-mongo.sh init-db        # tạo database 'rsmart' + nạp dữ liệu (thêm --force để làm lại)
#   ./database/local/rsmart-mongo.sh init-db --ban-that  # tạo lại database CHẾ ĐỘ BÁN THẬT (sao lưu trước; bỏ tồn / lô / KM mô phỏng)
#   ./database/local/rsmart-mongo.sh apply-schema   # cập nhật validator + index theo database/schema (giữ nguyên dữ liệu)
#   ./database/local/rsmart-mongo.sh start|stop|status
#   ./database/local/rsmart-mongo.sh shell [admin|app|ai]
#   ./database/local/rsmart-mongo.sh uri            # in chuỗi kết nối (dùng cho MongoDB Compass / backend)
#   ./database/local/rsmart-mongo.sh destroy        # XÓA hẳn server RSMart và toàn bộ dữ liệu
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MONGO_HOME="${RSMART_MONGO_HOME:-$HOME/.rsmart/mongodb}"
ENV_FILE="${RSMART_ENV_FILE:-$ROOT/database/local/.env.local}"
PORT="${RSMART_MONGO_PORT:-27020}"
DB_NAME="${RSMART_DB_NAME:-rsmart}"
RS_NAME="rs_rsmart"
HOST="127.0.0.1"
CONF="$MONGO_HOME/mongod.conf"
PIDFILE="$MONGO_HOME/mongod.pid"
LOG="$MONGO_HOME/log/mongod.log"
KEYFILE="$MONGO_HOME/keyfile"

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[LỖI]\033[0m %s\n' "$*" >&2; exit 1; }

need() {
  command -v "$1" >/dev/null 2>&1 || die "Chưa có lệnh '$1'. Cài: brew tap mongodb/brew && brew install mongodb-community mongosh mongodb-database-tools"
}

load_env() {
  [ -f "$ENV_FILE" ] || die "Chưa có file $ENV_FILE — hãy chạy trước: ./database/local/rsmart-mongo.sh setup"
  set -a; . "$ENV_FILE"; set +a
  PORT="$RSMART_MONGO_PORT"; DB_NAME="$RSMART_DB_NAME"
}

is_running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }
port_busy()  { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; }
local_uri()  { echo "mongodb://$HOST:$PORT/?directConnection=true&serverSelectionTimeoutMS=30000"; }

wait_ready() {
  if ! mongosh "$(local_uri)" --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1; then
    warn "MongoDB không khởi động được. 20 dòng log cuối ($LOG):"
    tail -n 20 "$LOG" 2>/dev/null || true
    exit 1
  fi
}

wait_primary() {
  mongosh "$(local_uri)" --quiet --eval '
    let i = 0;
    while (!db.hello().isWritablePrimary && i < 120) { sleep(500); i++; }
    if (!db.hello().isWritablePrimary) { print("Replica set chưa sẵn sàng sau 60 giây"); quit(1); }'
}

start_mongod() {
  if is_running; then
    say "MongoDB RSMart đang chạy (PID $(cat "$PIDFILE"), cổng $PORT)."
    return
  fi
  [ -f "$CONF" ] || die "Chưa có cấu hình $CONF — hãy chạy: ./database/local/rsmart-mongo.sh setup"
  port_busy && die "Cổng $PORT đang bị chương trình khác dùng. Xem: lsof -nP -iTCP:$PORT -sTCP:LISTEN"
  say "Khởi động MongoDB RSMart (cổng $PORT)..."
  nohup mongod --config "$CONF" >>"$MONGO_HOME/log/stdout.log" 2>&1 &
  echo $! >"$PIDFILE"
  wait_ready
  wait_primary
  say "Đã chạy (PID $(cat "$PIDFILE"))."
}

# Chạy một đoạn JavaScript với quyền admin; mật khẩu truyền qua biến môi trường (không lộ trên dòng lệnh).
admin_eval() {
  RS_U="$RSMART_ADMIN_USER" RS_P="$RSMART_ADMIN_PASS" mongosh "mongodb://$HOST:$PORT/?replicaSet=$RS_NAME&serverSelectionTimeoutMS=30000" \
    --quiet --eval "db.getSiblingDB('admin').auth(process.env.RS_U, process.env.RS_P); $1"
}

gen_pass() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-24; }

cmd_setup() {
  need mongod; need mongosh; need mongoimport; need openssl; need lsof
  if [ -f "$ENV_FILE" ] && [ -f "$CONF" ]; then
    say "RSMart MongoDB đã được setup trước đó."
    load_env
    start_mongod
    cmd_status
    return
  fi
  if [ -d "$MONGO_HOME" ] && [ -n "$(ls -A "$MONGO_HOME" 2>/dev/null)" ]; then
    die "Thư mục $MONGO_HOME đã có dữ liệu nhưng thiếu file $ENV_FILE. Nếu muốn làm lại từ đầu: ./database/local/rsmart-mongo.sh destroy"
  fi
  port_busy && die "Cổng $PORT đang bận. Chọn cổng khác: RSMART_MONGO_PORT=27021 ./database/local/rsmart-mongo.sh setup"

  say "1/6 Tạo thư mục dữ liệu: $MONGO_HOME"
  mkdir -p "$MONGO_HOME/data" "$MONGO_HOME/log"
  chmod 700 "$MONGO_HOME"

  say "2/6 Tạo keyfile (khóa nội bộ của replica set)"
  openssl rand -base64 756 >"$KEYFILE"
  chmod 400 "$KEYFILE"

  say "3/6 Ghi cấu hình $CONF"
  cat >"$CONF" <<EOF
# RSMart — MongoDB phát triển (sinh bởi rsmart-mongo.sh)
storage:
  dbPath: $MONGO_HOME/data
systemLog:
  destination: file
  path: $LOG
  logAppend: true
net:
  port: $PORT
  bindIp: $HOST
replication:
  replSetName: $RS_NAME
  oplogSizeMB: 512
security:
  authorization: enabled
  keyFile: $KEYFILE
EOF

  say "4/6 Khởi động server lần đầu"
  start_mongod_first

  say "5/6 Tạo file mật khẩu $ENV_FILE (chỉ bạn đọc được)"
  local admin_p app_p ai_p
  admin_p="$(gen_pass)"; app_p="$(gen_pass)"; ai_p="$(gen_pass)"
  mkdir -p "$(dirname "$ENV_FILE")"
  ( umask 077
    cat >"$ENV_FILE" <<EOF
# RSMart — thông tin đăng nhập MongoDB phát triển. KHÔNG commit, KHÔNG gửi cho người khác.
RSMART_MONGO_PORT="$PORT"
RSMART_DB_NAME="$DB_NAME"
RSMART_ADMIN_USER="rsmart_admin"
RSMART_ADMIN_PASS="$admin_p"
RSMART_APP_USER="rsmart_app"
RSMART_APP_PASS="$app_p"
RSMART_AI_USER="rsmart_ai"
RSMART_AI_PASS="$ai_p"
# Quản trị (tạo collection, nạp dữ liệu, xem mọi thứ):
MONGODB_URI_ADMIN="mongodb://rsmart_admin:$admin_p@$HOST:$PORT/?replicaSet=$RS_NAME&authSource=admin"
# Backend (đọc/ghi database $DB_NAME):
MONGODB_URI_APP="mongodb://rsmart_app:$app_p@$HOST:$PORT/$DB_NAME?replicaSet=$RS_NAME&authSource=admin"
# Lớp AI (CHỈ ĐỌC database $DB_NAME):
MONGODB_URI_AI="mongodb://rsmart_ai:$ai_p@$HOST:$PORT/$DB_NAME?replicaSet=$RS_NAME&authSource=admin"
EOF
  )

  say "6/6 Tạo 3 tài khoản"
  # Tài khoản đầu tiên tạo qua "localhost exception" (MongoDB cho phép khi chưa có user nào).
  RS_P="$admin_p" mongosh "$(local_uri)" --quiet --eval "
    db.getSiblingDB('admin').createUser({ user: 'rsmart_admin', pwd: process.env.RS_P, roles: [{ role: 'root', db: 'admin' }] });" >/dev/null
  load_env
  admin_eval "
    const a = db.getSiblingDB('admin');
    a.createUser({ user: process.env.RSMART_APP_USER, pwd: process.env.RSMART_APP_PASS, roles: [{ role: 'readWrite', db: '$DB_NAME' }] });
    a.createUser({ user: process.env.RSMART_AI_USER, pwd: process.env.RSMART_AI_PASS, roles: [{ role: 'read', db: '$DB_NAME' }] });
    print('    rsmart_admin (root) · rsmart_app (readWrite $DB_NAME) · rsmart_ai (read $DB_NAME)');" \
    2>&1 | sed 's/^/ /'
  say "XONG. Bước tiếp theo: ./database/local/rsmart-mongo.sh init-db"
}

# Lần chạy đầu: chưa có user nên khởi tạo replica set qua localhost exception.
start_mongod_first() {
  port_busy && die "Cổng $PORT đang bận."
  nohup mongod --config "$CONF" >>"$MONGO_HOME/log/stdout.log" 2>&1 &
  echo $! >"$PIDFILE"
  wait_ready
  mongosh "$(local_uri)" --quiet --eval "
    rs.initiate({ _id: '$RS_NAME', members: [{ _id: 0, host: '$HOST:$PORT' }] });" >/dev/null
  wait_primary
  info "Replica set '$RS_NAME' đã sẵn sàng."
}

cmd_init_db() {
  load_env
  is_running || start_mongod
  local ban_that=0 args=()
  for a in "$@"; do
    if [ "$a" = "--ban-that" ]; then ban_that=1; else args+=("$a"); fi
  done
  if [ "$ban_that" = 1 ]; then
    # Chế độ bán thật (chủ dự án chốt 18/11/2026): sao lưu DB hiện tại (nếu có) → tạo lại → bỏ dữ liệu mô phỏng
    command -v node >/dev/null 2>&1 || die "Cần Node.js để chạy backend/scripts/ban-that.ts"
    if (cd "$ROOT/backend" && node scripts/ban-that.ts --kiem-tra >/dev/null 2>&1); then
      say "Sao lưu database hiện tại trước khi tạo lại..."
      (cd "$ROOT/backend" && node scripts/sao-luu.ts --truoc ban-that) || die "Sao lưu thất bại — dừng để không mất dữ liệu"
    fi
    args+=("--force")
  else
    # --force XÓA database rồi tạo lại → sao lưu trước nếu database đang có dữ liệu (bản giữ vĩnh viễn)
    local a
    for a in ${args[@]+"${args[@]}"}; do
      if [ "$a" = "--force" ]; then
        local n
        n="$(mongosh "$MONGODB_URI_ADMIN" --quiet --eval "db.getSiblingDB('$DB_NAME').getCollectionNames().length" 2>/dev/null || echo 0)"
        if [ "${n:-0}" != "0" ]; then
          say "Sao lưu database hiện tại trước khi xóa và tạo lại..."
          (cd "$ROOT/backend" && node scripts/sao-luu.ts --truoc tao-lai) || die "Sao lưu thất bại — dừng để không mất dữ liệu"
        fi
      fi
    done
  fi
  say "Tạo database '$DB_NAME' và nạp dữ liệu (khoảng 10–30 giây)..."
  MONGODB_URI="$MONGODB_URI_ADMIN" DB_NAME="$DB_NAME" "$ROOT/database/scripts/init_db.sh" ${args[@]+"${args[@]}"}
  if [ "$ban_that" = 1 ]; then
    say "Chuyển sang chế độ bán thật (bỏ tồn / lô / khuyến mại mô phỏng)..."
    (cd "$ROOT/backend" && node scripts/ban-that.ts --xac-nhan --khong-sao-luu) || die "Chuyển chế độ bán thật thất bại"
    say "XONG. Tiếp theo: chạy backend, vào Hàng hóa › Tồn đầu kỳ để nhập số đếm thực tế."
    return
  fi
  say "Xem dữ liệu: ./database/local/rsmart-mongo.sh shell   hoặc mở MongoDB Compass với chuỗi kết nối từ lệnh 'uri'."
}

cmd_apply_schema() {
  load_env
  is_running || start_mongod
  say "Cập nhật validator + index của database '$DB_NAME' theo database/schema (không đổi dữ liệu)..."
  DB_NAME="$DB_NAME" SCHEMA_DIR="$ROOT/database/schema" mongosh "$MONGODB_URI_ADMIN" --quiet \
    --file "$ROOT/database/scripts/apply_schema.js"
  say "Xong. Kiểm tra dữ liệu vẫn hợp lệ: cd backend && npm run doi-soat"
}

cmd_start() { load_env; start_mongod; }

cmd_stop() {
  if ! is_running; then say "MongoDB RSMart không chạy."; rm -f "$PIDFILE"; return; fi
  local pid; pid="$(cat "$PIDFILE")"
  say "Dừng MongoDB RSMart (PID $pid)..."
  kill -TERM "$pid"
  local i=0
  while kill -0 "$pid" 2>/dev/null && [ $i -lt 60 ]; do sleep 1; i=$((i + 1)); done
  kill -0 "$pid" 2>/dev/null && die "Server chưa dừng sau 60 giây — xem log $LOG"
  rm -f "$PIDFILE"
  say "Đã dừng."
}

cmd_status() {
  load_env
  if ! is_running; then
    warn "MongoDB RSMart KHÔNG chạy. Bật bằng: ./database/local/rsmart-mongo.sh start"
    return
  fi
  say "Đang chạy: PID $(cat "$PIDFILE"), cổng $PORT, replica set $RS_NAME, dữ liệu tại $MONGO_HOME/data"
  if launchctl print "gui/$(id -u)/vn.rsmart.mongodb" >/dev/null 2>&1; then
    say "Tự khởi động khi đăng nhập Mac: BẬT (cd backend && npm run tu-khoi-dong -- trang-thai)"
  fi
  admin_eval "
    const d = db.getSiblingDB('$DB_NAME');
    const names = d.getCollectionNames().sort();
    if (!names.length) { print('    Database \"$DB_NAME\" chưa có dữ liệu — chạy: ./database/local/rsmart-mongo.sh init-db'); }
    else {
      print('    Database \"$DB_NAME\": ' + names.length + ' collection');
      names.forEach(n => { const c = d.getCollection(n).countDocuments(); if (c) print('      ' + n.padEnd(20) + c); });
    }"
}

cmd_shell() {
  load_env
  is_running || start_mongod
  case "${1:-admin}" in
    admin) exec mongosh "mongodb://$RSMART_ADMIN_USER:$RSMART_ADMIN_PASS@$HOST:$PORT/$DB_NAME?replicaSet=$RS_NAME&authSource=admin" ;;
    app)   exec mongosh "$MONGODB_URI_APP" ;;
    ai)    exec mongosh "$MONGODB_URI_AI" ;;
    *) die "Dùng: shell [admin|app|ai]" ;;
  esac
}

cmd_uri() {
  load_env
  echo "Quản trị (Compass / nạp dữ liệu): $MONGODB_URI_ADMIN"
  echo "Backend (readWrite $DB_NAME):      $MONGODB_URI_APP"
  echo "AI (chỉ đọc $DB_NAME):            $MONGODB_URI_AI"
}

cmd_destroy() {
  warn "Lệnh này DỪNG server RSMart và XÓA VĨNH VIỄN: $MONGO_HOME và $ENV_FILE"
  local ans=""
  read -r -p "Gõ XOA (chữ in hoa) để xác nhận: " ans || true
  [ "$ans" = "XOA" ] || die "Đã hủy."
  if is_running; then cmd_stop; fi
  rm -rf "$MONGO_HOME"
  rm -f "$ENV_FILE"
  say "Đã xóa. Có thể setup lại bằng: ./database/local/rsmart-mongo.sh setup"
}

case "${1:-}" in
  setup)   cmd_setup ;;
  init-db) shift; cmd_init_db "$@" ;;
  apply-schema) cmd_apply_schema ;;
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  status)  cmd_status ;;
  shell)   shift; cmd_shell "${1:-admin}" ;;
  uri)     cmd_uri ;;
  destroy) cmd_destroy ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
