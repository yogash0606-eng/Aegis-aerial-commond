"""Documented multi-sensor stubs for SAR flood mapping and hyperspectral material bands."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List


@dataclass(frozen=True)
class SarBackscatterLayerStub:
    """Interface stub for Sentinel-1 IW GRD SAR water-extent ingestion."""

    sensor: str = "Sentinel-1_IW_GRD"
    polarization: str = "VV"
    acquisition_time: str = ""
    crs: str = "EPSG:32615"
    flood_threshold_db: float = -15.5
    status: str = "STUB_INTERFACE_READY"
    note: str = (
        "Stub interface ready for rasterio GeoTIFF sigma-0 dB backscatter ingestion "
        "to mask standing floodwater under cloud cover."
    )


@dataclass(frozen=True)
class HyperspectralMaterialLayerStub:
    """Interface stub for PRISMA / EnMAP hyperspectral surface material classification."""

    sensor: str = "PRISMA_L2D"
    spectral_bands: int = 239
    wavelength_range_nm: tuple[int, int] = (400, 2500)
    target_indices: List[str] = field(
        default_factory=lambda: [
            "NDWI_flood",
            "SWIR_ash_char",
            "Roof_material_asbestos_metal",
        ]
    )
    status: str = "STUB_INTERFACE_READY"
    note: str = (
        "Stub interface ready for hyperspectral cube ingestion for debris material "
        "and hazmat plume identification."
    )
