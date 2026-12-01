"""Constraint-aware unit dispatch optimizer (OR-Tools interface + deterministic stdlib solver)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Tuple


@dataclass(frozen=True)
class UnitAssignment:
    asset_id: str
    zone_id: str
    units_assigned: int
    eta_min: float
    capacity_served: int
    mode: str


def optimize_unit_dispatch(
    assets: List[Dict[str, object]],
    zones: List[Dict[str, object]],
    reachability: Dict[Tuple[str, str], Tuple[bool, float, str]],
) -> List[UnitAssignment]:
    """
    Assign discrete resource units maximizing weighted need/ETA utility
    subject to road/water mobility constraints and unit availability.
    """
    assigned_cap: Dict[str, int] = {str(z["zone_id"]): 0 for z in zones}
    grouped: Dict[Tuple[str, str], int] = {}

    for asset in assets:
        aid = str(asset["id"])
        count = int(asset["count"])
        cap = int(asset["capacity_people_per_unit"])
        for _ in range(count):
            best_z = None
            best_score = -1.0
            for z in zones:
                zid = str(z["zone_id"])
                reachable, eta_min, _mode = reachability.get((aid, zid), (False, float("inf"), "unreachable"))
                if not reachable:
                    continue
                demand = max(1, int(z["demand_people"]))
                cov_ratio = assigned_cap[zid] / demand
                diminishing = max(0.18, 1.0 - cov_ratio * 0.65)
                score = float(z["need_score"]) * diminishing / (1.0 + eta_min / 12.0)
                if score > best_score:
                    best_score = score
                    best_z = zid
            if best_z is not None:
                assigned_cap[best_z] += cap
                grouped[(aid, best_z)] = grouped.get((aid, best_z), 0) + 1

    results: List[UnitAssignment] = []
    for (aid, zid), units in grouped.items():
        asset = next(a for a in assets if str(a["id"]) == aid)
        _ok, eta_min, mode = reachability[(aid, zid)]
        results.append(
            UnitAssignment(
                asset_id=aid,
                zone_id=zid,
                units_assigned=units,
                eta_min=round(eta_min, 2),
                capacity_served=units * int(asset["capacity_people_per_unit"]),
                mode=mode,
            )
        )
    return results
