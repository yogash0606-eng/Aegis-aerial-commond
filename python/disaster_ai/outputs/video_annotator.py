"""OpenCV annotated UAV video renderer for offline/Jetson pipelines."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Tuple

DAMAGE_BGR: Dict[str, Tuple[int, int, int]] = {
    "no_damage": (74, 197, 34),
    "minor": (11, 158, 245),
    "major": (22, 115, 249),
    "destroyed": (68, 68, 239),
}


def annotate_frame_cv2(
    frame: Any,
    detections: List[Dict[str, Any]],
    telemetry: Dict[str, Any],
) -> Any:
    """Draw damage-coded bounding boxes, track IDs, and live telemetry HUD on a BGR frame."""
    import cv2  # type: ignore

    out = frame.copy()
    for det in detections:
        x1, y1, x2, y2 = det["bbox_px"]
        dmg = det.get("damage_level", "minor")
        color = DAMAGE_BGR.get(dmg, (212, 182, 6))
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
        label = f"#{det['track_id']} {det['class']} {det['confidence']:.2f} [{dmg}]"
        cv2.putText(out, label, (x1, max(18, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 2)

    hud = (
        f"FRAME {telemetry['frame_id']} | {telemetry['timestamp']} | "
        f"LAT {telemetry['lat']:.5f} LON {telemetry['lon']:.5f} | AGL {telemetry['alt_agl_m']:.1f}m"
    )
    cv2.rectangle(out, (12, 10), (960, 42), (11, 14, 20), -1)
    cv2.putText(out, hud, (20, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (56, 189, 248), 1)
    return out


def export_annotated_video(
    frames: List[Any],
    detections_by_frame: Dict[int, List[Dict[str, Any]]],
    telemetry_by_frame: Dict[int, Dict[str, Any]],
    output_path: Path,
    fps: float = 2.0,
) -> Path:
    import cv2  # type: ignore

    h, w = frames[0].shape[:2]
    writer = cv2.VideoWriter(str(output_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    try:
        for idx, frame in enumerate(frames):
            annotated = annotate_frame_cv2(
                frame,
                detections_by_frame.get(idx, []),
                telemetry_by_frame.get(idx, {"frame_id": idx, "timestamp": "", "lat": 0.0, "lon": 0.0, "alt_agl_m": 0.0}),
            )
            writer.write(annotated)
    finally:
        writer.release()
    return output_path
