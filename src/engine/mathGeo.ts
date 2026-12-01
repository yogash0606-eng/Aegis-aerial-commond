import type { CameraDistortion, CameraIntrinsics, TelemetrySample } from '../types/disaster.ts';

const WGS84_A = 6378137.0;
const WGS84_F = 1.0 / 298.257223563;
const WGS84_E2 = WGS84_F * (2.0 - WGS84_F);
const DEG_TO_RAD = Math.PI / 180.0;
const RAD_TO_DEG = 180.0 / Math.PI;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraBasisEnu {
  right: Vec3;
  down: Vec3;
  forward: Vec3;
}

export function degToRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-12) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function geodeticToEcef(latDeg: number, lonDeg: number, altM: number): Vec3 {
  const lat = degToRad(latDeg);
  const lon = degToRad(lonDeg);
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const N = WGS84_A / Math.sqrt(1.0 - WGS84_E2 * sinLat * sinLat);
  return {
    x: (N + altM) * cosLat * cosLon,
    y: (N + altM) * cosLat * sinLon,
    z: (N * (1.0 - WGS84_E2) + altM) * sinLat,
  };
}

export function ecefToGeodetic(ecef: Vec3): { lat: number; lon: number; alt: number } {
  const { x, y, z } = ecef;
  const p = Math.hypot(x, y);
  const lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1.0 - WGS84_E2));
  let alt = 0;
  for (let i = 0; i < 8; i++) {
    const sinLat = Math.sin(lat);
    const N = WGS84_A / Math.sqrt(1.0 - WGS84_E2 * sinLat * sinLat);
    alt = p / Math.cos(lat) - N;
    lat = Math.atan2(z, p * (1.0 - WGS84_E2 * (N / (N + alt))));
  }
  return {
    lat: radToDeg(lat),
    lon: radToDeg(lon),
    alt,
  };
}

export function geodeticToEnu(
  latDeg: number,
  lonDeg: number,
  altM: number,
  refLatDeg: number,
  refLonDeg: number,
  refAltM: number
): Vec3 {
  const p = geodeticToEcef(latDeg, lonDeg, altM);
  const r = geodeticToEcef(refLatDeg, refLonDeg, refAltM);
  const dx = p.x - r.x;
  const dy = p.y - r.y;
  const dz = p.z - r.z;

  const lat0 = degToRad(refLatDeg);
  const lon0 = degToRad(refLonDeg);
  const sinLat = Math.sin(lat0);
  const cosLat = Math.cos(lat0);
  const sinLon = Math.sin(lon0);
  const cosLon = Math.cos(lon0);

  return {
    x: -sinLon * dx + cosLon * dy,
    y: -sinLat * cosLon * dx - sinLat * sinLon * dy + cosLat * dz,
    z: cosLat * cosLon * dx + cosLat * sinLon * dy + sinLat * dz,
  };
}

export function enuToGeodetic(
  enu: Vec3,
  refLatDeg: number,
  refLonDeg: number,
  refAltM: number
): { lat: number; lon: number; alt: number } {
  const r = geodeticToEcef(refLatDeg, refLonDeg, refAltM);
  const lat0 = degToRad(refLatDeg);
  const lon0 = degToRad(refLonDeg);
  const sinLat = Math.sin(lat0);
  const cosLat = Math.cos(lat0);
  const sinLon = Math.sin(lon0);
  const cosLon = Math.cos(lon0);

  const dx = -sinLon * enu.x - sinLat * cosLon * enu.y + cosLat * cosLon * enu.z;
  const dy = cosLon * enu.x - sinLat * sinLon * enu.y + cosLat * sinLon * enu.z;
  const dz = cosLat * enu.y + sinLat * enu.z;

  return ecefToGeodetic({
    x: r.x + dx,
    y: r.y + dy,
    z: r.z + dz,
  });
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = degToRad(lat2 - lat1);
  const dLon = degToRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(degToRad(lat1)) * Math.cos(degToRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * WGS84_A * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Constructs orthonormal camera basis [right, down, forward] in ENU coordinates.
 * yawDeg: 0 = North, 90 = East
 * pitchDeg: -90 = straight down nadir, 0 = horizontal
 * rollDeg: bank angle around optical axis
 */
export function buildCameraBasisEnu(
  yawDeg: number,
  pitchDeg: number,
  rollDeg: number
): CameraBasisEnu {
  const yaw = degToRad(yawDeg);
  const pitch = degToRad(pitchDeg);
  const roll = degToRad(rollDeg);

  const hFwd: Vec3 = { x: Math.sin(yaw), y: Math.cos(yaw), z: 0 };
  const hRight: Vec3 = { x: Math.cos(yaw), y: -Math.sin(yaw), z: 0 };

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const forward0: Vec3 = {
    x: cosP * hFwd.x,
    y: cosP * hFwd.y,
    z: sinP,
  };

  // down0 = forward0 x right0 so right0 x down0 = forward0
  const down0: Vec3 = {
    x: forward0.y * hRight.z - forward0.z * hRight.y,
    y: forward0.z * hRight.x - forward0.x * hRight.z,
    z: forward0.x * hRight.y - forward0.y * hRight.x,
  };

  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  const right: Vec3 = {
    x: cosR * hRight.x + sinR * down0.x,
    y: cosR * hRight.y + sinR * down0.y,
    z: cosR * hRight.z + sinR * down0.z,
  };
  const down: Vec3 = {
    x: -sinR * hRight.x + cosR * down0.x,
    y: -sinR * hRight.y + cosR * down0.y,
    z: -sinR * hRight.z + cosR * down0.z,
  };

  return {
    right: normalize(right),
    down: normalize(down),
    forward: normalize(forward0),
  };
}

export function applyBrownConradyDistortion(
  xn: number,
  yn: number,
  d: CameraDistortion
): { xd: number; yd: number } {
  const r2 = xn * xn + yn * yn;
  const r4 = r2 * r2;
  const r6 = r4 * r2;
  const radial = 1.0 + d.k1 * r2 + d.k2 * r4 + d.k3 * r6;
  const xd = xn * radial + 2.0 * d.p1 * xn * yn + d.p2 * (r2 + 2.0 * xn * xn);
  const yd = yn * radial + d.p1 * (r2 + 2.0 * yn * yn) + 2.0 * d.p2 * xn * yn;
  return { xd, yd };
}

export function projectEnuPointToPixel(
  pointEnu: Vec3,
  cameraPosEnu: Vec3,
  basis: CameraBasisEnu,
  intrinsics: CameraIntrinsics
): { u: number; v: number; depth: number; inView: boolean } {
  const rel: Vec3 = {
    x: pointEnu.x - cameraPosEnu.x,
    y: pointEnu.y - cameraPosEnu.y,
    z: pointEnu.z - cameraPosEnu.z,
  };
  const xc = dot(rel, basis.right);
  const yc = dot(rel, basis.down);
  const zc = dot(rel, basis.forward);

  if (zc <= 1.0) {
    return { u: -1, v: -1, depth: zc, inView: false };
  }

  const xn = xc / zc;
  const yn = yc / zc;
  const { xd, yd } = applyBrownConradyDistortion(xn, yn, intrinsics.distortion);

  const u = intrinsics.fx * xd + intrinsics.cx;
  const v = intrinsics.fy * yd + intrinsics.cy;
  const inView =
    u >= 0 && u <= intrinsics.width_px && v >= 0 && v <= intrinsics.height_px;

  return { u, v, depth: zc, inView };
}

export function unwrapAngleLerpDeg(aDeg: number, bDeg: number, t: number): number {
  let diff = ((bDeg - aDeg + 540) % 360) - 180;
  return (((aDeg + diff * t) % 360) + 360) % 360;
}

export function interpolateTelemetry(
  samples: TelemetrySample[],
  targetElapsedS: number
): TelemetrySample {
  if (samples.length === 0) {
    throw new Error('Cannot interpolate empty telemetry stream');
  }
  if (targetElapsedS <= samples[0].elapsed_s) return samples[0];
  if (targetElapsedS >= samples[samples.length - 1].elapsed_s) {
    return samples[samples.length - 1];
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].elapsed_s <= targetElapsedS) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-9, b.elapsed_s - a.elapsed_s);
  const t = (targetElapsedS - a.elapsed_s) / span;

  return {
    frame_id: Math.round(a.frame_id + (b.frame_id - a.frame_id) * t),
    timestamp: new Date(
      Date.parse(a.timestamp) +
        (Date.parse(b.timestamp) - Date.parse(a.timestamp)) * t
    ).toISOString(),
    elapsed_s: targetElapsedS,
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    alt_msl_m: a.alt_msl_m + (b.alt_msl_m - a.alt_msl_m) * t,
    alt_agl_m: a.alt_agl_m + (b.alt_agl_m - a.alt_agl_m) * t,
    yaw_deg: unwrapAngleLerpDeg(a.yaw_deg, b.yaw_deg, t),
    pitch_deg: a.pitch_deg + (b.pitch_deg - a.pitch_deg) * t,
    roll_deg: a.roll_deg + (b.roll_deg - a.roll_deg) * t,
    source_format: a.source_format,
  };
}
