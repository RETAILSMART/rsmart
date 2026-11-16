# ai/legacy — pipeline Favorita (Ecuador), KHÔNG dùng cho RSMart

Tách khỏi `ai/src/` ngày 16/11/2026 (CLAUDE.md F-15) để code production không lẫn với code thử nghiệm cũ.

- Dữ liệu: Corporación Favorita (Ecuador, cấp cửa hàng × nhóm hàng) trong `ai/data/raw/` và `ai/data/processed/favorita/`.
- Model: `ai/models/lgb_store1_family_7d.joblib` — **không bao giờ ghi đè** (CLAUDE.md INV-12).
- Chạy lại (chỉ để tham khảo): `ai/.venv/bin/python ai/legacy/train.py --store 1`
- Test: `ai/.venv/bin/python -m unittest discover -s ai/legacy -p 'test_*.py'`

Code RSMart đang dùng: `ai/src/retailsmart_*.py` (AI-01) và các module `inventory/`, `pricing/`, `replenishment/`,
`promotion_analytics/` — đọc DB `rsmart` qua `ai/src/rsmart_data.py`.
