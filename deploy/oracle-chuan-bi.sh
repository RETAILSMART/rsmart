#!/usr/bin/env bash
# Chuẩn bị máy ảo Oracle Cloud (Always Free, Ubuntu 24.04 ARM) cho RSMart — chạy MỘT lần trên máy chủ:
#   sudo bash oracle-chuan-bi.sh [người-dùng]      (mặc định: ubuntu)
#
# - Docker + Docker Compose; người dùng vào nhóm docker
# - Mở cổng 80 + 443 trong iptables của máy (ảnh Ubuntu của Oracle chặn mọi cổng trừ 22 bằng iptables;
#   KHÔNG dùng ufw trên Oracle — dễ tự khóa SSH). Vẫn phải mở 80/443 ở Security List của VCN (bảng điều khiển).
# - Tự cài bản vá bảo mật; SSH chỉ đăng nhập bằng khóa
# - Kho code nhận từ máy Mac (không cần quyền GitHub trên máy chủ):
#     /opt/rsmart.git  (kho trống, máy Mac `git push vps main` vào đây)
#     /opt/rsmart      (bản làm việc; `./deploy/rsmart.sh cap-nhat` = git pull từ /opt/rsmart.git)
set -euo pipefail
U="${1:-ubuntu}"
[ "$(id -u)" = 0 ] || { echo "Chạy bằng sudo: sudo bash $0 $U" >&2; exit 1; }
id "$U" >/dev/null 2>&1 || { echo "Không có người dùng $U" >&2; exit 1; }
say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }

say "Cập nhật gói + cài công cụ..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q git openssl unattended-upgrades iptables-persistent netfilter-persistent ca-certificates curl
dpkg-reconfigure -f noninteractive unattended-upgrades

if ! command -v docker >/dev/null 2>&1; then
  say "Cài Docker..."
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
usermod -aG docker "$U"

say "Mở cổng 80 + 443 (iptables, giữ sau khi khởi động lại)..."
for p in 80 443; do
  iptables -C INPUT -p tcp --dport "$p" -m state --state NEW -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport "$p" -m state --state NEW -j ACCEPT
done
netfilter-persistent save

say "SSH chỉ đăng nhập bằng khóa..."
cat >/etc/ssh/sshd_config.d/90-rsmart.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
systemctl reload ssh || systemctl reload sshd || true

say "Kho code nhận từ máy Mac..."
if [ ! -d /opt/rsmart.git ]; then
  git init -q --bare -b main /opt/rsmart.git
  chown -R "$U:$U" /opt/rsmart.git
fi
mkdir -p /opt/rsmart && chown "$U:$U" /opt/rsmart

say "XONG. Tiếp theo trên máy Mac: git push vps main (rồi clone vào /opt/rsmart — xem deploy/README.md §8)."
