"""Chuyển snapshot DB rsmart sang dạng dữ liệu mà các engine AI-02/03/04/05 đang dùng (lớp chống hỏng — anti-corruption).

Vì sao có lớp này: engine AI (mô phỏng FEFO, rào chắn giá, đánh giá KM) đã có 160+ test trên các schema dataclass của
từng module; chỉ NGUỒN dữ liệu đổi từ snapshot hệ thống cũ (`Chuoi_Ban_le`, mã SP_201, ngày UTC) sang DB `rsmart`.
Lớp này giữ tên field cũ mà engine đọc, nhưng giá trị theo quy ước mới:
- Mã hàng mới `SP000201` (DMC-17: khóa envelope = mã mới khi AI đọc rsmart).
- Ngày luôn là ngày nghiệp vụ 'YYYY-MM-DD' giờ VN (Date UTC đã đổi qua `vn_date`) → engine parse không lệch ngày (F-14).
- Nhóm hàng: mã lá thật của `Danh_muc` + `maDanhMucCap1`; KM theo nhóm được bung ra các nhóm lá (gồm nhóm con, trừ loại trừ).
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Set

from rsmart_data import RsmartSnapshot, num, vn_date


class CategoryTree:
    def __init__(self, danh_muc: List[Dict[str, Any]]):
        self.parent: Dict[str, Optional[str]] = {d["maDanhMuc"]: d.get("maDanhMucCha") for d in danh_muc}
        self.name: Dict[str, str] = {d["maDanhMuc"]: d.get("tenDanhMuc", d["maDanhMuc"]) for d in danh_muc}
        self.children: Dict[str, List[str]] = {}
        for code, par in self.parent.items():
            if par:
                self.children.setdefault(par, []).append(code)

    def level1(self, code: Optional[str]) -> Optional[str]:
        seen: Set[str] = set()
        cur = code
        while cur and self.parent.get(cur) and cur not in seen:
            seen.add(cur)
            cur = self.parent[cur]
        return cur if cur in self.parent else None

    def descendants(self, code: str, include_self: bool = True) -> Set[str]:
        out: Set[str] = {code} if include_self else set()
        stack = list(self.children.get(code, []))
        while stack:
            c = stack.pop()
            if c not in out:
                out.add(c)
                stack.extend(self.children.get(c, []))
        return out

    def leaves(self) -> Set[str]:
        return {c for c in self.parent if not self.children.get(c)}

    def level1_codes(self) -> Set[str]:
        return {c for c, p in self.parent.items() if not p}


def category_tree(snap: RsmartSnapshot) -> CategoryTree:
    return CategoryTree(snap.coll("Danh_muc"))


def legacy_products(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    tree = category_tree(snap)
    out = []
    for s in snap.coll("San_pham"):
        out.append({
            "maSKU": s["maSKU"],
            "maSKUCu": list(s.get("maSKUCu") or []),
            "tenSanPham": s["tenSanPham"],
            "maDanhMuc": s["maDanhMuc"],
            "maDanhMucCap1": tree.level1(s["maDanhMuc"]) or s["maDanhMuc"],
            "maDonVi": s["maDonVi"],
            "loaiHang": s.get("loaiHang", "HANG_HOA"),
            "giaBanHienTai": s.get("giaBan"),
            "giaNiemYet": s.get("giaBan"),
            "giaVonThamKhao": s.get("giaVonThamKhao"),
            "dangKinhDoanh": bool(s.get("dangKinhDoanh", True)),
            "deHong": bool(s.get("deHong", False)),
            "theoDoiHanSuDung": bool(s.get("theoDoiHanSuDung", False)),
        })
    return out


def legacy_stock(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    return [
        {
            "maSKU": t["maSKU"],
            "soLuongTon": num(t.get("soLuongTon")),
            "soLuongDaGiuCho": num(t.get("soLuongDaGiuCho")),
            "soLuongDatHangChoNhap": num(t.get("soLuongDatHangChoNhap")),
            "giaVonBinhQuan": t.get("giaVonBinhQuan"),
        }
        for t in snap.coll("Ton_kho")
    ]


def legacy_lots(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    return [
        {
            "maLoHang": lot["maLoHang"],
            "maSKU": lot["maSKU"],
            "maNhaCungCap": lot.get("maNhaCungCap"),
            "soLuongTon": num(lot.get("soLuongTon")),
            "soLuongNhap": num(lot.get("soLuongNhap")),
            "hanSuDung": lot.get("hanSuDung"),
            "ngaySanXuat": lot.get("ngaySanXuat"),
            "ngayNhap": vn_date(lot.get("ngayNhap")),
            # Lô tạm khóa không bán được → engine coi như lô hỏng (loại khỏi tồn khả dụng)
            "trangThaiLo": "HOAT_DONG" if lot.get("trangThai") == "HOAT_DONG" else "HONG",
            "giaNhapMoiDonVi": lot.get("giaNhap"),
            "maChungTuNhap": lot.get("maChungTuNhap"),
        }
        for lot in snap.coll("Lo_hang")
    ]


def legacy_suppliers(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    return [
        {
            "maNhaCungCap": n["maNhaCungCap"],
            "tenNhaCungCap": n.get("tenNhaCungCap", n["maNhaCungCap"]),
            "diaChi": n.get("diaChi") or "",
            "email": n.get("email") or "",
            "soDienThoai": n.get("soDienThoai") or "",
            "dangKinhDoanh": bool(n.get("dangHopTac", True)),
            "mucDoXacMinh": "CHUA_XAC_MINH" if n.get("loaiDuLieu") != "THAT" else "DA_XAC_MINH",
        }
        for n in snap.coll("Nha_cung_cap")
    ]


_LOAI_KM = {
    ("GIAM_GIA_HANG", "PHAN_TRAM"): "GIAM_PHAN_TRAM_THEO_DONG_HANG",
    ("GIAM_GIA_HANG", "SO_TIEN"): "GIAM_TIEN_CO_DINH_THEO_DONG_HANG",
}


def legacy_promotions(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    tree = category_tree(snap)
    out = []
    for k in snap.coll("Khuyen_mai"):
        ad = k.get("apDungCho") or {}
        ud = k.get("uuDai") or {}
        dk = k.get("dieuKien") or {}
        loai = ad.get("loai", "SAN_PHAM")
        excluded: Set[str] = set()
        for c in ad.get("maDanhMucLoaiTru") or []:
            excluded |= tree.descendants(c)
        if loai == "TAT_CA":
            cats = sorted(tree.leaves() - excluded)
            scope = "DANH_MUC"
        elif loai == "DANH_MUC":
            cats_set: Set[str] = set()
            for c in ad.get("maDanhMuc") or []:
                cats_set |= tree.descendants(c) if ad.get("baoGomDanhMucCon", True) else {c}
            cats = sorted(cats_set - excluded)
            scope = "DANH_MUC"
        else:
            cats = []
            scope = "SAN_PHAM"
        pct = ud.get("phanTramGiam")
        kind = "PHAN_TRAM" if pct is not None else "SO_TIEN"
        out.append({
            "maKhuyenMai": k["maKhuyenMai"],
            "tenKhuyenMai": k.get("tenKhuyenMai", k["maKhuyenMai"]),
            "hinhThuc": k.get("hinhThuc"),
            "loaiKhuyenMai": _LOAI_KM.get((k.get("hinhThuc"), kind), f"KHAC_{k.get('hinhThuc')}"),
            "phamViApDung": scope,
            "maDanhMucApDung": cats,
            "maSKUApDung": list(ad.get("maSKU") or []),
            "maLoHangApDung": list(k.get("maLoHangApDung") or []),
            "phanTramGiam": num(pct) if pct is not None else None,
            "soTienGiamCoDinh": ud.get("soTienGiam"),
            "giamToiDaMoiDong": ud.get("giamToiDaMoiDong"),
            "soLuongToiThieuMoiDong": num(dk.get("soLuongToiThieuMoiDong"), 1.0),
            "giaTriDonHangToiThieu": dk.get("giaTriDonToiThieu") or 0,
            "ngayBatDau": vn_date(k.get("hieuLucTu")),
            "ngayKetThuc": vn_date(k.get("hieuLucDen")),
            "khungGio": (k.get("lichApDung") or {}).get("khungGio"),
            "choPhepCongDon": bool(k.get("choPhepCongDon", False)),
            "uuTienApDung": int(k.get("uuTien") or 0),
            "trangThai": k.get("trangThai"),
            # Chỉ KM đang kích hoạt mới có hiệu lực ở quầy (AI-03 kiểm KM đang chạy trên lô)
            "dangKinhDoanh": k.get("trangThai") == "KICH_HOAT",
            "nguonDeXuat": k.get("nguonDeXuat"),
            "loaiDuLieu": k.get("loaiDuLieu"),
        })
    return out


def legacy_units(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    return [
        {"maDonVi": u["maDonVi"], "tenDonVi": u.get("tenDonVi", u["maDonVi"]), "choPhepSoLe": bool(u.get("choPhepSoLe"))}
        for u in snap.coll("Don_vi_tinh")
    ]


def legacy_snapshot(snap: RsmartSnapshot) -> Dict[str, Any]:
    """Toàn bộ dữ liệu theo dạng cũ (khóa sanPham/tonKho/loHang/...), kèm nguồn để ghi provenance."""
    return {
        "timestamp": snap.read_at,
        "database": snap.db_name,
        "source": snap.source,
        "sanPham": legacy_products(snap),
        "tonKho": legacy_stock(snap),
        "loHang": legacy_lots(snap),
        "nhaCungCap": legacy_suppliers(snap),
        "danhMuc": [dict(d) for d in snap.coll("Danh_muc")],
        "donViTinh": legacy_units(snap),
        "khuyenMai": legacy_promotions(snap),
    }
