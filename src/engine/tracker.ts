import type { DamageLevel, ObjectClass } from '../types/disaster.ts';

export interface RawFrameDetection {
  det_id: string;
  frame_id: number;
  timestamp: string;
  class: ObjectClass;
  confidence: number;
  bbox_px: [number, number, number, number];
  damage_level: DamageLevel;
  gt_id?: string;
}

export interface TrackedDetection extends RawFrameDetection {
  track_id: number;
  track_age: number;
  is_low_conf_recovered: boolean;
}

interface InternalTrack {
  track_id: number;
  class: ObjectClass;
  bbox: [number, number, number, number];
  vx: number;
  vy: number;
  last_frame: number;
  age: number;
  hits: number;
  confidence: number;
  damage_level: DamageLevel;
  state: 'tracked' | 'lost';
}

export interface ByteTrackConfig {
  high_thresh: number;
  low_thresh: number;
  match_iou_thresh: number;
  second_iou_thresh: number;
  max_time_lost: number;
}

export const DEFAULT_BYTETRACK_CONFIG: ByteTrackConfig = {
  high_thresh: 0.45,
  low_thresh: 0.20,
  match_iou_thresh: 0.25,
  second_iou_thresh: 0.15,
  max_time_lost: 12,
};

export function computeIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
  return interArea / (areaA + areaB - interArea);
}

function predictBox(track: InternalTrack, frameDelta: number): [number, number, number, number] {
  const dx = track.vx * frameDelta;
  const dy = track.vy * frameDelta;
  return [
    track.bbox[0] + dx,
    track.bbox[1] + dy,
    track.bbox[2] + dx,
    track.bbox[3] + dy,
  ];
}

function boxCenter(b: [number, number, number, number]): [number, number] {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

function greedyIouAssociate(
  tracks: InternalTrack[],
  dets: RawFrameDetection[],
  currentFrame: number,
  iouThresh: number,
  cameraShiftPx: [number, number]
): {
  matches: Array<{ trackIdx: number; detIdx: number; score: number }>;
  unmatchedTracks: number[];
  unmatchedDets: number[];
} {
  const candidates: Array<{ trackIdx: number; detIdx: number; score: number }> = [];
  for (let ti = 0; ti < tracks.length; ti++) {
    const t = tracks[ti];
    const basePred = predictBox(t, Math.max(1, currentFrame - t.last_frame));
    const pred: [number, number, number, number] = [
      basePred[0] + cameraShiftPx[0],
      basePred[1] + cameraShiftPx[1],
      basePred[2] + cameraShiftPx[0],
      basePred[3] + cameraShiftPx[1],
    ];
    const [pcx, pcy] = boxCenter(pred);
    for (let di = 0; di < dets.length; di++) {
      const d = dets[di];
      if (d.class !== t.class) continue;
      const iou = computeIoU(pred, d.bbox_px);
      const [dcx, dcy] = boxCenter(d.bbox_px);
      const centerDist = Math.hypot(dcx - pcx, dcy - pcy);
      const boxScale = Math.max(
        48,
        Math.hypot(d.bbox_px[2] - d.bbox_px[0], d.bbox_px[3] - d.bbox_px[1])
      );
      const distScore = Math.max(0, 1 - centerDist / (boxScale * 1.4));
      const score = Math.max(iou, distScore * 0.7);
      if (iou >= iouThresh || centerDist <= boxScale * 0.9) {
        candidates.push({ trackIdx: ti, detIdx: di, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const usedTracks = new Set<number>();
  const usedDets = new Set<number>();
  const matches: Array<{ trackIdx: number; detIdx: number; score: number }> = [];

  for (const c of candidates) {
    if (usedTracks.has(c.trackIdx) || usedDets.has(c.detIdx)) continue;
    usedTracks.add(c.trackIdx);
    usedDets.add(c.detIdx);
    matches.push(c);
  }

  const unmatchedTracks: number[] = [];
  for (let ti = 0; ti < tracks.length; ti++) {
    if (!usedTracks.has(ti)) unmatchedTracks.push(ti);
  }
  const unmatchedDets: number[] = [];
  for (let di = 0; di < dets.length; di++) {
    if (!usedDets.has(di)) unmatchedDets.push(di);
  }

  return { matches, unmatchedTracks, unmatchedDets };
}

/**
 * ByteTrack two-stage multi-object tracker with optional BoT-SORT camera motion shift.
 * Stage 1: Match high-confidence detections against active & recently lost tracks.
 * Stage 2: Match low-confidence detections against remaining active tracks to avoid ID drops.
 */
export class ByteTracker {
  private config: ByteTrackConfig;
  private tracks: InternalTrack[] = [];
  private nextTrackId = 1;

  constructor(config: Partial<ByteTrackConfig> = {}) {
    this.config = { ...DEFAULT_BYTETRACK_CONFIG, ...config };
  }

  update(
    frameId: number,
    detections: RawFrameDetection[],
    cameraShiftPx: [number, number] = [0, 0]
  ): TrackedDetection[] {
    const highDets: RawFrameDetection[] = [];
    const lowDets: RawFrameDetection[] = [];

    for (const det of detections) {
      if (det.confidence >= this.config.high_thresh) highDets.push(det);
      else if (det.confidence >= this.config.low_thresh) lowDets.push(det);
    }

    const activePool = this.tracks.filter(
      (t) => frameId - t.last_frame <= this.config.max_time_lost
    );

    // Stage 1: High-confidence association
    const stage1 = greedyIouAssociate(
      activePool,
      highDets,
      frameId,
      this.config.match_iou_thresh,
      cameraShiftPx
    );

    const output: TrackedDetection[] = [];

    for (const m of stage1.matches) {
      const trk = activePool[m.trackIdx];
      const det = highDets[m.detIdx];
      this.updateTrackState(trk, det, frameId, cameraShiftPx);
      output.push({
        ...det,
        track_id: trk.track_id,
        track_age: trk.age,
        is_low_conf_recovered: false,
      });
    }

    // Stage 2: Low-confidence recovery on remaining tracked targets
    const remainingTracked = stage1.unmatchedTracks
      .map((idx) => activePool[idx])
      .filter((t) => t.state === 'tracked');

    const stage2 = greedyIouAssociate(
      remainingTracked,
      lowDets,
      frameId,
      this.config.second_iou_thresh,
      cameraShiftPx
    );

    for (const m of stage2.matches) {
      const trk = remainingTracked[m.trackIdx];
      const det = lowDets[m.detIdx];
      this.updateTrackState(trk, det, frameId, cameraShiftPx);
      output.push({
        ...det,
        track_id: trk.track_id,
        track_age: trk.age,
        is_low_conf_recovered: true,
      });
    }

    // Mark unmatched active tracks as lost and prune expired
    const matchedIds = new Set(output.map((o) => o.track_id));
    for (const trk of this.tracks) {
      if (!matchedIds.has(trk.track_id)) {
        trk.state = 'lost';
      }
    }
    this.tracks = this.tracks.filter(
      (t) => frameId - t.last_frame <= this.config.max_time_lost
    );

    // Spawn new tracks for unmatched high-confidence detections
    for (const detIdx of stage1.unmatchedDets) {
      const det = highDets[detIdx];
      const newTrack: InternalTrack = {
        track_id: this.nextTrackId++,
        class: det.class,
        bbox: [...det.bbox_px],
        vx: 0,
        vy: 0,
        last_frame: frameId,
        age: 1,
        hits: 1,
        confidence: det.confidence,
        damage_level: det.damage_level,
        state: 'tracked',
      };
      this.tracks.push(newTrack);
      output.push({
        ...det,
        track_id: newTrack.track_id,
        track_age: 1,
        is_low_conf_recovered: false,
      });
    }

    return output;
  }

  private updateTrackState(
    trk: InternalTrack,
    det: RawFrameDetection,
    frameId: number,
    cameraShiftPx: [number, number] = [0, 0]
  ): void {
    const dt = Math.max(1, frameId - trk.last_frame);
    const [oldCx, oldCy] = boxCenter(trk.bbox);
    const [newCx, newCy] = boxCenter(det.bbox_px);
    const alpha = 0.5;
    trk.vx = alpha * ((newCx - oldCx - cameraShiftPx[0]) / dt) + (1 - alpha) * trk.vx;
    trk.vy = alpha * ((newCy - oldCy - cameraShiftPx[1]) / dt) + (1 - alpha) * trk.vy;
    trk.bbox = [...det.bbox_px];
    trk.last_frame = frameId;
    trk.age += 1;
    trk.hits += 1;
    trk.confidence = det.confidence;
    trk.damage_level = det.damage_level;
    trk.state = 'tracked';
  }
}
