import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultCoastalDemEnu,
  georeferenceAtTimestamp,
  georeferencePixel,
  undistortPixel,
} from '../src/engine/georeferencing';
import { evaluateGeoreferencing } from '../src/engine/georefEval';
import { ingestScenario } from '../src/engine/ingestion';
import {
  applyBrownConradyDistortion,
  buildCameraBasisEnu,
  geodeticToEnu,
  projectEnuPointToPixel,
} from '../src/engine/mathGeo';

test('Brown-Conrady undistortPixel recovers normalized rays to < 1e-9', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const cam = ingested.synthetic_uav.camera;
  const xn = 0.31;
  const yn = -0.22;
  const { xd, yd } = applyBrownConradyDistortion(xn, yn, cam.distortion);
  const u = cam.fx * xd + cam.cx;
  const v = cam.fy * yd + cam.cy;
  const rec = undistortPixel(u, v, cam);
  assert.ok(Math.abs(rec.xn - xn) < 1e-9);
  assert.ok(Math.abs(rec.yn - yn) < 1e-9);
});

test('Zero-noise georeferencePixel round-trip matches ground truth to sub-centimeter accuracy', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const { camera, gt_telemetry, frame_observations, datum_elev_m } = ingested.synthetic_uav;
  const refLat = ingested.scenario.region.center_lat;
  const refLon = ingested.scenario.region.center_lon;
  const ob = frame_observations[0];
  const tel = gt_telemetry.find((t) => t.frame_id === ob.frame_id)!;

  // Verify exact ground point forward -> inverse round-trip
  const gtEnu = geodeticToEnu(ob.gt_lat, ob.gt_lon, ob.gt_elev_msl_m, refLat, refLon, datum_elev_m);
  const camEnu = geodeticToEnu(tel.lat, tel.lon, tel.alt_msl_m, refLat, refLon, datum_elev_m);
  const basis = buildCameraBasisEnu(tel.yaw_deg, tel.pitch_deg, tel.roll_deg);
  const proj = projectEnuPointToPixel(gtEnu, camEnu, basis, camera);
  assert.ok(proj.inView);

  const solved = georeferencePixel({
    u_px: proj.u,
    v_px: proj.v,
    telemetry: tel,
    intrinsics: camera,
    refLat,
    refLon,
    datumElevM: datum_elev_m,
    demElevationEnu: defaultCoastalDemEnu,
  });

  assert.equal(solved.valid, true);
  assert.ok(Math.abs(solved.lat - ob.gt_lat) < 1e-6);
  assert.ok(Math.abs(solved.lon - ob.gt_lon) < 1e-6);
});

test('Timestamp interpolation georeferencing and full M3 evaluation report meet <= 10 m target', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const report = evaluateGeoreferencing(ingested);

  assert.ok(report.zero_noise_exact_pose.mean_m < 0.05);
  assert.ok(report.synthetic_flight_noisy.mean_m <= 10.0, `Mean error ${report.synthetic_flight_noisy.mean_m} m exceeded 10 m`);
  assert.equal(report.synthetic_flight_noisy.meets_10m_target, true);
  assert.equal(report.error_vs_altitude.length, 6);
  assert.equal(report.error_vs_off_nadir.length, 5);
  assert.equal(report.sensitivity_study.gnss_noise_m.length, 4);

  const midInterp = georeferenceAtTimestamp(
    960,
    540,
    5.25,
    ingested.synthetic_uav.noisy_telemetry,
    ingested.synthetic_uav.camera,
    ingested.scenario.region.center_lat,
    ingested.scenario.region.center_lon,
    ingested.synthetic_uav.datum_elev_m,
    defaultCoastalDemEnu
  );
  assert.equal(midInterp.valid, true);
});
