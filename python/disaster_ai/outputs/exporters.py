"""GeoJSON and CSV detection exporters matching the required competition schema."""

from __future__ import annotations

import csv
import io
import json
from typing import Any, Dict, List

CSV_COLUMNS = [
    "id",
    "class",
    "confidence",
    "bbox_px",
    "latitude",
    "longitude",
    "timestamp",
    "frame_id",
    "track_id",
    "damage_level",
    "source",
    "georef_error_estimate",
]


def detections_to_geojson(records: List[Dict[str, Any]], name: str = "aegis_detections") -> Dict[str, Any]:
    return {
        "type": "FeatureCollection",
        "name": name,
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "features": [
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [rec["longitude"], rec["latitude"]],
                },
                "properties": {
                    "id": rec["id"],
                    "class": rec["class"],
                    "confidence": rec["confidence"],
                    "bbox_px": rec["bbox_px"],
                    "latitude": rec["latitude"],
                    "longitude": rec["longitude"],
                    "timestamp": rec["timestamp"],
                    "frame_id": rec["frame_id"],
                    "track_id": rec["track_id"],
                    "damage_level": rec["damage_level"],
                    "source": rec["source"],
                    "georef_error_estimate": rec.get("georef_error_estimate"),
                },
            }
            for rec in records
        ],
    }


def detections_to_csv(records: List[Dict[str, Any]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(CSV_COLUMNS)
    for rec in records:
        bbox = rec["bbox_px"]
        writer.writerow(
            [
                rec["id"],
                rec["class"],
                f"{rec['confidence']:.3f}",
                f"({bbox[0]},{bbox[1]},{bbox[2]},{bbox[3]})",
                f"{rec['latitude']:.7f}",
                f"{rec['longitude']:.7f}",
                rec["timestamp"],
                rec["frame_id"],
                rec["track_id"],
                rec["damage_level"],
                rec["source"],
                "" if rec.get("georef_error_estimate") is None else f"{rec['georef_error_estimate']:.2f}",
            ]
        )
    return buf.getvalue()


def dump_geojson(records: List[Dict[str, Any]]) -> str:
    return json.dumps(detections_to_geojson(records), indent=2)
