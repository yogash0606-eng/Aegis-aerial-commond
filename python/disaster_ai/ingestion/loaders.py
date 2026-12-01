"""Stdlib-compatible data loaders for GeoJSON roads, facilities, resources, population, and UAV telemetry."""

from __future__ import annotations

import csv
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List

WGS84_A = 6378137.0


@dataclass(frozen=True)
class TelemetrySample:
    frame_id: int
    timestamp: str
    elapsed_s: float
    lat: float
    lon: float
    alt_msl_m: float
    alt_agl_m: float
    yaw_deg: float
    pitch_deg: float
    roll_deg: float
    source_format: str


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2.0) ** 2
    )
    return 2.0 * WGS84_A * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def load_geojson_roads(path: Path) -> List[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    roads: List[Dict[str, Any]] = []
    for feat in data.get("features", []):
        props = feat["properties"]
        coords = feat["geometry"]["coordinates"]
        length_m = sum(
            haversine_m(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
            for i in range(1, len(coords))
        )
        roads.append({**props, "length_m": round(length_m, 1), "coordinates": coords})
    return roads


def load_geojson_facilities(path: Path) -> List[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return [
        {
            **feat["properties"],
            "lon": feat["geometry"]["coordinates"][0],
            "lat": feat["geometry"]["coordinates"][1],
        }
        for feat in data.get("features", [])
    ]


def load_population_grid(path: Path) -> List[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return list(data.get("cells", []))


def load_resources(path: Path) -> List[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return list(data.get("resources", []))


def parse_csv_telemetry(csv_text: str) -> List[TelemetrySample]:
    reader = csv.DictReader(csv_text.strip().splitlines())
    return [
        TelemetrySample(
            frame_id=int(row["frame_id"]),
            timestamp=row["timestamp"],
            elapsed_s=float(row["elapsed_s"]),
            lat=float(row["lat"]),
            lon=float(row["lon"]),
            alt_msl_m=float(row["alt_msl_m"]),
            alt_agl_m=float(row["alt_agl_m"]),
            yaw_deg=float(row["yaw_deg"]),
            pitch_deg=float(row["pitch_deg"]),
            roll_deg=float(row["roll_deg"]),
            source_format="CSV",
        )
        for row in reader
    ]


def parse_srt_telemetry(srt_text: str) -> List[TelemetrySample]:
    blocks = re.split(r"\r?\n\r?\n+", srt_text.strip())
    samples: List[TelemetrySample] = []

    def _tag(block: str, key: str) -> float:
        m = re.search(rf"\[{key}:\s*([-+]?\d*\.?\d+)\]", block)
        return float(m.group(1)) if m else 0.0

    for block in blocks:
        fm = re.search(r"FrameCnt:\s*(\d+),\s*([^\s\r\n]+)", block)
        if not fm:
            continue
        tm = re.search(r"(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->", block)
        elapsed = 0.0
        if tm:
            elapsed = (
                int(tm.group(1)) * 3600
                + int(tm.group(2)) * 60
                + int(tm.group(3))
                + int(tm.group(4)) / 1000.0
            )
        samples.append(
            TelemetrySample(
                frame_id=int(fm.group(1)),
                timestamp=fm.group(2),
                elapsed_s=round(elapsed, 3),
                lat=_tag(block, "latitude"),
                lon=_tag(block, "longitude"),
                alt_msl_m=_tag(block, "alt_msl"),
                alt_agl_m=_tag(block, "alt_agl"),
                yaw_deg=_tag(block, "yaw"),
                pitch_deg=_tag(block, "pitch"),
                roll_deg=_tag(block, "roll"),
                source_format="SRT",
            )
        )
    return samples
