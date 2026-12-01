import type {
  CameraIntrinsics,
  DamageLevel,
  GroundTruthObject,
  ObjectClass,
  ScenarioConfig,
  SyntheticFrameObservation,
  SyntheticScenarioBundle,
  TelemetrySample,
} from '../types/disaster.ts';
import {
  buildCameraBasisEnu,
  enuToGeodetic,
  geodeticToEnu,
  projectEnuPointToPixel,
  type Vec3,
} from './mathGeo.ts';

export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  normal(mean = 0, std = 1): number {
    const u1 = Math.max(1e-12, this.next());
    const u2 = this.next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * std;
  }

  pick<T>(items: T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

function formatSrtTime(seconds: number): string {
  const msTotal = Math.round(seconds * 1000);
  const hrs = Math.floor(msTotal / 3600000);
  const mins = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
    secs
  ).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSyntheticUavScenario(
  scenario: ScenarioConfig,
  camera: CameraIntrinsics
): SyntheticScenarioBundle {
  const rng = new SeededRandom(scenario.uav_flight.seed);
  const refLat = scenario.region.center_lat;
  const refLon = scenario.region.center_lon;
  const datumElev = scenario.region.datum_elev_m;

  // 1. Place ground-truth objects across the 6 coastal zones
  const gtObjects: GroundTruthObject[] = [];
  const classTemplates: Array<{
    cls: ObjectClass;
    w: number;
    l: number;
    h: number;
    damages: DamageLevel[];
  }> = [
    { cls: 'building', w: 18, l: 22, h: 9, damages: ['minor', 'major', 'destroyed', 'no_damage'] },
    { cls: 'vehicle', w: 2.2, l: 4.8, h: 1.7, damages: ['minor', 'major', 'no_damage'] },
    { cls: 'person', w: 1.0, l: 1.0, h: 1.75, damages: ['major', 'minor'] },
    { cls: 'flooded_area', w: 28, l: 24, h: 0.4, damages: ['major', 'destroyed'] },
    { cls: 'blocked_road', w: 12, l: 9, h: 2.2, damages: ['destroyed', 'major'] },
  ];

  let objIndex = 1;
  for (const zone of scenario.zones) {
    const zoneEnu = geodeticToEnu(zone.center_lat, zone.center_lon, datumElev, refLat, refLon, datumElev);
    const countInZone = 8; // 6 zones * 8 = 48 ground-truth targets
    for (let i = 0; i < countInZone; i++) {
      const tpl = classTemplates[(objIndex + i) % classTemplates.length];
      const angle = rng.next() * 2 * Math.PI;
      const radius = 15 + rng.next() * (zone.radius_m * 0.42);
      const x = zoneEnu.x + Math.cos(angle) * radius;
      const y = zoneEnu.y + Math.sin(angle) * radius;
      const localRelief = Math.max(0, 0.6 * Math.sin(x / 180) + 0.4 * Math.cos(y / 210));
      const curvatureDrop = (x * x + y * y) / (2.0 * 6378137.0);
      const geo = enuToGeodetic(
        { x, y, z: localRelief - curvatureDrop },
        refLat,
        refLon,
        datumElev
      );

      // Bias Harbor District & East Beach & Pelican Causeway toward higher damage
      let dmg = rng.pick(tpl.damages);
      if ((zone.id === 'Z-01' || zone.id === 'Z-02' || zone.id === 'Z-03') && tpl.cls === 'building') {
        dmg = rng.next() < 0.68 ? rng.pick(['major', 'destroyed']) : 'minor';
      }

      gtObjects.push({
        gt_id: `GT-${String(objIndex).padStart(3, '0')}`,
        zone_id: zone.id,
        object_class: tpl.cls,
        damage_level: dmg,
        lat: Number(geo.lat.toFixed(7)),
        lon: Number(geo.lon.toFixed(7)),
        elev_msl_m: Number(geo.alt.toFixed(3)),
        width_m: tpl.w,
        length_m: tpl.l,
        height_m: tpl.h,
        is_synthetic: true,
      });
      objIndex++;
    }
  }

  // 2. Build smooth multi-leg coastal patrol trajectory covering all 6 zones
  const waypointsEnu = [
    geodeticToEnu(29.3025, -94.8150, datumElev, refLat, refLon, datumElev), // Pelican approach
    geodeticToEnu(29.3050, -94.8080, datumElev, refLat, refLon, datumElev), // Causeway
    geodeticToEnu(29.3088, -94.7950, datumElev, refLat, refLon, datumElev), // Harbor
    geodeticToEnu(29.3110, -94.7810, datumElev, refLat, refLon, datumElev), // Medical Quarter
    geodeticToEnu(29.2950, -94.7795, datumElev, refLat, refLon, datumElev), // East Beach
    geodeticToEnu(29.2885, -94.7960, datumElev, refLat, refLon, datumElev), // South Seawall
    geodeticToEnu(29.2975, -94.8065, datumElev, refLat, refLon, datumElev), // Bayou Industrial
  ];

  const frameCount = scenario.uav_flight.frame_count;
  const fps = scenario.uav_flight.fps;
  const startMs = Date.parse(scenario.uav_flight.start_time_iso);
  const nominalAgl = scenario.uav_flight.nominal_agl_m;
  const nominalPitch = -90.0 + scenario.uav_flight.nominal_off_nadir_deg;

  const gtTelemetry: TelemetrySample[] = [];
  const noisyTelemetry: TelemetrySample[] = [];
  const observations: SyntheticFrameObservation[] = [];

  for (let f = 0; f < frameCount; f++) {
    const u = f / Math.max(1, frameCount - 1);
    const segFloat = u * (waypointsEnu.length - 1);
    const segIdx = Math.min(waypointsEnu.length - 2, Math.floor(segFloat));
    const localT = segFloat - segIdx;
    const wA = waypointsEnu[segIdx];
    const wB = waypointsEnu[segIdx + 1];

    const uavX = wA.x + (wB.x - wA.x) * localT;
    const uavY = wA.y + (wB.y - wA.y) * localT;
    const agl = nominalAgl + 8.0 * Math.sin(u * Math.PI * 2);
    const uavZ = agl; // ENU relative to datumElev

    const dx = wB.x - wA.x;
    const dy = wB.y - wA.y;
    const headingDeg = (((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360;
    const pitchDeg = nominalPitch + 3.5 * Math.sin(u * Math.PI * 3);
    const rollDeg = 1.8 * Math.cos(u * Math.PI * 4);

    const uavGeo = enuToGeodetic({ x: uavX, y: uavY, z: uavZ }, refLat, refLon, datumElev);
    const elapsedS = Number((f / fps).toFixed(3));
    const timestamp = new Date(startMs + elapsedS * 1000).toISOString();

    const gtSample: TelemetrySample = {
      frame_id: f,
      timestamp,
      elapsed_s: elapsedS,
      lat: Number(uavGeo.lat.toFixed(7)),
      lon: Number(uavGeo.lon.toFixed(7)),
      alt_msl_m: Number(uavGeo.alt.toFixed(3)),
      alt_agl_m: Number(agl.toFixed(2)),
      yaw_deg: Number(headingDeg.toFixed(3)),
      pitch_deg: Number(pitchDeg.toFixed(3)),
      roll_deg: Number(rollDeg.toFixed(3)),
      source_format: 'SYNTHETIC_GT',
    };
    gtTelemetry.push(gtSample);

    // Inject realistic GNSS + IMU sensor noise for simulated field telemetry
    const np = scenario.uav_flight.noise_profile;
    const noisyGeo = enuToGeodetic(
      {
        x: uavX + rng.normal(0, np.gnss_sigma_m),
        y: uavY + rng.normal(0, np.gnss_sigma_m),
        z: uavZ + rng.normal(0, np.alt_sigma_m),
      },
      refLat,
      refLon,
      datumElev
    );

    const noisySample: TelemetrySample = {
      frame_id: f,
      timestamp,
      elapsed_s: elapsedS,
      lat: Number(noisyGeo.lat.toFixed(7)),
      lon: Number(noisyGeo.lon.toFixed(7)),
      alt_msl_m: Number(noisyGeo.alt.toFixed(2)),
      alt_agl_m: Number((noisyGeo.alt - datumElev).toFixed(2)),
      yaw_deg: Number((((headingDeg + rng.normal(0, np.yaw_sigma_deg)) % 360 + 360) % 360).toFixed(3)),
      pitch_deg: Number((pitchDeg + rng.normal(0, np.pitch_sigma_deg)).toFixed(3)),
      roll_deg: Number((rollDeg + rng.normal(0, np.roll_sigma_deg)).toFixed(3)),
      source_format: 'SRT',
    };
    noisyTelemetry.push(noisySample);

    // Project all ground-truth objects using the TRUE pose to generate exact pixel ground truth
    const camPosEnu: Vec3 = { x: uavX, y: uavY, z: agl };
    const basis = buildCameraBasisEnu(gtSample.yaw_deg, gtSample.pitch_deg, gtSample.roll_deg);

    for (const obj of gtObjects) {
      const objEnu = geodeticToEnu(obj.lat, obj.lon, obj.elev_msl_m, refLat, refLon, datumElev);
      const centerProj = projectEnuPointToPixel(objEnu, camPosEnu, basis, camera);
      if (!centerProj.inView) continue;

      const hw = obj.width_m / 2;
      const hl = obj.length_m / 2;
      const corners: Vec3[] = [
        { x: objEnu.x - hw, y: objEnu.y - hl, z: objEnu.z },
        { x: objEnu.x + hw, y: objEnu.y - hl, z: objEnu.z },
        { x: objEnu.x + hw, y: objEnu.y + hl, z: objEnu.z },
        { x: objEnu.x - hw, y: objEnu.y + hl, z: objEnu.z },
        { x: objEnu.x - hw, y: objEnu.y - hl, z: objEnu.z + obj.height_m },
        { x: objEnu.x + hw, y: objEnu.y + hl, z: objEnu.z + obj.height_m },
      ];

      let minX = camera.width_px;
      let minY = camera.height_px;
      let maxX = 0;
      let maxY = 0;
      let validCorners = 0;

      for (const c of corners) {
        const p = projectEnuPointToPixel(c, camPosEnu, basis, camera);
        if (p.depth > 1.0) {
          minX = Math.min(minX, p.u);
          minY = Math.min(minY, p.v);
          maxX = Math.max(maxX, p.u);
          maxY = Math.max(maxY, p.v);
          validCorners++;
        }
      }

      if (validCorners < 4) continue;

      const x1 = Math.max(0, Math.round(minX));
      const y1 = Math.max(0, Math.round(minY));
      const x2 = Math.min(camera.width_px, Math.round(maxX));
      const y2 = Math.min(camera.height_px, Math.round(maxY));
      if (x2 - x1 < 4 || y2 - y1 < 4) continue;

      observations.push({
        frame_id: f,
        timestamp,
        gt_id: obj.gt_id,
        object_class: obj.object_class,
        damage_level: obj.damage_level,
        bbox_px: [x1, y1, x2, y2],
        centroid_px: [Number(centerProj.u.toFixed(2)), Number(centerProj.v.toFixed(2))],
        gt_lat: obj.lat,
        gt_lon: obj.lon,
        gt_elev_msl_m: obj.elev_msl_m,
        off_nadir_deg: Number((90 + gtSample.pitch_deg).toFixed(2)),
        slant_range_m: Number(centerProj.depth.toFixed(2)),
      });
    }
  }

  // 3. Serialize SRT and CSV telemetry logs for realistic loader testing
  const srtLines: string[] = [];
  const csvLines: string[] = [
    'frame_id,timestamp,elapsed_s,lat,lon,alt_msl_m,alt_agl_m,yaw_deg,pitch_deg,roll_deg',
  ];

  for (let i = 0; i < noisyTelemetry.length; i++) {
    const s = noisyTelemetry[i];
    const t0 = formatSrtTime(s.elapsed_s);
    const t1 = formatSrtTime(s.elapsed_s + 1.0 / fps);
    srtLines.push(
      `${i + 1}\n${t0} --> ${t1}\nFrameCnt: ${s.frame_id}, ${s.timestamp}\n[latitude: ${s.lat}] [longitude: ${s.lon}] [alt_msl: ${s.alt_msl_m}] [alt_agl: ${s.alt_agl_m}] [yaw: ${s.yaw_deg}] [pitch: ${s.pitch_deg}] [roll: ${s.roll_deg}]\n`
    );
    csvLines.push(
      `${s.frame_id},${s.timestamp},${s.elapsed_s},${s.lat},${s.lon},${s.alt_msl_m},${s.alt_agl_m},${s.yaw_deg},${s.pitch_deg},${s.roll_deg}`
    );
  }

  return {
    scenario_id: scenario.scenario_id,
    seed: scenario.uav_flight.seed,
    is_synthetic: true,
    datum_elev_m: datumElev,
    camera,
    gt_telemetry: gtTelemetry,
    noisy_telemetry: noisyTelemetry,
    ground_truth_objects: gtObjects,
    frame_observations: observations,
    srt_content: srtLines.join('\n'),
    csv_content: csvLines.join('\n'),
  };
}
