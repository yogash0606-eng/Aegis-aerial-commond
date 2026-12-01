import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ingestScenario,
  parseCsvTelemetry,
  parseSrtTelemetry,
} from '../src/engine/ingestion';
import {
  enuToGeodetic,
  geodeticToEnu,
  haversineMeters,
  interpolateTelemetry,
  unwrapAngleLerpDeg,
} from '../src/engine/mathGeo';

test('WGS84 <-> ENU round-trip preserves sub-millimeter precision', () => {
  const refLat = 29.3013;
  const refLon = -94.7977;
  const refAlt = 2.1;

  const targetLat = 29.312;
  const targetLon = -94.7772;
  const targetAlt = 124.5;

  const enu = geodeticToEnu(targetLat, targetLon, targetAlt, refLat, refLon, refAlt);
  const back = enuToGeodetic(enu, refLat, refLon, refAlt);

  const horizErr = haversineMeters(targetLat, targetLon, back.lat, back.lon);
  assert.ok(horizErr < 1e-6, `Horizontal round-trip error too high: ${horizErr}`);
  assert.ok(Math.abs(back.alt - targetAlt) < 1e-6);
});

test('Angular unwrap interpolation handles 358 -> 2 deg cleanly', () => {
  const mid = unwrapAngleLerpDeg(358, 2, 0.5);
  assert.ok(Math.abs(mid - 0) < 1e-6 || Math.abs(mid - 360) < 1e-6);
});

test('ingestScenario loads bundled coastal corridor and generates deterministic synthetic UAV data', () => {
  const data = ingestScenario(process.cwd(), 'coastal_surge_alpha');

  assert.equal(data.scenario.scenario_id, 'coastal_surge_alpha');
  assert.equal(data.roads.length, 14);
  assert.equal(data.facilities.length, 6);
  assert.equal(data.population_grid.length, 12);
  assert.equal(data.resources.length, 5);

  assert.equal(data.synthetic_uav.is_synthetic, true);
  assert.equal(data.synthetic_uav.gt_telemetry.length, 180);
  assert.equal(data.synthetic_uav.noisy_telemetry.length, 180);
  assert.equal(data.synthetic_uav.ground_truth_objects.length, 48);
  assert.ok(data.synthetic_uav.frame_observations.length > 100);

  // Verify SRT and CSV telemetry parsers round-trip all 180 frames
  const parsedSrt = parseSrtTelemetry(data.synthetic_uav.srt_content);
  const parsedCsv = parseCsvTelemetry(data.synthetic_uav.csv_content);
  assert.equal(parsedSrt.length, 180);
  assert.equal(parsedCsv.length, 180);
  assert.equal(parsedSrt[0].frame_id, 0);
  assert.equal(parsedCsv[179].frame_id, 179);

  // Verify midpoint timestamp interpolation
  const interp = interpolateTelemetry(parsedCsv, 12.25);
  assert.ok(interp.alt_agl_m > 50 && interp.alt_agl_m < 200);
});
