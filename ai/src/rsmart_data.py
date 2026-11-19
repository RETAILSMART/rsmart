"""Đọc dữ liệu DB `rsmart` cho lớp AI — CHỈ ĐỌC (CLAUDE.md INV-01, sửa F-13).

Nguồn dữ liệu (tham số `source` hoặc biến môi trường `RSMART_AI_SOURCE`):
- ``mongo``: pymongo, tài khoản `rsmart_ai` (role `read`). Khi kết nối, kiểm quyền: tài khoản có BẤT KỲ quyền ghi nào
  → từ chối chạy. Chỉ gọi `find()`. Đọc xong ghi bản cache `ai/data/processed/rsmart_snapshot.json` (nguyên tử).
- ``cache``: bản cache của lần đọc MongoDB gần nhất.
- ``seed``: `database/seed/*.json` (dữ liệu demo đã kiểm chứng) — cho test/CI, KHÔNG dùng khi vận hành thật.
- ``auto`` (mặc định): mongo → (không kết nối được) cache → lỗi. Không bao giờ tự rơi về seed.

Chuẩn hóa giống nhau cho mọi nguồn: Decimal128 → chuỗi thập phân ("12.5"), ObjectId/_id → bỏ, Date → chuỗi ISO UTC
có "Z". Ngày nghiệp vụ / NSX / HSD giữ nguyên chuỗi "YYYY-MM-DD" giờ Việt Nam (INV-06 — hết lỗi F-14 khi đọc).
Không đọc `Khach_hang` (dữ liệu cá nhân, CLAUDE.md §17) và không đọc tài khoản ngân hàng của cửa hàng; hóa đơn / phiếu trả
đọc KHÔNG kèm mã khách, mã nhân viên (Phase 6 · S2 chỉ cần số lượng, giá, KM, giá vốn theo dòng).
Collection lớn dần (hóa đơn, phiếu trả) chỉ đọc cửa sổ `SALES_LOOKBACK_DAYS` ngày gần nhất.
Thông báo lỗi không bao giờ chứa chuỗi kết nối (INV-14).
"""

from __future__ import annotations

import json
import os
import tempfile
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import ai_mongo_env

AI_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = AI_DIR.parent
SEED_DIR = PROJECT_ROOT / "database" / "seed"
CACHE_FILE = AI_DIR / "data" / "processed" / "rsmart_snapshot.json"
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
SOURCES = ("auto", "mongo", "cache", "seed")

# Collection → projection (None = toàn bộ field). Chỉ những gì AI cần.
COLLECTIONS: Dict[str, Optional[Dict[str, int]]] = {
    "Cua_hang": {"taiKhoanNhanTien": 0},
    "Cau_hinh": None,
    "Danh_muc": None,
    "Don_vi_tinh": None,
    "San_pham": None,
    "Ton_kho": None,
    "Lo_hang": None,
    "Nha_cung_cap": {"congNo": 0},
    "NCC_San_pham": None,
    "Dat_hang_nhap": None,
    "Phieu_nhap": {
        "maPhieuNhap": 1, "loaiPhieu": 1, "maNhaCungCap": 1, "maDatHangNhap": 1, "trangThai": 1,
        "thoiDiemNhap": 1, "ngayNghiepVu": 1, "chiTiet.maSKU": 1, "chiTiet.maLoHang": 1,
        "chiTiet.soLuongQuyDoi": 1,
    },
    "Khuyen_mai": None,
    # Phase 6 · S2 — lịch sử bán thật (sửa F-01)
    "Hoa_don": {
        "maHoaDon": 1, "trangThai": 1, "thoiDiemBan": 1, "ngayNghiepVu": 1, "banOffline": 1,
        "chiTiet.dong": 1, "chiTiet.maSKU": 1, "chiTiet.maDonVi": 1, "chiTiet.heSoQuyDoi": 1, "chiTiet.soLuong": 1,
        "chiTiet.soLuongQuyDoi": 1, "chiTiet.donGia": 1, "chiTiet.giamGiaDong": 1, "chiTiet.khuyenMai": 1,
        "chiTiet.laHangTang": 1, "chiTiet.giamGiaHoaDonPhanBo": 1, "chiTiet.thanhTien": 1, "chiTiet.giaVonDonVi": 1,
        "chiTiet.lo": 1, "chiTiet.thanhPhan.maSKU": 1, "chiTiet.thanhPhan.soLuongQuyDoi": 1,  # combo — DMC-27
    },
    "Tra_hang": {
        "maTraHang": 1, "maHoaDonGoc": 1, "trangThai": 1, "thoiDiem": 1, "ngayNghiepVu": 1,
        "chiTiet.maSKU": 1, "chiTiet.soLuongQuyDoi": 1, "chiTiet.dongHoaDonGoc": 1, "chiTiet.thanhTienHoan": 1,
        "chiTiet.thanhPhan.maSKU": 1, "chiTiet.thanhPhan.soLuongQuyDoi": 1,
    },
    "Su_kien_het_hang": None,
    "Lich_su_gia": None,
    # Khách hỏi mà hết hàng (lost sales, 18/11/2026) — không đọc người ghi (maNguoiDung) / ca
    "Nhu_cau_bi_mat": {"maSKU": 1, "moTaHangHoa": 1, "soLuongUocTinh": 1, "thoiDiem": 1, "ngayNghiepVu": 1},
}

# Collection lớn dần → chỉ đọc N ngày gần nhất (lọc theo ngày nghiệp vụ "YYYY-MM-DD", có index)
SALES_LOOKBACK_DAYS = 400
WINDOWED: Dict[str, str] = {"Hoa_don": "ngayNghiepVu", "Tra_hang": "ngayNghiepVu", "Nhu_cau_bi_mat": "ngayNghiepVu"}

# Quyền ghi — tài khoản AI có bất kỳ quyền nào dưới đây thì từ chối chạy (INV-01).
WRITE_ACTIONS = frozenset({
    "insert", "update", "remove", "createCollection", "dropCollection", "dropDatabase", "createIndex",
    "dropIndex", "renameCollectionSameDB", "bypassDocumentValidation", "collMod", "convertToCapped",
})


class RsmartDataError(RuntimeError):
    """Không đọc được dữ liệu rsmart. Thông điệp không chứa chuỗi kết nối."""


@dataclass
class RsmartSnapshot:
    source: str                      # MONGO | CACHE | SEED
    read_at: str                     # ISO UTC
    db_name: str
    collections: Dict[str, List[Dict[str, Any]]]
    warnings: List[str] = field(default_factory=list)

    def coll(self, name: str) -> List[Dict[str, Any]]:
        if name not in self.collections:
            raise KeyError(f"Snapshot rsmart thiếu collection {name}")
        return self.collections[name]

    @property
    def provenance(self) -> str:
        return f"RSMART_{self.source}:{self.db_name}"


# ---------------------------------------------------------------- chuẩn hóa
def _plain(value: Any) -> Any:
    from bson import Decimal128, ObjectId

    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items() if k != "_id"}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if isinstance(value, Decimal128):
        return decimal_str(value.to_decimal())
    if isinstance(value, Decimal):
        return decimal_str(value)
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    if isinstance(value, ObjectId):
        return str(value)
    return value


def decimal_str(d: Decimal) -> str:
    """Chuỗi thập phân chuẩn (bỏ số 0 thừa, không dùng số mũ): 12.500 → '12.5', 1E+1 → '10'."""
    if d == 0:
        return "0"
    s = format(d.normalize(), "f")
    return s


def num(value: Any, default: float = 0.0) -> float:
    """Số lượng/tiền dạng chuỗi thập phân hoặc số → float (chỉ để tính toán AI, không ghi ngược DB)."""
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def vn_date(iso_utc: Optional[str]) -> Optional[str]:
    """Thời điểm ISO UTC → ngày nghiệp vụ 'YYYY-MM-DD' theo giờ Việt Nam (KHÔNG cắt chuỗi [:10] — F-14)."""
    if not iso_utc:
        return None
    if len(iso_utc) == 10:  # đã là ngày nghiệp vụ
        return iso_utc
    dt = datetime.fromisoformat(iso_utc.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(VN_TZ).date().isoformat()


def parse_local_date(value: Any) -> Optional[date]:
    """'YYYY-MM-DD' (ngày nghiệp vụ) hoặc ISO UTC → date theo giờ VN."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return dt.astimezone(VN_TZ).date()
    if isinstance(value, date):
        return value
    s = vn_date(str(value))
    return date.fromisoformat(s) if s else None


# ---------------------------------------------------------------- nguồn
def _read_seed() -> RsmartSnapshot:
    from bson import json_util

    if not SEED_DIR.exists():
        raise RsmartDataError(f"Không có thư mục seed {SEED_DIR}")
    data: Dict[str, List[Dict[str, Any]]] = {}
    for name in COLLECTIONS:
        path = SEED_DIR / f"{name}.json"
        docs = json_util.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        data[name] = [_project(_plain(d), COLLECTIONS[name]) for d in docs]
    return RsmartSnapshot(
        source="SEED",
        read_at=_now_iso(),
        db_name="seed",
        collections=data,
        warnings=["Dữ liệu đọc từ database/seed (bộ dữ liệu demo), không phải MongoDB đang vận hành."],
    )


def _project(doc: Dict[str, Any], projection: Optional[Dict[str, int]]) -> Dict[str, Any]:
    """Áp projection đơn giản cho nguồn seed để mọi nguồn trả cùng hình dạng."""
    if not projection:
        return doc
    if all(v == 0 for v in projection.values()):
        return {k: v for k, v in doc.items() if k not in projection}
    out: Dict[str, Any] = {}
    for key in projection:
        head, _, rest = key.partition(".")
        if head not in doc:
            continue
        if not rest:
            out[head] = doc[head]
        elif isinstance(doc[head], list):
            out.setdefault(head, [{} for _ in doc[head]])
            for i, item in enumerate(doc[head]):
                if isinstance(item, dict) and rest in item:
                    out[head][i][rest] = item[rest]
    return out


def _check_read_only(db) -> None:
    status = db.command("connectionStatus", showPrivileges=True)
    privileges = status.get("authInfo", {}).get("authenticatedUserPrivileges", [])
    users = status.get("authInfo", {}).get("authenticatedUsers", [])
    if not users:
        raise RsmartDataError("Kết nối MongoDB chưa đăng nhập — lớp AI chỉ chạy bằng tài khoản rsmart_ai (role read).")
    granted = {a for p in privileges for a in p.get("actions", [])}
    bad = sorted(granted & WRITE_ACTIONS)
    if bad:
        raise RsmartDataError(
            "Tài khoản MongoDB của AI có quyền ghi (" + ", ".join(bad[:5]) + ") — từ chối chạy (INV-01). "
            "Dùng tài khoản rsmart_ai chỉ có role read."
        )


def _read_mongo(timeout_ms: int = 4000) -> RsmartSnapshot:
    uri = ai_mongo_env.get_rsmart_ai_uri()
    if not uri:
        hint = (
            " (biến RETAILSMART_AI_MONGODB_URI của hệ thống cũ bị bỏ qua có chủ đích)"
            if ai_mongo_env.legacy_uri_configured()
            else ""
        )
        raise RsmartDataError(f"Chưa cấu hình {ai_mongo_env.VAR}{hint}.")
    try:
        from pymongo import MongoClient
    except ImportError as exc:  # pragma: no cover - môi trường thiếu thư viện
        raise RsmartDataError("Thiếu thư viện pymongo — chạy: ai/.venv/bin/pip install -r ai/requirements.txt") from exc
    db_name = ai_mongo_env.get_db_name(uri)
    client = None
    try:
        client = MongoClient(uri, serverSelectionTimeoutMS=timeout_ms, appname="rsmart-ai-readonly", tz_aware=True)
        db = client[db_name]
        _check_read_only(db)
        cutoff = (datetime.now(VN_TZ).date() - timedelta(days=SALES_LOOKBACK_DAYS)).isoformat()
        data = {
            name: [
                _plain(d)
                for d in db[name].find({WINDOWED[name]: {"$gte": cutoff}} if name in WINDOWED else {}, projection or None)
            ]
            for name, projection in COLLECTIONS.items()
        }
    except RsmartDataError:
        raise
    except Exception as exc:  # không đưa str(exc) vào thông điệp: có thể chứa host/tham số kết nối
        raise RsmartDataError(
            f"Không đọc được MongoDB rsmart ({type(exc).__name__}). Kiểm tra server đang chạy: "
            "./database/local/rsmart-mongo.sh status"
        ) from None
    finally:
        if client is not None:
            client.close()
    snap = RsmartSnapshot(source="MONGO", read_at=_now_iso(), db_name=db_name, collections=data)
    _write_cache(snap)
    return snap


def _write_cache(snap: RsmartSnapshot) -> None:
    CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
    payload = {"readAt": snap.read_at, "dbName": snap.db_name, "collections": snap.collections}
    fd, tmp = tempfile.mkstemp(dir=str(CACHE_FILE.parent), prefix=".rsmart_snapshot.", suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
    os.replace(tmp, CACHE_FILE)


def _read_cache() -> RsmartSnapshot:
    if not CACHE_FILE.exists():
        raise RsmartDataError("Chưa có bản cache rsmart_snapshot.json (cần đọc MongoDB ít nhất một lần).")
    payload = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
    return RsmartSnapshot(
        source="CACHE",
        read_at=payload["readAt"],
        db_name=payload.get("dbName", "rsmart"),
        collections=payload["collections"],
        warnings=[f"Dùng bản cache đọc MongoDB lúc {payload['readAt']} (không kết nối được MongoDB lúc chạy)."],
    )


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


_MEMO: Dict[str, RsmartSnapshot] = {}


def resolve_source(source: Optional[str] = None) -> str:
    s = (source or os.environ.get("RSMART_AI_SOURCE") or "auto").strip().lower()
    if s not in SOURCES:
        raise RsmartDataError(f"RSMART_AI_SOURCE không hợp lệ: {s} (chọn {', '.join(SOURCES)})")
    return s


def load_snapshot(source: Optional[str] = None, refresh: bool = False) -> RsmartSnapshot:
    """Đọc snapshot rsmart một lần cho cả tiến trình (các module AI dùng chung)."""
    s = resolve_source(source)
    if not refresh and s in _MEMO:
        return _MEMO[s]
    if s == "seed":
        snap = _read_seed()
    elif s == "cache":
        snap = _read_cache()
    elif s == "mongo":
        snap = _read_mongo()
    else:
        try:
            snap = _read_mongo()
        except RsmartDataError as mongo_err:
            if not CACHE_FILE.exists():
                raise RsmartDataError(
                    f"{mongo_err} Chưa có bản cache để dùng tạm. Bật MongoDB (./database/local/rsmart-mongo.sh start) "
                    "hoặc đặt RSMART_AI_SOURCE=seed để chạy trên dữ liệu demo."
                ) from None
            snap = _read_cache()
            snap.warnings.insert(0, str(mongo_err))
    _MEMO[s] = snap
    return snap


def clear_memo() -> None:
    _MEMO.clear()


def install_snapshot(snap: RsmartSnapshot, source: Optional[str] = None) -> None:
    """Chỉ cho test: dùng `snap` làm dữ liệu của nguồn `source` (mặc định nguồn đang chọn) trong tiến trình này."""
    _MEMO[resolve_source(source)] = snap
