#!/bin/bash
# MongoDB của RSMart trong Docker: một node replica set (bắt buộc cho transaction), BẬT đăng nhập.
# Keyfile (khóa nội bộ replica set) tự sinh lần đầu trong volume, quyền 400 của user mongodb.
set -euo pipefail
KF=/data/configdb/keyfile
if [ ! -s "$KF" ]; then
  head -c 756 /dev/urandom | base64 -w 0 >"$KF"
fi
chown mongodb:mongodb "$KF"
chmod 400 "$KF"
exec docker-entrypoint.sh mongod --replSet rs_rsmart --bind_ip_all --auth --keyFile "$KF" --oplogSize 512 "$@"
