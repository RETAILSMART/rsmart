#!/usr/bin/env bash
# RSMart — khởi tạo database: build seed → kiểm chứng → tạo collection/validator/index → nạp seed → xác minh.
#
# Dùng:
#   MONGODB_URI="mongodb://user:pass@127.0.0.1:27017/?replicaSet=rs0&authSource=admin" \
#   DB_NAME=rsmart ./database/scripts/init_db.sh [--force]
#   SKIP_BUILD_SEED=1 → không sinh lại seed, chỉ kiểm chứng rồi nạp seed đã commit (máy chủ).
#
# - MONGODB_URI KHÔNG chứa tên database (dùng DB_NAME).
# - Yêu cầu replica set (transaction). Từ chối chạy nếu DB đã có dữ liệu, trừ khi --force (XÓA DB rồi tạo lại).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
: "${MONGODB_URI:?Cần MONGODB_URI}"
: "${DB_NAME:?Cần DB_NAME}"
FORCE="${1:-}"
PY="${PYTHON:-python3}"

if [ "${SKIP_BUILD_SEED:-}" = "1" ]; then
  # Máy chủ (deploy/rsmart.sh): dùng đúng seed đã commit, không sinh lại (không ghi vào mã nguồn / DATA_MODEL.md)
  echo "==> 1/5 Dùng seed có sẵn trong database/seed (SKIP_BUILD_SEED=1)"
else
  echo "==> 1/5 Build seed (deterministic)"
  "$PY" -I "$ROOT/database/scripts/build_seed.py" >/dev/null
fi

echo "==> 2/5 Kiểm chứng seed offline"
CHECK_SEED_NO_WRITE="${SKIP_BUILD_SEED:-}" "$PY" -I "$ROOT/database/scripts/check_seed.py" | tail -1

echo "==> 3/5 Kiểm tra DB đích '$DB_NAME'"
COUNT=$(mongosh "$MONGODB_URI" --quiet --eval "db.getSiblingDB('$DB_NAME').getCollectionNames().length")
IS_RS=$(mongosh "$MONGODB_URI" --quiet --eval "Boolean(db.hello().setName)")
if [ "$IS_RS" != "true" ]; then echo "LỖI: MongoDB phải chạy replica set (cần transaction)."; exit 1; fi
if [ "$COUNT" != "0" ]; then
  if [ "$FORCE" = "--force" ]; then
    echo "    --force: xóa DB '$DB_NAME' ($COUNT collection)"
    mongosh "$MONGODB_URI" --quiet --eval "db.getSiblingDB('$DB_NAME').dropDatabase()" >/dev/null
  else
    echo "LỖI: DB '$DB_NAME' đã có $COUNT collection. Dùng --force để xóa và tạo lại."; exit 1
  fi
fi

echo "==> 4/5 Tạo collection + validator + index, nạp seed"
DB_NAME="$DB_NAME" SCHEMA_DIR="$ROOT/database/schema" mongosh "$MONGODB_URI" --quiet --file "$ROOT/database/scripts/apply_schema.js"
for f in "$ROOT"/database/seed/*.json; do
  name="$(basename "$f" .json)"
  mongoimport --uri "$MONGODB_URI" --db "$DB_NAME" --collection "$name" --file "$f" \
    --jsonArray --mode insert --stopOnError --quiet
done
echo "    đã nạp $(ls "$ROOT"/database/seed/*.json | wc -l | tr -d ' ') file seed"

echo "==> 5/5 Xác minh trên DB thật"
DB_NAME="$DB_NAME" SEED_DIR="$ROOT/database/seed" mongosh "$MONGODB_URI" --quiet --file "$ROOT/database/scripts/verify_db.js"
