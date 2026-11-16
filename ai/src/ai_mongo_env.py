"""Thông tin kết nối MongoDB cho lớp AI — tài khoản CHỈ ĐỌC `rsmart_ai` trên DB `rsmart` (INV-01).

Thứ tự tìm chuỗi kết nối (không bao giờ in ra màn hình / log):
1. Biến môi trường `RSMART_AI_MONGODB_URI`.
2. `ai/.env` → `RSMART_AI_MONGODB_URI`.
3. MongoDB phát triển của RSMart: `database/local/.env.local` → `MONGODB_URI_AI`
   (tạo bởi `./database/local/rsmart-mongo.sh setup`, role `read` trên `rsmart`).

Biến cũ `RETAILSMART_AI_MONGODB_URI` trỏ tới hệ thống cũ (`Chuoi_Ban_le`, user `retailsmart_ai` có mật khẩu đã lộ
trong ai.zip — F-15) nên bị BỎ QUA có chủ đích.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, Optional
from urllib.parse import urlsplit

AI_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = AI_DIR.parent
AI_ENV_FILE = AI_DIR / ".env"
LOCAL_DB_ENV_FILE = PROJECT_ROOT / "database" / "local" / ".env.local"
VAR = "RSMART_AI_MONGODB_URI"
LEGACY_VAR = "RETAILSMART_AI_MONGODB_URI"
DEFAULT_DB_NAME = "rsmart"


def _read_env_file(path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"').strip("'")
    return values


def get_rsmart_ai_uri() -> Optional[str]:
    """Chuỗi kết nối của tài khoản AI chỉ đọc, hoặc None nếu chưa cấu hình."""
    return (
        os.environ.get(VAR)
        or _read_env_file(AI_ENV_FILE).get(VAR)
        or _read_env_file(LOCAL_DB_ENV_FILE).get("MONGODB_URI_AI")
    )


def uri_source() -> str:
    """Nguồn của chuỗi kết nối (để ghi log/provenance — KHÔNG chứa chuỗi kết nối)."""
    if os.environ.get(VAR):
        return f"env:{VAR}"
    if _read_env_file(AI_ENV_FILE).get(VAR):
        return f"ai/.env:{VAR}"
    if _read_env_file(LOCAL_DB_ENV_FILE).get("MONGODB_URI_AI"):
        return "database/local/.env.local:MONGODB_URI_AI"
    return "none"


def get_db_name(uri: Optional[str] = None) -> str:
    """Tên DB: RSMART_DB_NAME → phần path của URI → .env.local → 'rsmart'."""
    if os.environ.get("RSMART_DB_NAME"):
        return os.environ["RSMART_DB_NAME"]
    if uri:
        path = urlsplit(uri).path.lstrip("/")
        if path:
            return path
    return _read_env_file(LOCAL_DB_ENV_FILE).get("RSMART_DB_NAME") or DEFAULT_DB_NAME


def legacy_uri_configured() -> bool:
    """True nếu chỉ còn biến của hệ thống cũ — dùng để nhắc người vận hành (không dùng biến này)."""
    return bool(os.environ.get(LEGACY_VAR) or _read_env_file(AI_ENV_FILE).get(LEGACY_VAR))
