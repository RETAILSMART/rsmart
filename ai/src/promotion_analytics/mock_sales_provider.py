"""Controlled Simulation Provider for AI-05 Promotion Analytics.

Generates deterministic sales transactions respecting:
- Virtual historical inventory with valid import/expiry dates.
- FEFO depletion, strictly no selling expired goods or overselling.
- Promotional conditions (minimum quantity, maximum line discount, non-stacking).
- Explicit provenance tagging: MO_PHONG_KIEM_THU_AI05.
"""

import hashlib
import random
from datetime import date, timedelta
from typing import Dict, List, Optional, Set, Tuple

import promotion_analytics.config as cfg
from promotion_analytics.schemas import (
    InvoiceHeader,
    SalesLineItem,
    VirtualBatch,
)


class VirtualHistoricalInventory:
    """Manages virtual stock batches for historical date simulation."""

    def __init__(self, seed: int = cfg.SIMULATION_RANDOM_SEED):
        self.seed = seed
        self.batches_by_sku: Dict[str, List[VirtualBatch]] = {}

    def seed_inventory_for_sku(
        self,
        sku_id: str,
        start_date: date,
        base_stock: float = 200.0,
        unit_cost: float = 20000.0,
        shelf_life_days: int = 180,
    ):
        """Seed initial batches ensuring import_date <= start_date and valid expiry."""
        if sku_id in self.batches_by_sku:
            return

        # Deterministic batch creation
        h = int(hashlib.sha256(f"{self.seed}_{sku_id}_inv".encode()).hexdigest(), 16)
        import_lag_1 = (h % 15) + 5
        import_lag_2 = (h % 30) + 20

        batch_1_import = start_date - timedelta(days=import_lag_2)
        batch_1_expiry = batch_1_import + timedelta(days=shelf_life_days)
        qty_1 = base_stock * 0.6

        batch_2_import = start_date - timedelta(days=import_lag_1)
        batch_2_expiry = batch_2_import + timedelta(days=shelf_life_days)
        qty_2 = base_stock * 0.4

        b1 = VirtualBatch(
            batch_id=f"VLT_{sku_id}_01",
            sku_id=sku_id,
            import_date=batch_1_import,
            expiry_date=batch_1_expiry,
            initial_quantity=qty_1,
            current_quantity=qty_1,
            unit_cost=unit_cost,
        )
        b2 = VirtualBatch(
            batch_id=f"VLT_{sku_id}_02",
            sku_id=sku_id,
            import_date=batch_2_import,
            expiry_date=batch_2_expiry,
            initial_quantity=qty_2,
            current_quantity=qty_2,
            unit_cost=unit_cost,
        )

        self.batches_by_sku[sku_id] = [b1, b2]

    def add_custom_batch(self, batch: VirtualBatch):
        """Add a specific virtual batch for targeted testing (e.g. AI-03 clearance)."""
        if batch.sku_id not in self.batches_by_sku:
            self.batches_by_sku[batch.sku_id] = []
        self.batches_by_sku[batch.sku_id].append(batch)

    def get_available_stock_at_date(self, sku_id: str, query_date: date) -> float:
        """Sum available, unexpired stock with import_date <= query_date."""
        batches = self.batches_by_sku.get(sku_id, [])
        total = 0.0
        for b in batches:
            if b.import_date <= query_date and (b.expiry_date is None or query_date < b.expiry_date):
                total += max(0.0, b.current_quantity)
        return total

    def deplete_fefo(
        self,
        sku_id: str,
        query_date: date,
        requested_qty: float,
        allow_decimals: bool = False,
    ) -> Tuple[float, Optional[str], float]:
        """Deplete stock using FEFO. Returns (qty_fulfilled, primary_batch_id, unit_cost)."""
        batches = self.batches_by_sku.get(sku_id, [])
        # Filter valid batches
        valid_batches = [
            b for b in batches
            if b.import_date <= query_date
            and b.current_quantity > 0.0
            and (b.expiry_date is None or query_date < b.expiry_date)
        ]
        if not valid_batches:
            return 0.0, None, 0.0

        # Sort by expiry_date ascending (FEFO)
        valid_batches.sort(key=lambda b: (b.expiry_date or date(2099, 12, 31), b.import_date))

        remaining = requested_qty if allow_decimals else float(int(requested_qty))
        fulfilled = 0.0
        primary_batch = valid_batches[0].batch_id
        primary_cost = valid_batches[0].unit_cost

        for b in valid_batches:
            if remaining <= 0:
                break
            can_take = min(b.current_quantity, remaining)
            if not allow_decimals:
                can_take = float(int(can_take))
                b.current_quantity -= can_take
                b.current_quantity = float(round(b.current_quantity, 0))
            else:
                can_take = round(can_take, 2)
                b.current_quantity -= can_take
                b.current_quantity = round(b.current_quantity, 2)
            fulfilled += can_take
            remaining -= can_take

        if not allow_decimals:
            return float(int(fulfilled)), primary_batch, primary_cost
        return round(fulfilled, 2), primary_batch, primary_cost


class MockSalesHistoryProvider:
    """Deterministic simulation of daily sales transactions for AI-05 evaluation."""

    def __init__(self, seed: int = cfg.SIMULATION_RANDOM_SEED):
        self.seed = seed
        self.rng = random.Random(seed)

    def _get_base_sku_demand(self, sku_id: str, query_date: date) -> float:
        """Deterministic daily base demand for a SKU with weekend multipliers."""
        h = int(hashlib.sha256(f"{self.seed}_{sku_id}_{query_date.isoformat()}".encode()).hexdigest(), 16)
        base = 8.0 + (h % 15)  # 8.0 to 22.0 units per day

        # Day of week variation
        dow = query_date.weekday()
        if dow == 4:     # Friday
            base *= 1.2
        elif dow == 5:   # Saturday
            base *= 1.4
        elif dow == 6:   # Sunday
            base *= 1.3

        return round(base, 1)

    def generate_promotion_transactions(
        self,
        promo: Dict,
        target_skus: List[str],
        products_map: Dict[str, Dict],
        before_days: int = cfg.DEFAULT_BEFORE_DAYS,
        after_days: int = cfg.DEFAULT_AFTER_DAYS,
        custom_inventory: Optional[VirtualHistoricalInventory] = None,
        deliberate_scenario: Optional[str] = None,
    ) -> Tuple[List[InvoiceHeader], List[SalesLineItem], VirtualHistoricalInventory]:
        """Generate transactions for Before, During, and After windows of a promotion."""
        start_date = promo["ngayBatDau"]
        end_date = promo["ngayKetThuc"]
        if isinstance(start_date, str):
            start_date = date.fromisoformat(start_date[:10])
        if isinstance(end_date, str):
            end_date = date.fromisoformat(end_date[:10])

        promo_id = promo.get("maKhuyenMai", "KM_UNKNOWN")
        promo_type = promo.get("loaiKhuyenMai", "GIAM_PHAN_TRAM_THEO_DONG_HANG")
        pct_discount = float(promo.get("phanTramGiam") or 0.0) / 100.0
        fixed_discount = float(promo.get("soTienGiamCoDinh") or 0.0)
        max_discount_per_line = float(promo.get("giamToiDaMoiDong") or 99999999.0)
        min_qty_per_line = float(promo.get("soLuongToiThieuMoiDong") or 1.0)

        # Time windows
        eval_start_date = start_date - timedelta(days=before_days)
        eval_end_date = end_date + timedelta(days=after_days)
        total_eval_days = (eval_end_date - eval_start_date).days + 1

        # Inventory setup
        inv = custom_inventory or VirtualHistoricalInventory(seed=self.seed)
        for sku in target_skus:
            sp = products_map.get(sku, {})
            cost = float(sp.get("giaVonThamKhao") or 15000.0)
            inv.seed_inventory_for_sku(sku, eval_start_date, base_stock=600.0, unit_cost=cost)

        invoices: List[InvoiceHeader] = []
        all_lines: List[SalesLineItem] = []
        inv_counter = 1
        line_counter = 1

        # Determine response uplift multiplier based on promotion appeal & deliberate scenarios
        uplift_multiplier = 1.0
        if deliberate_scenario == "HIGH_SUCCESS":
            uplift_multiplier = 1.28
        elif deliberate_scenario == "MARGIN_DILUTION":
            uplift_multiplier = 1.18
        elif deliberate_scenario == "INEFFECTIVE":
            uplift_multiplier = 1.02
        elif deliberate_scenario == "ZERO_SALES":
            uplift_multiplier = 0.0
        elif deliberate_scenario == "DEEP_DISCOUNT_VIOLATION":
            uplift_multiplier = 1.35
            pct_discount = 0.35  # Deliberately violate 30% cap
        else:
            # Deterministic appeal
            h_appeal = int(hashlib.sha256(f"{self.seed}_{promo_id}_appeal".encode()).hexdigest(), 16) % 100
            if h_appeal > 65:
                uplift_multiplier = 1.25
            elif h_appeal > 30:
                uplift_multiplier = 1.16
            else:
                uplift_multiplier = 1.06

        for day_idx in range(total_eval_days):
            current_d = eval_start_date + timedelta(days=day_idx)
            is_during = start_date <= current_d <= end_date
            is_after = current_d > end_date

            # In deliberate scenario ZERO_BASELINE, Before has zero sales
            if deliberate_scenario == "ZERO_BASELINE" and current_d < start_date:
                continue

            # In deliberate scenario INSUFFICIENT_DATA, skip certain days to create missing observations
            if deliberate_scenario == "MISSING_DAYS" and day_idx % 3 == 0:
                continue

            daily_lines: List[SalesLineItem] = []

            for sku in target_skus:
                sp = products_map.get(sku, {})
                orig_price = float(sp.get("giaBanHienTai") or sp.get("giaNiemYet") or 20000.0)
                unit_cost = float(sp.get("giaVonThamKhao") or (orig_price * 0.7))

                uom_code = sp.get("maDonVi")
                allow_decimals = bool(sp.get("choPhepSoLe", False)) or (uom_code in cfg.DECIMAL_UOM_CODES)

                raw_demand = self._get_base_sku_demand(sku, current_d)

                if is_during:
                    raw_demand *= uplift_multiplier
                elif is_after and deliberate_scenario == "POST_PROMO_DIP":
                    # Post-promotion dip: 30% drop due to customer stockpiling
                    raw_demand *= 0.70

                if not allow_decimals:
                    raw_demand = float(round(raw_demand))

                # Deplete virtual inventory using FEFO
                fulfilled_qty, batch_id, b_cost = inv.deplete_fefo(
                    sku, current_d, raw_demand, allow_decimals=allow_decimals
                )
                if not allow_decimals:
                    fulfilled_qty = float(round(fulfilled_qty))
                else:
                    fulfilled_qty = round(fulfilled_qty, 2)

                if fulfilled_qty <= 0.0:
                    continue

                cogs_effective = b_cost if b_cost > 0 else unit_cost

                # Calculate discount
                is_promo_applied = False
                discount_unit = 0.0
                violation_flags = []

                if is_during and fulfilled_qty >= min_qty_per_line:
                    is_promo_applied = True
                    if pct_discount > 0:
                        discount_unit = orig_price * pct_discount
                    elif fixed_discount > 0:
                        discount_unit = fixed_discount

                    # Cap discount on line level
                    total_potential_disc = discount_unit * fulfilled_qty
                    if total_potential_disc > max_discount_per_line:
                        discount_unit = max_discount_per_line / fulfilled_qty

                    # Check per-line financial guardrails
                    if orig_price > 0 and (discount_unit / orig_price) > cfg.MAX_DISCOUNT_RATE + 1e-6:
                        violation_flags.append("LINE_DISCOUNT_EXCEEDS_30PCT")

                actual_price = max(0.0, orig_price - discount_unit)
                total_rev = round(actual_price * fulfilled_qty, 2)
                total_cogs = round(cogs_effective * fulfilled_qty, 2)
                line_discount_cost = round(discount_unit * fulfilled_qty, 2)

                line_margin = ((actual_price - cogs_effective) / actual_price) if actual_price > 0 else -1.0
                if actual_price > 0 and line_margin < cfg.MIN_GROSS_MARGIN - 1e-6:
                    violation_flags.append("LINE_MARGIN_BELOW_5PCT")

                line_item = SalesLineItem(
                    line_id=f"L_{line_counter:07d}",
                    invoice_id=f"HD_{inv_counter:07d}",
                    sale_date=current_d,
                    sku_id=sku,
                    batch_id=batch_id,
                    quantity=round(fulfilled_qty, 2),
                    original_unit_price=orig_price,
                    discount_unit_amount=round(discount_unit, 2),
                    actual_unit_price=round(actual_price, 2),
                    unit_cost=cogs_effective,
                    total_revenue=total_rev,
                    total_cogs=total_cogs,
                    line_discount_cost=line_discount_cost,
                    is_promo_applied=is_promo_applied,
                    line_margin_pct=round(line_margin * 100.0, 2),
                    violation_flags=violation_flags,
                )
                line_counter += 1
                daily_lines.append(line_item)
                all_lines.append(line_item)

            if daily_lines:
                inv_total_rev = sum(l.total_revenue for l in daily_lines)
                inv_total_disc = sum(l.line_discount_cost for l in daily_lines)
                inv_total_cogs = sum(l.total_cogs for l in daily_lines)
                inv_total_items = sum(l.quantity for l in daily_lines)

                header = InvoiceHeader(
                    invoice_id=f"HD_{inv_counter:07d}",
                    sale_date=current_d,
                    total_items=round(inv_total_items, 2),
                    total_revenue=round(inv_total_rev, 2),
                    total_discount=round(inv_total_disc, 2),
                    total_cogs=round(inv_total_cogs, 2),
                    gross_profit=round(inv_total_rev - inv_total_cogs, 2),
                    line_count=len(daily_lines),
                    lines=daily_lines,
                )
                invoices.append(header)
                inv_counter += 1

        return invoices, all_lines, inv

    def generate_ai03_sp201_clearance_scenario(
        self,
    ) -> Tuple[List[InvoiceHeader], List[SalesLineItem], VirtualHistoricalInventory]:
        """Generate dedicated hypothetical clearance scenario for SP_201 & LH202610_0795."""
        inv = VirtualHistoricalInventory(seed=self.seed)
        # Prior batch supplying the 14-day Before window
        prior_batch = VirtualBatch(
            batch_id="LH202610_PRIOR",
            sku_id="SP_201",
            import_date=date(2026, 10, 1),
            expiry_date=date(2026, 10, 29),
            initial_quantity=300.0,
            current_quantity=300.0,
            unit_cost=20000.0,
        )
        # Targeted near-expiry batch from AI-03 (49 units available starting t0 = 2026-10-30)
        sp201_batch = VirtualBatch(
            batch_id="LH202610_0795",
            sku_id="SP_201",
            import_date=date(2026, 10, 30),
            expiry_date=date(2026, 11, 2),
            initial_quantity=49.0,
            current_quantity=49.0,
            unit_cost=20000.0,
        )
        inv.add_custom_batch(prior_batch)
        inv.add_custom_batch(sp201_batch)

        products_map = {
            "SP_201": {
                "maSKU": "SP_201",
                "tenSanPham": "Sữa chua uống Probi 65ml (Lốc 5 chai)",
                "maDonVi": "LOC",
                "tenDonVi": "Lốc",
                "choPhepSoLe": False,
                "giaBanHienTai": 28000.0,
                "giaVonThamKhao": 20000.0,
            }
        }

        # Proposed AI-03 promo: fixed discount 3,000 VND -> price 25,000 VND, no per-line cap
        promo = {
            "maKhuyenMai": "AI03_CLEARANCE_SP201",
            "tenKhuyenMai": "Giải phóng cận hạn SP_201 (AI-03)",
            "loaiKhuyenMai": "GIAM_SO_TIEN_CO_DINH",
            "phanTramGiam": 0.0,
            "soTienGiamCoDinh": 3000.0,
            "giamToiDaMoiDong": 999999999.0,
            "soLuongToiThieuMoiDong": 1.0,
            "ngayBatDau": date(2026, 10, 30),
            "ngayKetThuc": date(2026, 11, 1),  # 3 days before expiry on Nov 2
        }

        # Simulate 14 days before, 3 days during, 3 days after
        return self.generate_promotion_transactions(
            promo=promo,
            target_skus=["SP_201"],
            products_map=products_map,
            before_days=14,
            after_days=3,
            custom_inventory=inv,
            deliberate_scenario="HIGH_SUCCESS",
        )
