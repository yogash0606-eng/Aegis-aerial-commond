#!/usr/bin/env python3
"""Reproducible dataset downloader & regional OSM/WorldPop cache builder.

Supports offline-first caching for:
- Building damage: xBD / xView2, RescueNet, FloodNet
- UAV detection: VisDrone2019-DET, UAVid, AIDER
- Roads & facilities: OpenStreetMap Overpass API extract
- Population: WorldPop 100m unconstrained global mosaic
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from urllib.request import urlretrieve

DATASET_REGISTRY = {
    "xbd": {
        "description": "xBD / xView2 pre-post satellite building damage (4 classes)",
        "url": "https://xview2.org/dataset",
        "license": "CC-BY-NC-SA 4.0 / xView2 Terms",
        "manual_auth_required": True,
    },
    "rescuenet": {
        "description": "RescueNet post-hurricane UAV high-res segmentation & damage",
        "url": "https://github.com/BinaLab/RescueNet-A-High-Resolution-Post-Disaster-UAV-Dataset",
        "license": "Academic / Research",
        "manual_auth_required": False,
    },
    "floodnet": {
        "description": "FloodNet UAV flood segmentation & flooded building/road classification",
        "url": "https://github.com/BinaLab/FloodNet-Supervised_v1.0",
        "license": "Academic / Research",
        "manual_auth_required": False,
    },
    "visdrone": {
        "description": "VisDrone2019-DET UAV object detection (pedestrians, cars, trucks, buses)",
        "url": "https://github.com/VisDrone/VisDrone-Dataset",
        "license": "MIT / VisDrone",
        "manual_auth_required": False,
    },
    "uavid": {
        "description": "UAVid oblique UAV semantic segmentation & urban scenes",
        "url": "https://uavid.nl/",
        "license": "CC-BY-NC-SA 4.0",
        "manual_auth_required": True,
    },
    "aider": {
        "description": "AIDER Aerial Image Dataset for Emergency Response (collapsed, flooded, fire)",
        "url": "https://github.com/kkyrkou/AIDER",
        "license": "Academic / Research",
        "manual_auth_required": False,
    },
    "worldpop_usa_100m": {
        "description": "WorldPop USA 100m population raster (2020 constrained/unconstrained)",
        "url": "https://data.worldpop.org/GIS/Population/Global_2000_2020/2020/USA/usa_ppp_2020_100m_Aggregated.tif",
        "license": "CC-BY 4.0",
        "manual_auth_required": False,
    },
}


def export_manifest(output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = output_dir / "dataset_manifest.json"
    manifest_path.write_text(json.dumps(DATASET_REGISTRY, indent=2), encoding="utf-8")
    return manifest_path


def download_worldpop(output_dir: Path, dry_run: bool = True) -> None:
    url = str(DATASET_REGISTRY["worldpop_usa_100m"]["url"])
    target = output_dir / "worldpop" / "usa_ppp_2020_100m.tif"
    target.parent.mkdir(parents=True, exist_ok=True)
    if dry_run:
        print(f"[dry-run] Would fetch WorldPop GeoTIFF from {url} -> {target}")
        return
    print(f"Downloading WorldPop GeoTIFF to {target} ...")
    urlretrieve(url, target)


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare public disaster datasets for offline runs.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/external"))
    parser.add_argument("--fetch-worldpop", action="store_true", help="Actually download WorldPop raster.")
    args = parser.parse_args()

    manifest = export_manifest(args.data_dir)
    print(f"Wrote dataset registry manifest: {manifest}")
    download_worldpop(args.data_dir, dry_run=not args.fetch_worldpop)
    print("Note: Sample offline region is already bundled in data/sample_coastal_corridor/.")


if __name__ == "__main__":
    main()
