"""xBD-style 4-class pre/post damage assessment and change detection."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, List, Tuple

DAMAGE_CLASSES = ("no_damage", "minor", "major", "destroyed")


@dataclass(frozen=True)
class ChangeMetrics:
    l1_radiometric_delta: float
    edge_loss_ratio: float
    flood_ndwi_proxy: float
    debris_variance_delta: float


def compute_patch_change_metrics(
    pre_rgb: List[Tuple[float, float, float]],
    post_rgb: List[Tuple[float, float, float]],
    width: int,
    height: int,
) -> ChangeMetrics:
    """Compute radiometric delta, structural edge coherence loss, flood proxy, and variance delta."""
    n = max(1, len(pre_rgb))
    l1_sum = 0.0
    ndwi_pre_sum = 0.0
    ndwi_post_sum = 0.0
    pre_lums: List[float] = []
    post_lums: List[float] = []

    for (pr, pg, pb), (qr, qg, qb) in zip(pre_rgb, post_rgb):
        pre_l = 0.299 * pr + 0.587 * pg + 0.114 * pb
        post_l = 0.299 * qr + 0.587 * qg + 0.114 * qb
        pre_lums.append(pre_l)
        post_lums.append(post_l)
        l1_sum += abs(post_l - pre_l)
        ndwi_pre_sum += max(0.0, (0.5 * pg + pb - 1.5 * pr) / (pr + pg + pb + 1.0))
        ndwi_post_sum += max(0.0, (0.5 * qg + qb - 1.5 * qr) / (qr + qg + qb + 1.0))

    pre_mean = sum(pre_lums) / n
    post_mean = sum(post_lums) / n
    pre_struct = 0.0
    coherent_edge = 0.0
    pre_var = 0.0
    post_var = 0.0

    for y in range(height - 1):
        for x in range(width - 1):
            idx = y * width + x
            gx_pre = pre_lums[idx + 1] - pre_lums[idx]
            gy_pre = pre_lums[idx + width] - pre_lums[idx]
            gx_post = post_lums[idx + 1] - post_lums[idx]
            gy_post = post_lums[idx + width] - post_lums[idx]

            mag_pre = math.hypot(gx_pre, gy_pre)
            if mag_pre > 18.0:
                pre_struct += mag_pre
                aligned = (gx_pre * gx_post + gy_pre * gy_post) / mag_pre
                coherent_edge += max(0.0, min(mag_pre, aligned))

            pre_var += (pre_lums[idx] - pre_mean) ** 2
            post_var += (post_lums[idx] - post_mean) ** 2

    l1_delta = l1_sum / (n * 255.0)
    edge_loss = (
        max(0.0, min(1.0, 1.0 - coherent_edge / pre_struct))
        if pre_struct > 1.0
        else (0.45 if l1_delta >= 0.15 else 0.0)
    )
    flood_proxy = max(0.0, min(1.0, ((ndwi_post_sum - 0.5 * ndwi_pre_sum) / n) * 4.5))
    var_delta = abs(math.sqrt(post_var / n) - math.sqrt(pre_var / n)) / 64.0

    return ChangeMetrics(
        l1_radiometric_delta=round(l1_delta, 4),
        edge_loss_ratio=round(edge_loss, 4),
        flood_ndwi_proxy=round(flood_proxy, 4),
        debris_variance_delta=round(var_delta, 4),
    )


def classify_xbd_damage(m: ChangeMetrics) -> Tuple[str, float]:
    score = (
        0.40 * min(1.0, m.l1_radiometric_delta * 4.5)
        + 0.30 * m.edge_loss_ratio
        + 0.15 * m.flood_ndwi_proxy
        + 0.15 * min(1.0, m.debris_variance_delta * 2.5)
    )
    if score >= 0.52 or (m.l1_radiometric_delta >= 0.15 and m.edge_loss_ratio >= 0.45):
        return "destroyed", round(min(0.96, 0.72 + score * 0.25), 3)
    if score >= 0.30 or m.l1_radiometric_delta >= 0.085:
        return "major", round(min(0.93, 0.68 + score * 0.28), 3)
    if score >= 0.11 or m.l1_radiometric_delta >= 0.032:
        return "minor", round(min(0.90, 0.64 + score * 0.35), 3)
    return "no_damage", round(max(0.75, 0.95 - score * 1.10), 3)
