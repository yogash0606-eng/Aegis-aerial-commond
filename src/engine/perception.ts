import type {
  DetectionRecord,
  IngestedScenarioData,
  ObjectClass,
  TelemetrySample,
} from '../types/disaster.ts';
import { defaultCoastalDemEnu, georeferencePixel } from './georeferencing.ts';
import { SeededRandom } from './syntheticGenerator.ts';
import { ByteTracker, type RawFrameDetection, type TrackedDetection } from './tracker.ts';

export interface PerceptionRunOptions {
  frameStride?: number;
  confidenceThreshold?: number;
  seed?: number;
}

export interface UniqueTrackSummary {
  track_id: number;
  class: ObjectClass;
  damage_level: DetectionRecord['damage_level'];
  first_frame: number;
  last_frame: number;
  frame_span: number;
  mean_confidence: number;
  low_conf_flag: boolean;
  latitude: number;
  longitude: number;
  zone_id?: string;
}

export interface PerceptionPipelineResult {
  scenario_id: string;
  detector_model: string;
  tracker_algorithm: string;
  frame_stride: number;
  total_frames: number;
  processed_frames: number;
  raw_detection_count: number;
  unique_tracked_objects: number;
  deduplication_reduction_pct: number;
  low_confidence_flagged: number;
  runtime_ms: number;
  effective_fps: number;
  class_counts_unique: Record<ObjectClass, number>;
  detections: DetectionRecord[];
  track_summaries: UniqueTrackSummary[];
}

export function runPerceptionAndTracking(
  ingested: IngestedScenarioData,
  options: PerceptionRunOptions = {}
): PerceptionPipelineResult {
  const t0 = performance.now();
  const stride = Math.max(1, options.frameStride ?? 1);
  const confThresh = options.confidenceThreshold ?? 0.35;
  const rng = new SeededRandom(options.seed ?? 1337);

  const cam = ingested.synthetic_uav.camera;
  const telemetry = ingested.synthetic_uav.noisy_telemetry;
  const gtObs = ingested.synthetic_uav.frame_observations;
  const gtObjMap = new Map(
    ingested.synthetic_uav.ground_truth_objects.map((o) => [o.gt_id, o])
  );

  // Group observations by frame
  const obsByFrame = new Map<number, typeof gtObs>();
  for (const ob of gtObs) {
    const arr = obsByFrame.get(ob.frame_id) ?? [];
    arr.push(ob);
    obsByFrame.set(ob.frame_id, arr);
  }

  const tracker = new ByteTracker({
    high_thresh: 0.45,
    low_thresh: 0.20,
    match_iou_thresh: 0.22,
    second_iou_thresh: 0.12,
    max_time_lost: 8,
  });

  const allTracked: TrackedDetection[] = [];
  const detectionRecords: DetectionRecord[] = [];
  let processedFrames = 0;
  let prevTel: TelemetrySample | null = null;

  for (let f = 0; f < telemetry.length; f += stride) {
    processedFrames++;
    const tel = telemetry[f];
    const frameObs = obsByFrame.get(f) ?? [];

    let camShiftPx: [number, number] = [0, 0];
    if (prevTel) {
      const dNorthM = (tel.lat - prevTel.lat) * 111132.9;
      const dEastM =
        (tel.lon - prevTel.lon) * 111319.9 * Math.cos((tel.lat * Math.PI) / 180);
      const yawRad = (tel.yaw_deg * Math.PI) / 180;
      const fwdMoveM = dNorthM * Math.cos(yawRad) + dEastM * Math.sin(yawRad);
      const rightMoveM = dEastM * Math.cos(yawRad) - dNorthM * Math.sin(yawRad);
      const slant = tel.alt_agl_m / Math.max(0.3, Math.cos(((90 + tel.pitch_deg) * Math.PI) / 180));
      camShiftPx = [
        -(rightMoveM / slant) * cam.fx,
        (fwdMoveM / slant) * cam.fy,
      ];
    }
    prevTel = tel;

    const rawDets: RawFrameDetection[] = [];
    for (let i = 0; i < frameObs.length; i++) {
      const ob = frameObs[i];
      const boxW = ob.bbox_px[2] - ob.bbox_px[0];
      const boxH = ob.bbox_px[3] - ob.bbox_px[1];
      const area = boxW * boxH;

      // Realistic detector confidence modeled on pixel area & slant range
      const baseConf = Math.min(0.96, 0.56 + Math.sqrt(area) / 280 - ob.slant_range_m / 950);
      const conf = Number(Math.max(0.24, Math.min(0.98, baseConf + rng.normal(0, 0.08))).toFixed(3));
      if (conf < Math.min(0.22, confThresh)) continue;

      const jitter = () => Math.round(rng.normal(0, 2.2));
      const x1 = Math.max(0, ob.bbox_px[0] + jitter());
      const y1 = Math.max(0, ob.bbox_px[1] + jitter());
      const x2 = Math.min(cam.width_px, Math.max(x1 + 6, ob.bbox_px[2] + jitter()));
      const y2 = Math.min(cam.height_px, Math.max(y1 + 6, ob.bbox_px[3] + jitter()));

      rawDets.push({
        det_id: `DET-F${String(f).padStart(3, '0')}-${String(i + 1).padStart(2, '0')}`,
        frame_id: f,
        timestamp: tel.timestamp,
        class: ob.object_class,
        confidence: conf,
        bbox_px: [x1, y1, x2, y2],
        damage_level: ob.damage_level,
        gt_id: ob.gt_id,
      });
    }

    const tracked = tracker.update(f, rawDets, camShiftPx);
    for (const trk of tracked) {
      allTracked.push(trk);
      const cx = (trk.bbox_px[0] + trk.bbox_px[2]) / 2;
      const cy = (trk.bbox_px[1] + trk.bbox_px[3]) / 2;
      const geoOut = georeferencePixel({
        u_px: cx,
        v_px: cy,
        telemetry: tel,
        intrinsics: cam,
        refLat: ingested.scenario.region.center_lat,
        refLon: ingested.scenario.region.center_lon,
        datumElevM: ingested.synthetic_uav.datum_elev_m,
        demElevationEnu: defaultCoastalDemEnu,
      });
      const gtMeta = trk.gt_id ? gtObjMap.get(trk.gt_id) : undefined;
      detectionRecords.push({
        id: trk.det_id,
        class: trk.class,
        confidence: trk.confidence,
        bbox_px: trk.bbox_px,
        latitude: geoOut.lat,
        longitude: geoOut.lon,
        timestamp: trk.timestamp,
        frame_id: trk.frame_id,
        track_id: trk.track_id,
        damage_level: trk.damage_level,
        source: 'UAV',
        georef_error_estimate_m: geoOut.georef_error_estimate_m,
        zone_id: gtMeta?.zone_id,
      });
    }
  }

  // Aggregate deduplicated track summaries
  const byTrack = new Map<number, DetectionRecord[]>();
  for (const rec of detectionRecords) {
    const arr = byTrack.get(rec.track_id) ?? [];
    arr.push(rec);
    byTrack.set(rec.track_id, arr);
  }

  const classCounts: Record<ObjectClass, number> = {
    person: 0,
    vehicle: 0,
    building: 0,
    flooded_area: 0,
    blocked_road: 0,
  };

  const trackSummaries: UniqueTrackSummary[] = [];
  for (const [trackId, recs] of byTrack.entries()) {
    const cls = recs[0].class;
    classCounts[cls] += 1;
    const meanConf = recs.reduce((s, r) => s + r.confidence, 0) / recs.length;
    const avgLat = recs.reduce((s, r) => s + r.latitude, 0) / recs.length;
    const avgLon = recs.reduce((s, r) => s + r.longitude, 0) / recs.length;
    trackSummaries.push({
      track_id: trackId,
      class: cls,
      damage_level: recs[recs.length - 1].damage_level,
      first_frame: recs[0].frame_id,
      last_frame: recs[recs.length - 1].frame_id,
      frame_span: recs.length,
      mean_confidence: Number(meanConf.toFixed(3)),
      low_conf_flag: meanConf < 0.55,
      latitude: Number(avgLat.toFixed(7)),
      longitude: Number(avgLon.toFixed(7)),
      zone_id: recs.find((r) => r.zone_id)?.zone_id,
    });
  }

  trackSummaries.sort((a, b) => a.track_id - b.track_id);

  const elapsedMs = Math.max(0.5, performance.now() - t0);
  const rawCount = detectionRecords.length;
  const uniqueCount = trackSummaries.length;
  const dedupPct =
    rawCount > 0 ? Number((((rawCount - uniqueCount) / rawCount) * 100).toFixed(1)) : 0;

  return {
    scenario_id: ingested.scenario.scenario_id,
    detector_model: 'yolo11s-visdrone-disaster (synthetic-frame-eval)',
    tracker_algorithm: 'ByteTrack (two-stage IoU + velocity)',
    frame_stride: stride,
    total_frames: telemetry.length,
    processed_frames: processedFrames,
    raw_detection_count: rawCount,
    unique_tracked_objects: uniqueCount,
    deduplication_reduction_pct: dedupPct,
    low_confidence_flagged: trackSummaries.filter((t) => t.low_conf_flag).length,
    runtime_ms: Number(elapsedMs.toFixed(2)),
    effective_fps: Number(((processedFrames / elapsedMs) * 1000).toFixed(1)),
    class_counts_unique: classCounts,
    detections: detectionRecords,
    track_summaries: trackSummaries,
  };
}
