"""Cấu hình AI theo nhóm hàng cấp 1 của `Danh_muc` thật (DB rsmart) — dùng chung cho AI-02/AI-03/AI-04 (sửa F-02).

Quy tắc (CLAUDE.md §11.3, §19): ưu tiên dữ liệu ĐO ĐƯỢC (lô, phiếu nhập, NCC–SP) → cấu hình theo nhóm → mặc định.
Mọi khóa ở đây phải là mã nhóm cấp 1 có trong `Danh_muc` (test `test_ai_rsmart_data` kiểm). Nhóm lá tra theo nhóm cha.

Mọi giá trị là POC heuristic, CHƯA kiểm chứng trên dữ liệu thật:
- LEAD_TIME_DAYS / SAFETY_BUFFER_DAYS: chuyển từ cấu hình cũ (mã nhóm hệ thống cũ, F-02) sang nhóm rsmart tương ứng;
  chỉ dùng khi NCC_San_pham không có lead time cho cặp NCC × SKU.
- SHELF_LIFE_DAYS_AT_RECEIPT: chỉ dùng khi KHÔNG có lô nào đo được (cả SKU, nhóm lá lẫn nhóm cấp 1); giá trị lấy từ
  median HSD còn lại khi nhận của lô seed 12/11/2026 (hàng dễ hỏng) — xem catalog_facts.shelf_life_table.
"""

from __future__ import annotations

from typing import Dict

LEAD_TIME_DAYS: Dict[str, int] = {
    "DM_BANH_KEO": 3,
    "DM_CHAM_SOC_CA_NHAN": 5,
    "DM_DO_UONG": 2,
    "DM_GIA_DUNG": 5,
    "DM_GIA_VI": 3,
    "DM_HOA_PHAM": 4,
    "DM_ME_BE": 3,
    "DM_RAU_CU_TRAI_CAY": 1,
    "DM_SUA": 2,
    "DM_THIT_HAI_SAN": 1,
    "DM_THUC_PHAM_CHE_BIEN": 2,
    "DM_THUC_PHAM_KHO": 3,
    "DM_VAN_PHONG_PHAM": 5,
}
DEFAULT_LEAD_TIME_DAYS = 3

SAFETY_BUFFER_DAYS: Dict[str, float] = {
    "DM_BANH_KEO": 1.5,
    "DM_CHAM_SOC_CA_NHAN": 3.0,
    "DM_DO_UONG": 1.5,
    "DM_GIA_DUNG": 3.0,
    "DM_GIA_VI": 2.0,
    "DM_HOA_PHAM": 2.5,
    "DM_ME_BE": 2.0,
    "DM_RAU_CU_TRAI_CAY": 0.5,
    "DM_SUA": 1.0,
    "DM_THIT_HAI_SAN": 0.5,
    "DM_THUC_PHAM_CHE_BIEN": 1.0,
    "DM_THUC_PHAM_KHO": 2.0,
    "DM_VAN_PHONG_PHAM": 3.0,
}
DEFAULT_SAFETY_BUFFER_DAYS = 1.5

# Hàng dễ hỏng (deHong) — chốt chặn cuối khi không có lô nào để đo.
SHELF_LIFE_DAYS_AT_RECEIPT: Dict[str, int] = {
    "DM_BANH_KEO": 5,             # bánh mì / bánh tươi
    "DM_GIA_VI": 30,
    "DM_RAU_CU_TRAI_CAY": 6,
    "DM_SUA": 7,                  # sữa tươi thanh trùng, sữa chua
    "DM_THIT_HAI_SAN": 5,
    "DM_THUC_PHAM_CHE_BIEN": 3,   # món chế biến sẵn
    "DM_THUC_PHAM_KHO": 30,
}
DEFAULT_SHELF_LIFE_DAYS = 180     # chỉ cho hàng KHÔNG dễ hỏng; hàng dễ hỏng rơi xuống đây là lỗi (test F-02)
