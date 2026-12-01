"""Ultralytics YOLO11 + ONNX/TensorRT edge detector wrapper and frame-skipping policy."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List


@dataclass
class EdgeDetectorConfig:
    model_weights: str = "yolo11s.pt"
    conf_threshold: float = 0.35
    iou_threshold: float = 0.45
    imgsz: int = 640
    half_fp16: bool = True
    frame_stride: int = 1
    batch_size: int = 4


class YoloDisasterDetector:
    """Wrapper around Ultralytics YOLO11 with ONNX/TensorRT export hooks."""

    DISASTER_CLASS_MAP: Dict[int, str] = {
        0: "person",
        1: "vehicle",
        2: "building",
        3: "flooded_area",
        4: "blocked_road",
    }

    def __init__(self, config: EdgeDetectorConfig | None = None) -> None:
        self.config = config or EdgeDetectorConfig()
        self._model: Any = None

    def load(self) -> None:
        from ultralytics import YOLO  # type: ignore

        self._model = YOLO(self.config.model_weights)

    def export_onnx(self, output_dir: Path, dynamic: bool = False) -> Path:
        if self._model is None:
            self.load()
        exported = self._model.export(
            format="onnx",
            imgsz=self.config.imgsz,
            half=self.config.half_fp16,
            dynamic=dynamic,
            opset=17,
        )
        return Path(str(exported))

    def export_tensorrt(self, int8: bool = False) -> Path:
        if self._model is None:
            self.load()
        exported = self._model.export(
            format="engine",
            imgsz=self.config.imgsz,
            half=self.config.half_fp16 and not int8,
            int8=int8,
            workspace=4,
        )
        return Path(str(exported))

    def predict_batch(self, frames: List[Any]) -> List[List[Dict[str, Any]]]:
        if self._model is None:
            self.load()
        results = self._model.predict(
            frames,
            conf=self.config.conf_threshold,
            iou=self.config.iou_threshold,
            imgsz=self.config.imgsz,
            half=self.config.half_fp16,
            verbose=False,
        )
        parsed: List[List[Dict[str, Any]]] = []
        for r in results:
            dets: List[Dict[str, Any]] = []
            for box in r.boxes:
                cls_id = int(box.cls[0])
                dets.append(
                    {
                        "class": self.DISASTER_CLASS_MAP.get(cls_id, "vehicle"),
                        "confidence": float(box.conf[0]),
                        "bbox_px": [int(v) for v in box.xyxy[0].tolist()],
                    }
                )
            parsed.append(dets)
        return parsed
