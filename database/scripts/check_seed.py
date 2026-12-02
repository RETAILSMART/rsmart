#!/usr/bin/env python3
"""RSMart — kiểm chứng độc lập bộ seed (không tin build_seed.py).

1. Validate từng document theo database/schema/<Collection>.json ($jsonSchema, cùng ngữ nghĩa MongoDB draft-4).
2. Giả lập unique index trong database/schema/indexes.json.
3. Kiểm tra bất biến nghiệp vụ chéo collection (I-01 … I-25).

Chạy: python3 database/scripts/check_seed.py      (exit 0 = đạt, 1 = có lỗi)
"""

from __future__ import annotations

import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DB = ROOT / "database"
DATA_MODEL_MD = ROOT / "DATA_MODEL.md"
VN = timezone(timedelta(hours=7))
INT32 = (-(2 ** 31), 2 ** 31 - 1)


class Oid(str):
    pass


def hook(d):
    if len(d) == 1:
        (k, v), = d.items()
        if k == "$oid":
            return Oid(v)
        if k == "$date":
            return datetime.fromisoformat(v.replace("Z", "+00:00"))
        if k == "$numberDecimal":
            return Decimal(v)
        if k == "$numberLong":
            return int(v)
    return d


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"), object_hook=hook)


def is_num(v):
    return (isinstance(v, int) and not isinstance(v, bool)) or isinstance(v, Decimal)


def type_ok(t, v):
    if t == "objectId":
        return isinstance(v, Oid)
    if t == "string":
        return isinstance(v, str) and not isinstance(v, Oid)
    if t == "int":
        return isinstance(v, int) and not isinstance(v, bool) and INT32[0] <= v <= INT32[1]
    if t == "long":
        return isinstance(v, int) and not isinstance(v, bool)
    if t == "decimal":
        return isinstance(v, Decimal)
    if t == "double":
        return isinstance(v, float)
    if t == "bool":
        return isinstance(v, bool)
    if t == "date":
        return isinstance(v, datetime)
    if t == "object":
        return isinstance(v, dict)
    if t == "array":
        return isinstance(v, list)
    if t == "null":
        return v is None
    raise ValueError(t)


def validate(schema, v, path, errs):
    bt = schema.get("bsonType")
    if bt is not None:
        ts = bt if isinstance(bt, list) else [bt]
        if not any(type_ok(t, v) for t in ts):
            errs.append(f"{path}: kiểu {type(v).__name__}={v!r:.60} ∉ {ts}")
            return
    if v is None:
        return
    if "enum" in schema and v not in schema["enum"]:
        errs.append(f"{path}: {v!r} ∉ enum")
    if isinstance(v, str) and not isinstance(v, Oid):
        if "pattern" in schema and not re.search(schema["pattern"], v):
            errs.append(f"{path}: '{v}' không khớp {schema['pattern']}")
        if len(v) < schema.get("minLength", 0) or len(v) > schema.get("maxLength", 10 ** 9):
            errs.append(f"{path}: độ dài {len(v)} sai")
    if is_num(v):
        x = Decimal(v)
        if "minimum" in schema:
            m = Decimal(str(schema["minimum"]))
            if (x <= m) if schema.get("exclusiveMinimum") else (x < m):
                errs.append(f"{path}: {v} vi phạm minimum {m}")
        if "maximum" in schema:
            m = Decimal(str(schema["maximum"]))
            if (x >= m) if schema.get("exclusiveMaximum") else (x > m):
                errs.append(f"{path}: {v} vi phạm maximum {m}")
        if "multipleOf" in schema and x % Decimal(str(schema["multipleOf"])) != 0:
            errs.append(f"{path}: {v} không là bội {schema['multipleOf']}")
    if isinstance(v, dict) and "properties" in schema:
        for k in schema.get("required", []):
            if k not in v:
                errs.append(f"{path}.{k}: thiếu field bắt buộc")
        if schema.get("additionalProperties") is False:
            for k in v:
                if k not in schema["properties"]:
                    errs.append(f"{path}.{k}: field không có trong schema")
        for k, sub in schema["properties"].items():
            if k in v:
                validate(sub, v[k], f"{path}.{k}", errs)
    if isinstance(v, list):
        if len(v) < schema.get("minItems", 0):
            errs.append(f"{path}: cần ≥ {schema['minItems']} phần tử")
        if schema.get("uniqueItems") and len({repr(x) for x in v}) != len(v):
            errs.append(f"{path}: phần tử trùng")
        if "items" in schema:
            for i, x in enumerate(v):
                validate(schema["items"], x, f"{path}[{i}]", errs)


def get_path(doc, path):
    """Giá trị theo dotted path; mảng được bung (multikey)."""
    vals = [doc]
    for part in path.split("."):
        nxt = []
        for v in vals:
            if isinstance(v, list):
                for x in v:
                    if isinstance(x, dict) and part in x:
                        nxt.append(x[part])
            elif isinstance(v, dict) and part in v:
                nxt.append(v[part])
            elif isinstance(v, dict):
                nxt.append(None)
        vals = nxt
    out = []
    for v in vals:
        out.extend(v if isinstance(v, list) else [v])
    return out or [None]


def partial_match(doc, flt):
    for field, cond in flt.items():
        vals = get_path(doc, field)
        if isinstance(cond, dict) and "$type" in cond:
            want = cond["$type"]
            if want == "string" and not any(isinstance(x, str) for x in vals):
                return False
            if want == "null" and not any(x is None for x in vals):
                return False
        elif not any(x == cond for x in vals):
            return False
    return True


def ean13_ok(code):
    if not re.fullmatch(r"\d{13}", code):
        return False
    s = sum((3 if i % 2 else 1) * int(c) for i, c in enumerate(code[:12]))
    return (10 - s % 10) % 10 == int(code[12])


def rvnd(x):
    return int(Decimal(x).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def main() -> int:
    schemas = {p.stem: load(p) for p in sorted((DB / "schema").glob("*.json")) if p.stem != "indexes"}
    indexes = load(DB / "schema" / "indexes.json")
    seed = {name: (load(DB / "seed" / f"{name}.json") if (DB / "seed" / f"{name}.json").exists() else []) for name in schemas}
    extra = [p.stem for p in (DB / "seed").glob("*.json") if p.stem not in schemas]
    results = []   # (id, mô tả, [lỗi], [cảnh báo])

    def rule(rid, desc, errs, warns=None):
        results.append((rid, desc, errs, warns or []))

    # ---------- I-00 schema
    errs = [f"seed/{n}.json không có schema" for n in extra]
    ndocs = 0
    for name, docs in seed.items():
        for i, d in enumerate(docs):
            ndocs += 1
            validate(schemas[name], d, f"{name}[{i}]", errs)
    rule("I-00", f"{ndocs} document hợp lệ theo $jsonSchema của {len(schemas)} collection", errs)

    # ---------- I-24 unique index
    errs = []
    for name, idxs in indexes.items():
        for ix in idxs:
            if not ix["options"].get("unique"):
                continue
            keys = list(ix["key"].keys())
            flt = ix["options"].get("partialFilterExpression")
            seen = {}
            for d in seed.get(name, []):
                if flt and not partial_match(d, flt):
                    continue
                combos = [()]
                for k in keys:
                    vals = set(map(repr, get_path(d, k)))
                    combos = [c + (v,) for c in combos for v in vals]
                for c in set(combos):
                    if c in seen and seen[c] is not d:
                        errs.append(f"{name} trùng unique {keys}: {c}")
                    seen[c] = d
    rule("I-24", "Không vi phạm unique index (kể cả partial/multikey)", errs)

    sp = seed["San_pham"]
    sp_by = {s["maSKU"]: s for s in sp}
    dm = {d["maDanhMuc"]: d for d in seed["Danh_muc"]}
    th = {t["maThuongHieu"]: t for t in seed["Thuong_hieu"]}
    dvt = {u["maDonVi"]: u for u in seed["Don_vi_tinh"]}
    lots = seed["Lo_hang"]
    lots_by = defaultdict(list)
    for l in lots:
        lots_by[l["maSKU"]].append(l)
    cfg = seed["Cau_hinh"][0]
    cutover_s = cfg["ngayKhoiTao"]
    cutover = datetime.fromisoformat(cutover_s).replace(tzinfo=VN).astimezone(timezone.utc)
    floor = Decimal(cfg["quyTacGiamGia"]["bienLaiGopToiThieuPhanTram"]) / 100
    cap = Decimal(cfg["quyTacGiamGia"]["tranGiamToiDaPhanTram"])
    users = {u["maNguoiDung"] for u in seed["Nguoi_dung"]}
    discrete = {k for k, u in dvt.items() if not u["choPhepSoLe"]}

    def is_int(x):
        return Decimal(x) == Decimal(x).to_integral_value()

    # ---------- I-01 khóa ngoại sản phẩm
    errs = []
    for s in sp:
        if s["maDanhMuc"] not in dm:
            errs.append(f"{s['maSKU']}: nhóm {s['maDanhMuc']} không tồn tại")
        elif not dm[s["maDanhMuc"]]["laDanhMucLa"]:
            errs.append(f"{s['maSKU']}: gắn vào nhóm không phải lá")
        if s["maThuongHieu"] and s["maThuongHieu"] not in th:
            errs.append(f"{s['maSKU']}: thương hiệu {s['maThuongHieu']} không tồn tại")
        if s["maDonVi"] not in dvt:
            errs.append(f"{s['maSKU']}: đơn vị {s['maDonVi']} không tồn tại")
        units = [c["maDonVi"] for c in s["donViQuyDoi"]]
        if len(set(units)) != len(units) or s["maDonVi"] in units:
            errs.append(f"{s['maSKU']}: đơn vị quy đổi trùng nhau/trùng đơn vị cơ bản")
        for c in s["donViQuyDoi"]:
            if c["maDonVi"] not in dvt:
                errs.append(f"{s['maSKU']}: đơn vị quy đổi {c['maDonVi']} không tồn tại")
            if s["maDonVi"] in discrete and not is_int(c["heSoQuyDoi"]):
                errs.append(f"{s['maSKU']}: hệ số quy đổi lẻ với đơn vị rời")
    rule("I-01", "Sản phẩm: nhóm lá, thương hiệu, đơn vị, đơn vị quy đổi hợp lệ", errs)

    # ---------- I-02 cây danh mục
    errs = []
    kids = defaultdict(list)
    for d in dm.values():
        if d["maDanhMucCha"]:
            kids[d["maDanhMucCha"]].append(d["maDanhMuc"])
            if d["maDanhMucCha"] not in dm:
                errs.append(f"{d['maDanhMuc']}: cha không tồn tại")
            elif d["capDo"] != dm[d["maDanhMucCha"]]["capDo"] + 1:
                errs.append(f"{d['maDanhMuc']}: capDo sai")
        elif d["capDo"] != 1:
            errs.append(f"{d['maDanhMuc']}: gốc phải capDo=1")
    for d in dm.values():
        if d["laDanhMucLa"] == bool(kids.get(d["maDanhMuc"])):
            errs.append(f"{d['maDanhMuc']}: laDanhMucLa không khớp số con")
        seen, cur = set(), d["maDanhMuc"]
        while cur:
            if cur in seen:
                errs.append(f"{d['maDanhMuc']}: vòng lặp")
                break
            seen.add(cur)
            cur = dm.get(cur, {}).get("maDanhMucCha")
    used = Counter(s["maDanhMuc"] for s in sp)
    warns = [f"Nhóm lá {c} chưa có sản phẩm" for c, d in dm.items() if d["laDanhMucLa"] and not used[c]]
    rule("I-02", "Cây nhóm hàng: không vòng lặp, capDo & cờ lá đúng", errs, warns)

    # ---------- I-03 mã vạch
    errs = []
    owner = {}
    for s in sp:
        codes = [("maVach", s["maVach"])] + [("maVachPhu", x) for x in s["maVachPhu"]] + [(f"quyDoi:{c['maDonVi']}", c["maVach"]) for c in s["donViQuyDoi"]]
        for kind, code in codes:
            if kind != "maVachPhu" and not ean13_ok(code):
                errs.append(f"{s['maSKU']}: {kind} {code} sai số kiểm tra EAN-13")
            if code in owner:
                errs.append(f"Mã vạch {code} dùng cho cả {owner[code]} và {s['maSKU']}")
            owner[code] = s["maSKU"]
        if (s["maDonVi"] == "KG") != (s["maPLU"] is not None):
            errs.append(f"{s['maSKU']}: maPLU chỉ dành cho hàng KG")
    rule("I-03", f"{len(owner)} mã vạch: đúng số kiểm tra EAN-13, duy nhất toàn hệ thống; PLU ⇔ hàng KG", errs)

    # ---------- I-04 giá & biên
    errs = []
    avg_cost = {t["maSKU"]: t["giaVonBinhQuan"] for t in seed["Ton_kho"]}
    for s in sp:
        p = Decimal(s["giaBan"])
        c = Decimal(max(s["giaVonThamKhao"], avg_cost.get(s["maSKU"]) or 0))
        if (p - c) / p < floor:
            errs.append(f"{s['maSKU']}: biên {(p - c) / p:.1%} < sàn {floor:.0%} (so với max(giá vốn TK, giá vốn BQ) = {c})")
        for q in s["donViQuyDoi"]:
            if Decimal(q["giaBan"]) > p * q["heSoQuyDoi"]:
                errs.append(f"{s['maSKU']}: giá {q['maDonVi']} cao hơn giá lẻ × hệ số")
            if (Decimal(q["giaBan"]) - c * q["heSoQuyDoi"]) / Decimal(q["giaBan"]) < floor:
                errs.append(f"{s['maSKU']}: giá {q['maDonVi']} vi phạm sàn biên")
    rule("I-04", f"Biên giá bán ≥ {floor:.0%} so với max(giá vốn tham khảo, giá vốn bình quân thực tế); giá đơn vị quy đổi ≤ giá lẻ × hệ số", errs)

    # ---------- I-05/I-06/I-09 tồn kho & lô
    tk = defaultdict(list)
    for t in seed["Ton_kho"]:
        tk[t["maSKU"]].append(t)
    ledger_sum = defaultdict(Decimal)
    for e in seed["The_kho"]:
        ledger_sum[e["maSKU"]] += e["soLuongThayDoi"]
    errs = []
    for s in sp:
        rows = tk.get(s["maSKU"], [])
        if len(rows) != 1:
            errs.append(f"{s['maSKU']}: có {len(rows)} dòng Ton_kho")
            continue
        t = rows[0]
        lot_sum = sum((l["soLuongTon"] for l in lots_by[s["maSKU"]]), Decimal(0))
        if t["soLuongTon"] != lot_sum:
            errs.append(f"{s['maSKU']}: Ton_kho {t['soLuongTon']} ≠ Σ lô {lot_sum}")
        if t["soLuongTon"] != ledger_sum[s["maSKU"]]:
            errs.append(f"{s['maSKU']}: Ton_kho {t['soLuongTon']} ≠ Σ sổ kho {ledger_sum[s['maSKU']]}")
        if lot_sum > 0:
            avg = rvnd(sum(l["soLuongTon"] * l["giaNhap"] for l in lots_by[s["maSKU"]]) / lot_sum)
            if t["giaVonBinhQuan"] != avg:
                errs.append(f"{s['maSKU']}: giá vốn BQ {t['giaVonBinhQuan']} ≠ {avg}")
        elif t["giaVonBinhQuan"] is not None:
            errs.append(f"{s['maSKU']}: chưa có tồn nhưng giá vốn BQ khác null")
        if s["maDonVi"] in discrete and not is_int(t["soLuongTon"]):
            errs.append(f"{s['maSKU']}: tồn lẻ với đơn vị rời")
    orphan = {t["maSKU"] for t in seed["Ton_kho"]} - set(sp_by)
    errs += [f"Ton_kho mồ côi {x}" for x in orphan]
    rule("I-05", "Ton_kho = Σ Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi (mỗi SKU đúng 1 dòng)", errs)
    rule("I-09", "Ton_kho.giaVonBinhQuan = Σ(tồn × giá nhập) / Σ tồn (null khi chưa có tồn)", [e for e in errs if "giá vốn" in e])

    errs = []
    pn_lines = defaultdict(list)
    for pn in seed["Phieu_nhap"]:
        for ln in pn["chiTiet"]:
            pn_lines[ln["maLoHang"]].append((pn, ln))
    for l in lots:
        s = sp_by.get(l["maSKU"])
        if not s:
            errs.append(f"{l['maLoHang']}: SKU không tồn tại")
            continue
        if not (0 <= l["soLuongTon"] <= l["soLuongNhap"]):
            errs.append(f"{l['maLoHang']}: tồn ngoài [0, soLuongNhap]")
        nhap_vn = l["ngayNhap"].astimezone(VN).date().isoformat()
        if l["ngaySanXuat"] and l["ngaySanXuat"] > nhap_vn:
            errs.append(f"{l['maLoHang']}: NSX {l['ngaySanXuat']} sau ngày nhập {nhap_vn}")
        if l["hanSuDung"] and l["ngaySanXuat"] and l["hanSuDung"] <= l["ngaySanXuat"]:
            errs.append(f"{l['maLoHang']}: HSD ≤ NSX")
        if l["hanSuDung"] and l["hanSuDung"] <= nhap_vn:
            errs.append(f"{l['maLoHang']}: HSD ≤ ngày nhập")
        if (l["hanSuDung"] is not None) != s["theoDoiHanSuDung"]:
            errs.append(f"{l['maLoHang']}: có/không HSD trái cấu hình SKU")
        if l["ngayNhap"] > cutover:
            errs.append(f"{l['maLoHang']}: ngày nhập sau mốc khởi tạo")
        if s["maDonVi"] in discrete and not (is_int(l["soLuongTon"]) and is_int(l["soLuongNhap"])):
            errs.append(f"{l['maLoHang']}: số lượng lẻ với đơn vị rời")
        refs = pn_lines.get(l["maLoHang"], [])
        if not refs or any(pn["maPhieuNhap"] != l["maChungTuNhap"] for pn, _ in refs[:1]):
            errs.append(f"{l['maLoHang']}: maChungTuNhap không khớp phiếu nhập")
        if sum((ln["soLuongQuyDoi"] for _, ln in refs), Decimal(0)) != l["soLuongNhap"]:
            errs.append(f"{l['maLoHang']}: Σ dòng phiếu nhập ≠ soLuongNhap")
        for pn, ln in refs:
            if ln["maSKU"] != l["maSKU"] or ln["hanSuDung"] != l["hanSuDung"] or ln["ngaySanXuat"] != l["ngaySanXuat"]:
                errs.append(f"{l['maLoHang']}: dòng phiếu nhập lệch SKU/NSX/HSD")
            if pn["maNhaCungCap"] != l["maNhaCungCap"]:
                errs.append(f"{l['maLoHang']}: NCC phiếu nhập ≠ NCC lô")
    rule("I-06", f"{len(lots)} lô: 0 ≤ tồn ≤ nhập; NSX ≤ ngày nhập < HSD; HSD ⇔ theo dõi HSD; khớp phiếu nhập", errs)

    # ---------- I-07 số học phiếu nhập
    errs = []
    for pn in seed["Phieu_nhap"]:
        tot = 0
        for ln in pn["chiTiet"]:
            if ln["soLuongQuyDoi"] != ln["soLuong"] * ln["heSoQuyDoi"]:
                errs.append(f"{pn['maPhieuNhap']} dòng {ln['dong']}: soLuongQuyDoi sai")
            if ln["thanhTien"] != rvnd(ln["soLuong"] * ln["donGia"]) - ln["giamGia"]:
                errs.append(f"{pn['maPhieuNhap']} dòng {ln['dong']}: thanhTien sai")
            tot += ln["thanhTien"]
        if [ln["dong"] for ln in pn["chiTiet"]] != list(range(1, len(pn["chiTiet"]) + 1)):
            errs.append(f"{pn['maPhieuNhap']}: số dòng không liên tục")
        if pn["tongTienHang"] != tot:
            errs.append(f"{pn['maPhieuNhap']}: tongTienHang sai")
        if pn["tongCong"] != pn["tongTienHang"] - pn["giamGiaPhieu"] + pn["chiPhiNhap"]:
            errs.append(f"{pn['maPhieuNhap']}: tongCong sai")
        if pn["loaiPhieu"] == "NHAP_MUA" and pn["daTra"] + pn["conNo"] != pn["tongCong"]:
            errs.append(f"{pn['maPhieuNhap']}: daTra + conNo ≠ tongCong")
        if pn["loaiPhieu"] == "TON_DAU_KY" and (pn["daTra"] or pn["conNo"] or pn["ghiNhanCongNo"]):
            errs.append(f"{pn['maPhieuNhap']}: tồn đầu kỳ không được phát sinh công nợ/thanh toán")
        if pn["nguoiTao"] not in users:
            errs.append(f"{pn['maPhieuNhap']}: người tạo không tồn tại")
    rule("I-07", f"{len(seed['Phieu_nhap'])} phiếu nhập: thành tiền, tổng, công nợ đúng số học", errs)

    # ---------- I-08 sổ kho
    errs = []
    docs = {pn["maPhieuNhap"] for pn in seed["Phieu_nhap"]}
    lot_sku = {l["maLoHang"]: l["maSKU"] for l in lots}
    run = defaultdict(Decimal)
    tts = [e["thuTu"] for e in seed["The_kho"]]
    if len(set(tts)) != len(tts):
        errs.append("thuTu trùng")
    for e in sorted(seed["The_kho"], key=lambda x: x["thuTu"]):
        run[e["maSKU"]] += e["soLuongThayDoi"]
        if run[e["maSKU"]] != e["tonSauGiaoDich"]:
            errs.append(f"thuTu {e['thuTu']}: tonSauGiaoDich {e['tonSauGiaoDich']} ≠ lũy kế {run[e['maSKU']]}")
        if e["soLuongThayDoi"] == 0:
            errs.append(f"thuTu {e['thuTu']}: soLuongThayDoi = 0")
        if e["maChungTu"].startswith("PN") and e["maChungTu"] not in docs:
            errs.append(f"thuTu {e['thuTu']}: chứng từ {e['maChungTu']} không tồn tại")
        if lot_sku.get(e["maLoHang"]) != e["maSKU"]:
            errs.append(f"thuTu {e['thuTu']}: lô không thuộc SKU")
        if e["giaTriThayDoi"] != rvnd(e["soLuongThayDoi"] * e["giaVonDonVi"]):
            errs.append(f"thuTu {e['thuTu']}: giaTriThayDoi sai")
        if e["nguoiThucHien"] not in users:
            errs.append(f"thuTu {e['thuTu']}: người thực hiện không tồn tại")
    rule("I-08", f"{len(seed['The_kho'])} bút toán sổ kho: lũy kế, chứng từ, lô, giá trị đúng", errs)

    # ---------- I-10 khuyến mại
    errs = []

    def descendants(c):
        out = {c}
        for k in kids.get(c, []):
            out |= descendants(k)
        return out

    gvbq = {t["maSKU"]: t["giaVonBinhQuan"] for t in seed["Ton_kho"]}
    for km in seed["Khuyen_mai"]:
        a = km["apDungCho"]
        for c in a["maDanhMuc"] + a["maDanhMucLoaiTru"]:
            if c not in dm:
                errs.append(f"{km['maKhuyenMai']}: nhóm {c} không tồn tại")
        for x in a["maSKU"]:
            if x not in sp_by:
                errs.append(f"{km['maKhuyenMai']}: SKU {x} không tồn tại")
        if km["hieuLucTu"] >= km["hieuLucDen"]:
            errs.append(f"{km['maKhuyenMai']}: hiệu lực đảo ngược")
        tu_vn, den_vn = km["hieuLucTu"].astimezone(VN), km["hieuLucDen"].astimezone(VN)
        if (tu_vn.hour, tu_vn.minute, tu_vn.second) != (0, 0, 0) or (den_vn.hour, den_vn.minute, den_vn.second, den_vn.microsecond) != (23, 59, 59, 999000):
            errs.append(f"{km['maKhuyenMai']}: hiệu lực không theo ranh giới ngày giờ VN")
        expect = "KET_THUC" if km["hieuLucDen"] < cutover else km["trangThai"]
        if km["trangThai"] != expect:
            errs.append(f"{km['maKhuyenMai']}: đã hết hạn nhưng trạng thái {km['trangThai']}")
        ud = km["uuDai"]
        if ud["phanTramGiam"] is not None and ud["phanTramGiam"] > cap:
            errs.append(f"{km['maKhuyenMai']}: giảm {ud['phanTramGiam']}% > trần {cap}%")
        scope = set()
        if a["loai"] == "DANH_MUC":
            for c in a["maDanhMuc"]:
                scope |= descendants(c) if a["baoGomDanhMucCon"] else {c}
            for c in a["maDanhMucLoaiTru"]:
                scope -= descendants(c)
            skus = [s for s in sp if s["maDanhMuc"] in scope]
        elif a["loai"] == "SAN_PHAM":
            skus = [sp_by[x] for x in a["maSKU"] if x in sp_by]
        else:
            skus = sp
        n = km["dieuKien"]["soLuongToiThieuMoiDong"] or Decimal(1)
        for s in skus:
            p = Decimal(s["giaBan"])
            cost = Decimal(max(s["giaVonThamKhao"], gvbq.get(s["maSKU"]) or 0))
            if ud["phanTramGiam"] is not None:
                worst = p * (1 - ud["phanTramGiam"] / 100)
            else:
                worst = p - Decimal(min(ud["soTienGiam"], p * n)) / n
            if worst <= 0 or (worst - cost) / worst < floor:
                errs.append(f"{km['maKhuyenMai']} × {s['maSKU']}: giá sau giảm {worst:.0f} vi phạm sàn biên (vốn {cost})")
    rule("I-10", f"{len(seed['Khuyen_mai'])} khuyến mại: tham chiếu đúng, hiệu lực theo ngày giờ VN, không phá sàn biên trên mọi SKU áp dụng", errs)

    # ---------- I-11 lịch sử giá
    errs = []
    open_price = defaultdict(list)
    for h in seed["Lich_su_gia"]:
        if h["hieuLucDen"] is None:
            open_price[(h["maSKU"], h["maDonVi"])].append(h["giaBan"])
    for s in sp:
        for dv, gia in [(s["maDonVi"], s["giaBan"])] + [(c["maDonVi"], c["giaBan"]) for c in s["donViQuyDoi"]]:
            got = open_price.get((s["maSKU"], dv), [])
            if got != [gia]:
                errs.append(f"{s['maSKU']}/{dv}: giá đang hiệu lực {got} ≠ {gia}")
    rule("I-11", "Mỗi SKU × đơn vị có đúng 1 giá đang hiệu lực và bằng giá hiện tại", errs)

    # ---------- I-12 sự kiện hết hàng
    errs = []
    ngung = cfg["tonKho"]["soNgayNgungBanTruocHSD"]
    stop = (date.fromisoformat(cutover_s) + timedelta(days=ngung)).isoformat()
    open_ev = {e["maSKU"] for e in seed["Su_kien_het_hang"] if e["ketThuc"] is None}
    expired = 0
    for s in sp:
        ls = lots_by[s["maSKU"]]
        sellable = Decimal(0)
        for l in ls:
            if l["hanSuDung"] and l["hanSuDung"] <= stop:
                expired += 1
                continue
            if l["trangThai"] == "HOAT_DONG":
                sellable += l["soLuongTon"]
        should = bool(ls) and sellable == 0
        if should != (s["maSKU"] in open_ev):
            errs.append(f"{s['maSKU']}: sự kiện hết hàng {'thiếu' if should else 'thừa'}")
    rule("I-12", f"Sự kiện hết hàng mở ⇔ SKU có lô nhưng không còn hàng bán được ({expired} lô hết hạn tại {cutover_s})", errs)

    # ---------- I-13 NCC–SKU
    errs = []
    ncc = {n["maNhaCungCap"] for n in seed["Nha_cung_cap"]}
    pairs = defaultdict(list)
    for l in lots:
        pairs[(l["maNhaCungCap"], l["maSKU"])].append(l)
        if l["maNhaCungCap"] and l["maNhaCungCap"] not in ncc:
            errs.append(f"{l['maLoHang']}: NCC không tồn tại")
    have = {(x["maNhaCungCap"], x["maSKU"]): x for x in seed["NCC_San_pham"]}
    for k, ls in pairs.items():
        if k not in have:
            errs.append(f"Thiếu NCC_San_pham {k}")
        elif have[k]["giaNhapGanNhat"] != max(ls, key=lambda x: x["ngayNhap"])["giaNhap"]:
            errs.append(f"{k}: giá nhập gần nhất sai")
    for k, x in have.items():
        if x["maNhaCungCap"] not in ncc or x["maSKU"] not in sp_by:
            errs.append(f"NCC_San_pham {k}: khóa ngoại sai")
    chinh = Counter(x["maSKU"] for x in seed["NCC_San_pham"] if x["laNhaCungCapChinh"])
    for code, ls in lots_by.items():
        if ls and chinh[code] != 1:
            errs.append(f"{code}: có {chinh[code]} NCC chính")
    rule("I-13", f"{len(have)} cặp NCC–SKU phủ đủ lô; đúng 1 NCC chính / SKU có hàng", errs)

    # ---------- I-14 bộ đếm
    errs = []
    bd = {b["_id"]: b["giaTri"] for b in seed["Bo_dem"]}
    checks = {
        "SP": max(int(s["maSKU"][2:]) for s in sp),
        "PN": max(int(p["maPhieuNhap"][2:]) for p in seed["Phieu_nhap"]),
        "NCC": max(int(n["maNhaCungCap"][3:]) for n in seed["Nha_cung_cap"]),
        "KM_CH001": max(int(k["maKhuyenMai"][-3:]) for k in seed["Khuyen_mai"]),
        "ND": max(int(u["maNguoiDung"][2:]) for u in seed["Nguoi_dung"]),
        "THE_KHO": max(e["thuTu"] for e in seed["The_kho"]),
    }
    for k, mx in checks.items():
        if bd.get(k, -1) < mx:
            errs.append(f"Bo_dem[{k}] = {bd.get(k)} < mã lớn nhất {mx}")
    rule("I-14", "Bộ đếm ≥ mã lớn nhất đang dùng (không sinh trùng mã)", errs)

    # ---------- I-15 không còn WinMart/VinMart
    pat = re.compile(r"(?i)(vin|win)\s?mart|leader\s+price")
    errs = [f"seed/{p.name}: {len(pat.findall(p.read_text(encoding='utf-8')))} lần"
            for p in (DB / "seed").glob("*.json") if pat.search(p.read_text(encoding="utf-8"))]
    rule("I-15", "Không còn chuỗi 'WinMart'/'VinMart'/'Leader Price' trong toàn bộ dữ liệu", errs)

    # ---------- I-16 hạn chế tuổi
    errs = [f"{s['maSKU']}: hanCheDoTuoi không khớp nhóm Bia" for s in sp if (s["hanCheDoTuoi"] == 18) != (s["maDanhMuc"] == "DM_BIA")]
    rule("I-16", "hanCheDoTuoi = 18 ⇔ sản phẩm thuộc nhóm Bia", errs)

    # ---------- I-17 tên duy nhất
    norm = Counter(re.sub(r"\s+", " ", s["tenSanPham"].strip().lower()) for s in sp)
    rule("I-17", "Tên sản phẩm không trùng (không phân biệt hoa/thường)", [f"Trùng tên: {n}" for n, c in norm.items() if c > 1])

    # ---------- I-18 ngày hợp lệ
    errs = []

    def walk_dates(v, path):
        if isinstance(v, dict):
            for k, x in v.items():
                walk_dates(x, f"{path}.{k}")
        elif isinstance(v, list):
            for i, x in enumerate(v):
                walk_dates(x, f"{path}[{i}]")
        elif isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            try:
                date.fromisoformat(v)
            except ValueError:
                errs.append(f"{path}: ngày không tồn tại {v}")

    for name, docs in seed.items():
        for i, d in enumerate(docs):
            walk_dates(d, f"{name}[{i}]")
    rule("I-18", "Mọi chuỗi ngày YYYY-MM-DD là ngày có thật trên lịch", errs)

    # ---------- I-19..I-23 hệ thống
    errs = []
    roles = {r["maVaiTro"] for r in seed["Vai_tro"]}
    errs += [f"{u['maNguoiDung']}: vai trò không tồn tại" for u in seed["Nguoi_dung"] if u["maVaiTro"] not in roles]
    errs += [f"{u['maNguoiDung']}: chưa kích hoạt nhưng có mật khẩu" for u in seed["Nguoi_dung"] if u["trangThai"] == "CHO_KICH_HOAT" and u["matKhauHash"]]
    errs += [f"Lich_su_gia: người thực hiện {h['nguoiThucHien']} không tồn tại" for h in seed["Lich_su_gia"] if h["nguoiThucHien"] not in users]
    errs += [f"{k['maKhuyenMai']}: người tạo không tồn tại" for k in seed["Khuyen_mai"] if k["nguoiTao"] not in users]
    rule("I-19", "Người dùng có vai trò hợp lệ; mọi nguoiTao/nguoiThucHien tồn tại", errs)
    stores = {c["maCuaHang"] for c in seed["Cua_hang"]}
    errs = []
    for name in ["Ton_kho", "Lo_hang", "The_kho", "Phieu_nhap", "Su_kien_het_hang", "Cau_hinh"]:
        errs += [f"{name}: cửa hàng {d['maCuaHang']} không tồn tại" for d in seed[name] if d["maCuaHang"] not in stores]
    if len(seed["Cau_hinh"]) != len(stores):
        errs.append("Mỗi cửa hàng phải có đúng 1 Cau_hinh")
    for c in seed["Cua_hang"]:
        if c["hoatDong24h"] != (c["gioMoCua"] is None and c["gioDongCua"] is None):
            errs.append(f"{c['maCuaHang']}: hoatDong24h mâu thuẫn với giờ mở/đóng cửa")
    for c in seed["Cau_hinh"]:
        th_ = c["thue"]
        hkd_fields = (th_["nhomNganhNghe"], th_["tyLeGTGTTrenDoanhThuPhanTram"], th_["tyLeTNCNTrenDoanhThuPhanTram"])
        if (th_["phuongPhapKeKhai"] == "HO_KINH_DOANH") != all(x is not None for x in hkd_fields):
            errs.append(f"{c['maCuaHang']}: tỷ lệ thuế trên doanh thu phải có ⇔ kê khai HO_KINH_DOANH")
    rule("I-20", "Chứng từ thuộc cửa hàng tồn tại; 1 cấu hình/cửa hàng; giờ mở cửa & thuế hộ kinh doanh nhất quán", errs)
    errs = [f"{t['maThuongHieu']}: cờ nhãn riêng sai" for t in seed["Thuong_hieu"] if t["laNhanHangRieng"] != t["maThuongHieu"].startswith("TH_RSMART")]
    brand_used = Counter(s["maThuongHieu"] for s in sp)
    warns = [f"Thương hiệu {b} không có sản phẩm" for b in th if not brand_used[b]]
    rule("I-21", "Thương hiệu: cờ nhãn riêng RSMart đúng; không có thương hiệu mồ côi", errs, warns)
    errs = [f"{s['maSKU']}: dễ hỏng nhưng không theo dõi HSD" for s in sp if s["deHong"] and not s["theoDoiHanSuDung"]]
    rule("I-22", "Hàng dễ hỏng bắt buộc theo dõi HSD", errs)
    errs = [f"{s['maSKU']}: hàng đông lạnh/mát nhưng không dễ hỏng" for s in sp
            if s["dieuKienBaoQuan"] == "MAT" and not s["deHong"]]
    rule("I-23", "Hàng bảo quản mát phải là hàng dễ hỏng", errs)

    # ---------- I-25 quy tắc có điều kiện của chứng từ (DMC Phase 3 · áp ở Phase 4). $jsonSchema của MongoDB
    # không diễn đạt được "null chỉ khi trạng thái X" → backend cưỡng chế lúc ghi, ở đây kiểm trên dữ liệu.
    errs = []
    for pn in seed["Phieu_nhap"]:
        m = pn["maPhieuNhap"]
        for ln in pn["chiTiet"]:
            if (ln["maLoHang"] is None) != (pn["trangThai"] != "HOAN_THANH"):
                errs.append(f"{m} dòng {ln['dong']}: maLoHang phải có khi HOAN_THANH và null khi chưa nhập kho (DMC-10)")
        if pn["loaiPhieu"] == "KIEM_KE_THUA":
            if pn["maNhaCungCap"] is not None or pn["maPhieuKiemKho"] is None:
                errs.append(f"{m}: KIEM_KE_THUA không có NCC và phải trỏ về phiếu kiểm kho (DMC-02)")
            if pn["daTra"] or pn["conNo"] or pn["ghiNhanCongNo"] or pn["giamGiaPhieu"] or pn["chiPhiNhap"]:
                errs.append(f"{m}: KIEM_KE_THUA không phát sinh tiền, công nợ, giảm giá, chi phí")
        elif pn["maPhieuKiemKho"] is not None:
            errs.append(f"{m}: chỉ phiếu KIEM_KE_THUA mới có maPhieuKiemKho")
    pn_by = {pn["maPhieuNhap"]: pn for pn in seed["Phieu_nhap"]}
    lot_by = {l["maLoHang"]: l for l in lots}
    for kk in seed.get("Phieu_kiem_kho", []):
        m = kk["maPhieuKiemKho"]
        for ln in kk["chiTiet"]:
            counted = ln["tonThucTe"] is not None
            if not counted and kk["trangThai"] == "DA_CAN_BANG":
                errs.append(f"{m} lô {ln['maLoHang']}: phiếu đã cân bằng phải có số đếm mọi dòng (DMC-01)")
            if (ln["chenhLech"] is None) == counted or (ln["giaTriChenhLech"] is None) == counted:
                errs.append(f"{m} lô {ln['maLoHang']}: chenhLech/giaTriChenhLech null ⇔ chưa đếm")
            if counted and ln["chenhLech"] != ln["tonThucTe"] - ln["tonHeThong"]:
                errs.append(f"{m} lô {ln['maLoHang']}: chenhLech sai")
            if ln["maLoHangThua"] is not None:
                extra = lot_by.get(ln["maLoHangThua"])
                if kk["trangThai"] != "DA_CAN_BANG" or extra is None or extra["maChungTuNhap"] != kk["maPhieuNhapThua"]:
                    errs.append(f"{m} lô {ln['maLoHang']}: lô kiểm kê thừa phải được tạo bởi maPhieuNhapThua khi cân bằng (DMC-02)")
        if kk["maPhieuNhapThua"] is not None:
            p2 = pn_by.get(kk["maPhieuNhapThua"])
            if p2 is None or p2["loaiPhieu"] != "KIEM_KE_THUA" or p2["maPhieuKiemKho"] != m:
                errs.append(f"{m}: maPhieuNhapThua phải là phiếu KIEM_KE_THUA trỏ ngược về phiếu này")
    km_type = {k["maKhuyenMai"]: k["hinhThuc"] for k in seed["Khuyen_mai"]}
    for hd in seed.get("Hoa_don", []):
        for ln in hd["chiTiet"]:
            gift = any(km_type.get(x["maKhuyenMai"]) == "MUA_HANG_TANG_HANG" for x in ln["khuyenMai"])
            if ln["laHangTang"] and not gift:
                errs.append(f"{hd['maHoaDon']} dòng {ln['dong']}: laHangTang nhưng không có KM tặng hàng (DMC-11)")
    for pq in seed.get("So_quy", []):
        if pq["nhomThuChi"] == "CHENH_LECH_KET_CA" and not str(pq.get("maChungTuLienQuan") or "").startswith("CA"):
            errs.append(f"{pq['maPhieu']}: chênh lệch kết ca phải gắn mã ca (DMC-12)")
    rule("I-25", "Quy tắc có điều kiện: phiếu tạm được để trống số đếm / mã lô; phiếu nhập kiểm kê thừa; hàng tặng; chênh lệch kết ca", errs)

    # ---------- in kết quả
    results.sort(key=lambda r: r[0])
    total_err = sum(len(r[2]) for r in results)
    lines = ["| Mã | Bất biến | Kết quả |", "|---|---|---|"]
    for rid, desc, e, w in results:
        status = "✅ Đạt" if not e else f"❌ {len(e)} lỗi"
        if w:
            status += f" · ⚠️ {len(w)} cảnh báo"
        lines.append(f"| {rid} | {desc} | {status} |")
        print(f"[{'PASS' if not e else 'FAIL'}] {rid} {desc}" + (f"  ({len(w)} cảnh báo)" if w else ""))
        for x in e[:10]:
            print(f"        ✗ {x}")
        for x in w[:5]:
            print(f"        ⚠ {x}")
    table = "\n".join(lines)
    if os.environ.get("CHECK_SEED_NO_WRITE") == "1":
        # Máy chủ (init_db.sh với SKIP_BUILD_SEED=1): chỉ kiểm, không ghi báo cáo / DATA_MODEL.md vào mã nguồn
        print(f"\nTổng: {total_err} lỗi")
        return 0 if total_err == 0 else 1
    (DB / "reports").mkdir(exist_ok=True)
    (DB / "reports" / "CHECK_REPORT.md").write_text(
        f"# CHECK_REPORT — kiểm chứng seed (tự sinh bởi check_seed.py)\n\nTổng lỗi: **{total_err}**\n\n{table}\n", encoding="utf-8")
    if DATA_MODEL_MD.exists():
        text = DATA_MODEL_MD.read_text(encoding="utf-8")
        text = re.sub(r"(<!-- BEGIN:CHECK_SEED -->)(.*?)(<!-- END:CHECK_SEED -->)",
                      lambda m: f"{m.group(1)}\n{table}\n{m.group(3)}", text, flags=re.S)
        DATA_MODEL_MD.write_text(text, encoding="utf-8")
    print(f"\nTổng: {total_err} lỗi")
    return 0 if total_err == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
