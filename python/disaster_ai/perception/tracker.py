"""Pure-Python ByteTrack two-stage IoU + constant-velocity tracker."""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Tuple


@dataclass
class FrameDetection:
    det_id: str
    frame_id: int
    timestamp: str
    obj_class: str
    confidence: float
    bbox_px: Tuple[int, int, int, int]
    damage_level: str


@dataclass
class TrackedObject(FrameDetection):
    track_id: int = 0
    track_age: int = 1
    low_conf_recovered: bool = False


@dataclass
class _TrackState:
    track_id: int
    obj_class: str
    bbox: Tuple[float, float, float, float]
    vx: float
    vy: float
    last_frame: int
    age: int
    state: str = "tracked"


def compute_iou(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    iw = max(0.0, x2 - x1)
    ih = max(0.0, y2 - y1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(1.0, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1.0, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / (area_a + area_b - inter)


class ByteTracker:
    """Two-stage IoU + velocity association tracker (ByteTrack pattern)."""

    def __init__(
        self,
        high_thresh: float = 0.45,
        low_thresh: float = 0.20,
        match_iou_thresh: float = 0.25,
        second_iou_thresh: float = 0.15,
        max_time_lost: int = 12,
    ) -> None:
        self.high_thresh = high_thresh
        self.low_thresh = low_thresh
        self.match_iou_thresh = match_iou_thresh
        self.second_iou_thresh = second_iou_thresh
        self.max_time_lost = max_time_lost
        self._tracks: List[_TrackState] = []
        self._next_id = 1

    def _associate(
        self,
        pool: List[_TrackState],
        dets: List[FrameDetection],
        frame_id: int,
        iou_thresh: float,
    ):
        cands = []
        for ti, trk in enumerate(pool):
            dt = max(1, frame_id - trk.last_frame)
            pred = (
                trk.bbox[0] + trk.vx * dt,
                trk.bbox[1] + trk.vy * dt,
                trk.bbox[2] + trk.vx * dt,
                trk.bbox[3] + trk.vy * dt,
            )
            for di, det in enumerate(dets):
                if det.obj_class != trk.obj_class:
                    continue
                iou = compute_iou(pred, det.bbox_px)
                if iou >= iou_thresh:
                    cands.append((iou, ti, di))
        cands.sort(reverse=True)
        used_t, used_d, matches = set(), set(), []
        for iou, ti, di in cands:
            if ti in used_t or di in used_d:
                continue
            used_t.add(ti)
            used_d.add(di)
            matches.append((ti, di))
        unmatched_t = [i for i in range(len(pool)) if i not in used_t]
        unmatched_d = [i for i in range(len(dets)) if i not in used_d]
        return matches, unmatched_t, unmatched_d

    def update(self, frame_id: int, detections: List[FrameDetection]) -> List[TrackedObject]:
        high = [d for d in detections if d.confidence >= self.high_thresh]
        low = [d for d in detections if self.low_thresh <= d.confidence < self.high_thresh]

        pool = [t for t in self._tracks if frame_id - t.last_frame <= self.max_time_lost]
        matches1, un_t1, un_d1 = self._associate(pool, high, frame_id, self.match_iou_thresh)

        outputs: List[TrackedObject] = []
        for ti, di in matches1:
            trk = pool[ti]
            det = high[di]
            self._advance(trk, det, frame_id)
            outputs.append(self._to_output(det, trk, recovered=False))

        rem_pool = [pool[i] for i in un_t1 if pool[i].state == "tracked"]
        matches2, _, _ = self._associate(rem_pool, low, frame_id, self.second_iou_thresh)
        for ti, di in matches2:
            trk = rem_pool[ti]
            det = low[di]
            self._advance(trk, det, frame_id)
            outputs.append(self._to_output(det, trk, recovered=True))

        matched_ids = {o.track_id for o in outputs}
        for trk in self._tracks:
            if trk.track_id not in matched_ids:
                trk.state = "lost"
        self._tracks = [t for t in self._tracks if frame_id - t.last_frame <= self.max_time_lost]

        for di in un_d1:
            det = high[di]
            trk = _TrackState(
                track_id=self._next_id,
                obj_class=det.obj_class,
                bbox=tuple(float(v) for v in det.bbox_px),  # type: ignore[arg-type]
                vx=0.0,
                vy=0.0,
                last_frame=frame_id,
                age=1,
            )
            self._next_id += 1
            self._tracks.append(trk)
            outputs.append(self._to_output(det, trk, recovered=False))

        return outputs

    def _advance(self, trk: _TrackState, det: FrameDetection, frame_id: int) -> None:
        dt = max(1, frame_id - trk.last_frame)
        ocx = (trk.bbox[0] + trk.bbox[2]) * 0.5
        ocy = (trk.bbox[1] + trk.bbox[3]) * 0.5
        ncx = (det.bbox_px[0] + det.bbox_px[2]) * 0.5
        ncy = (det.bbox_px[1] + det.bbox_px[3]) * 0.5
        trk.vx = 0.6 * ((ncx - ocx) / dt) + 0.4 * trk.vx
        trk.vy = 0.6 * ((ncy - ocy) / dt) + 0.4 * trk.vy
        trk.bbox = tuple(float(v) for v in det.bbox_px)  # type: ignore[assignment]
        trk.last_frame = frame_id
        trk.age += 1
        trk.state = "tracked"

    @staticmethod
    def _to_output(det: FrameDetection, trk: _TrackState, recovered: bool) -> TrackedObject:
        return TrackedObject(
            det_id=det.det_id,
            frame_id=det.frame_id,
            timestamp=det.timestamp,
            obj_class=det.obj_class,
            confidence=det.confidence,
            bbox_px=det.bbox_px,
            damage_level=det.damage_level,
            track_id=trk.track_id,
            track_age=trk.age,
            low_conf_recovered=recovered,
        )
