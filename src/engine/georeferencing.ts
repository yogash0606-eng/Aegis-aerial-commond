import type {
  CameraDistortion,
  CameraIntrinsics,
  TelemetrySample,
} from '../types/disaster.ts';
import {
  applyBrownConradyDistortion,
  buildCameraBasisEnu,
  degToRad,
  enuToGeodetic,
  geodeticToEnu,
  interpolateTelemetry,
  normalize,
  type Vec3,
} from './mathGeo.ts';

export interface GeoreferenceInput {
  u_px: number;
  v_px: number;
  telemetry: TelemetrySample;
  intrinsics: CameraIntrinsics;
  refLat: number;
  refLon: number;
  datumElevM: number;
  demElevationEnu?: (xEnu: number, yEnu: number) => number;
  useAglOverride?: boolean;
}

export interface GeoreferenceOutput {
  lat: number;
  lon: number;
  elev_msl_m: number;
  enu_m: Vec3;
  slant_range_m: number;
  off_nadir_deg: number;
  valid: boolean;
  georef_error_estimate_m: number;
}

/**
 * Iterative fixed-point inversion of Brown-Conrady radial + tangential distortion.
 */
export function undistortPixel(
  uPx: number,
  vPx: number,
  intrinsics: CameraIntrinsics
): { xn: number; yn: number } {
  const xd = (uPx - intrinsics.cx) / intrinsics.fx;
  const yd = (vPx - intrinsics.cy) / intrinsics.fy;
  const d: CameraDistortion = intrinsics.distortion;

  let xn = xd;
  let yn = yd;
  for (let i = 0; i < 20; i++) {
    const { xd: estXd, yd: estYd } = applyBrownConradyDistortion(xn, yn, d);
    const dx = xd - estXd;
    const dy = yd - estYd;
    xn += dx;
    yn += dy;
    if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) break;
  }
  return { xn, yn };
}

/**
 * Default local coastal relief surface in ENU relative to datumElevM,
 * including WGS84 Earth-curvature drop so MSL terrain heights align exactly.
 */
export function defaultCoastalDemEnu(xEnu: number, yEnu: number): number {
  const relief = Math.max(0, 0.6 * Math.sin(xEnu / 180) + 0.4 * Math.cos(yEnu / 210));
  const curvatureDrop = (xEnu * xEnu + yEnu * yEnu) / (2.0 * 6378137.0);
  return relief - curvatureDrop;
}

/**
 * Propagates nominal GNSS + IMU + AGL uncertainties to horizontal meter uncertainty
 * using first-order geometric sensitivity at the solved slant range and off-nadir angle.
 */
export function estimateHorizontalUncertaintyM(
  slantRangeM: number,
  offNadirDeg: number,
  gnssSigmaM = 1.5,
  altSigmaM = 1.0,
  yawSigmaDeg = 0.8,
  pitchSigmaDeg = 0.4
): number {
  const theta = degToRad(Math.min(75, Math.max(0, offNadirDeg)));
  const sigmaGnss = Math.SQRT2 * gnssSigmaM;
  const sigmaAlt = altSigmaM * Math.tan(theta);
  const sigmaPitch = slantRangeM * degToRad(pitchSigmaDeg) / Math.max(0.25, Math.cos(theta));
  const sigmaYaw = slantRangeM * Math.sin(theta) * degToRad(yawSigmaDeg);
  return Number(
    Math.hypot(sigmaGnss, sigmaAlt, sigmaPitch, sigmaYaw).toFixed(2)
  );
}

/**
 * Full 3D georeferencing pipeline:
 * pixel -> Brown-Conrady undistort -> camera ray -> ENU gimbal/UAV rotation
 * -> iterative DEM/ground plane intersection -> WGS84 geodetic coordinates.
 */
export function georeferencePixel(input: GeoreferenceInput): GeoreferenceOutput {
  const {
    u_px,
    v_px,
    telemetry,
    intrinsics,
    refLat,
    refLon,
    datumElevM,
    demElevationEnu,
    useAglOverride = false,
  } = input;

  const { xn, yn } = undistortPixel(u_px, v_px, intrinsics);
  const rayCam = normalize({ x: xn, y: yn, z: 1.0 });

  const basis = buildCameraBasisEnu(
    telemetry.yaw_deg,
    telemetry.pitch_deg,
    telemetry.roll_deg
  );

  const rayEnu = normalize({
    x:
      rayCam.x * basis.right.x +
      rayCam.y * basis.down.x +
      rayCam.z * basis.forward.x,
    y:
      rayCam.x * basis.right.y +
      rayCam.y * basis.down.y +
      rayCam.z * basis.forward.y,
    z:
      rayCam.x * basis.right.z +
      rayCam.y * basis.down.z +
      rayCam.z * basis.forward.z,
  });

  // Camera position in ENU anchored at datumElevM
  const uavAltMsl = useAglOverride
    ? datumElevM + telemetry.alt_agl_m
    : telemetry.alt_msl_m;
  const camEnu = geodeticToEnu(
    telemetry.lat,
    telemetry.lon,
    uavAltMsl,
    refLat,
    refLon,
    datumElevM
  );

  // Must intersect downward
  if (rayEnu.z >= -0.05) {
    return {
      lat: telemetry.lat,
      lon: telemetry.lon,
      elev_msl_m: datumElevM,
      enu_m: { x: camEnu.x, y: camEnu.y, z: 0 },
      slant_range_m: 0,
      off_nadir_deg: 90,
      valid: false,
      georef_error_estimate_m: 999,
    };
  }

  // Iterative ray-DEM intersection (4 fixed-point iterations converge < 1 mm)
  let groundZEnu = 0;
  let hitEnu: Vec3 = { x: camEnu.x, y: camEnu.y, z: 0 };
  let t = 0;
  for (let iter = 0; iter < 5; iter++) {
    t = (groundZEnu - camEnu.z) / rayEnu.z;
    hitEnu = {
      x: camEnu.x + t * rayEnu.x,
      y: camEnu.y + t * rayEnu.y,
      z: groundZEnu,
    };
    if (demElevationEnu) {
      groundZEnu = demElevationEnu(hitEnu.x, hitEnu.y);
    } else {
      break;
    }
  }
  hitEnu.z = groundZEnu;

  const geo = enuToGeodetic(hitEnu, refLat, refLon, datumElevM);
  const offNadirDeg = Number(
    ((Math.acos(Math.min(1, Math.max(-1, -rayEnu.z))) * 180) / Math.PI).toFixed(2)
  );
  const errEst = estimateHorizontalUncertaintyM(t, offNadirDeg);

  return {
    lat: Number(geo.lat.toFixed(7)),
    lon: Number(geo.lon.toFixed(7)),
    elev_msl_m: Number(geo.alt.toFixed(2)),
    enu_m: hitEnu,
    slant_range_m: Number(t.toFixed(2)),
    off_nadir_deg: offNadirDeg,
    valid: true,
    georef_error_estimate_m: errEst,
  };
}

export function georeferenceAtTimestamp(
  uPx: number,
  vPx: number,
  elapsedS: number,
  telemetryStream: TelemetrySample[],
  intrinsics: CameraIntrinsics,
  refLat: number,
  refLon: number,
  datumElevM: number,
  demElevationEnu?: (xEnu: number, yEnu: number) => number
): GeoreferenceOutput {
  const sample = interpolateTelemetry(telemetryStream, elapsedS);
  return georeferencePixel({
    u_px: uPx,
    v_px: vPx,
    telemetry: sample,
    intrinsics,
    refLat,
    refLon,
    datumElevM,
    demElevationEnu,
  });
}
