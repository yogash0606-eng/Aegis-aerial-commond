import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CSV_DETECTION_COLUMNS,
  detectionsToCsv,
  detectionsToGeoJson,
} from '../src/engine/exports';
import { ingestScenario } from '../src/engine/ingestion';
import { runPerceptionAndTracking } from '../src/engine/perception';
import { ByteTracker } from '../src/engine/tracker';

test('ByteTracker assigns persistent track IDs and recovers low-confidence detections', () => {
  const tracker = new ByteTracker({ high_thresh: 0.45, low_thresh: 0.2, match_iou_thresh: 0.3 });

  const f0 = tracker.update(0, [
    {
      det_id: 'd0',
      frame_id: 0,
      timestamp: '2026-11-30T14:15:00.000Z',
      class: 'vehicle',
      confidence: 0.85,
      bbox_px: [100, 100, 160, 140],
      damage_level: 'minor',
    },
  ]);
  assert.equal(f0.length, 1);
  const tid = f0[0].track_id;

  // Frame 1 dips below high_thresh (0.31) — ByteTrack Stage 2 must recover same track_id
  const f1 = tracker.update(1, [
    {
      det_id: 'd1',
      frame_id: 1,
      timestamp: '2026-11-30T14:15:00.500Z',
      class: 'vehicle',
      confidence: 0.31,
      bbox_px: [106, 102, 166, 142],
      damage_level: 'minor',
    },
  ]);
  assert.equal(f1.length, 1);
  assert.equal(f1[0].track_id, tid);
  assert.equal(f1[0].is_low_conf_recovered, true);
});

test('Perception pipeline deduplicates objects across frames and exports valid GeoJSON and CSV', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const res = runPerceptionAndTracking(ingested, { frameStride: 1, seed: 1337 });

  assert.equal(res.processed_frames, 180);
  assert.ok(res.raw_detection_count > res.unique_tracked_objects);
  assert.ok(res.deduplication_reduction_pct > 20);
  assert.ok(res.track_summaries.length >= 30);

  // Verify GeoJSON schema
  const geojson = detectionsToGeoJson(res.detections);
  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.features.length, res.detections.length);
  const firstProps = geojson.features[0].properties;
  for (const key of [
    'id',
    'class',
    'confidence',
    'bbox_px',
    'latitude',
    'longitude',
    'timestamp',
    'frame_id',
    'track_id',
    'damage_level',
    'source',
    'georef_error_estimate',
  ]) {
    assert.ok(key in firstProps, `Missing GeoJSON property: ${key}`);
  }

  // Verify CSV schema
  const csv = detectionsToCsv(res.detections);
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], CSV_DETECTION_COLUMNS.join(','));
  assert.equal(lines.length, res.detections.length + 1);
});
