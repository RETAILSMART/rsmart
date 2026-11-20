"""Bộ hóa đơn MẪU 35 ngày (ai/tests/fixtures/rsmart_hoa_don_mau.json.gz, sinh qua API POS — frontend/src/test/aiHoaDonMau.ts).

Chỉ dùng cho test và cho bước kiểm "mô hình có chuyển được sang hóa đơn" khi huấn luyện. KHÔNG phải số thật, không
nạp vào DB, không đưa vào đầu ra AI (CLAUDE.md §0.8).
"""

from __future__ import annotations

import copy
import gzip
import json
from datetime import date
from pathlib import Path
from typing import Any, Dict

import rsmart_data
from rsmart_data import RsmartSnapshot

FIXTURE = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "rsmart_hoa_don_mau.json.gz"
SAMPLE_EVAL_DATE = date(2026, 12, 7)  # dữ liệu mẫu tới 06/12/2026


def raw_collections() -> Dict[str, Any]:
    return json.loads(gzip.open(FIXTURE).read())["collections"]


def sample_snapshot() -> RsmartSnapshot:
    """database/seed với các collection kịch bản POS thay (và hóa đơn, phiếu trả) — đi qua projection của bộ đọc."""
    seed = rsmart_data.load_snapshot("seed")
    cols = copy.deepcopy(seed.collections)
    for name, docs in raw_collections().items():
        cols[name] = [rsmart_data._project(d, rsmart_data.COLLECTIONS.get(name)) for d in docs]
    return RsmartSnapshot("SEED", "2026-12-06T19:00:00.000Z", "hoa_don_mau", cols)
