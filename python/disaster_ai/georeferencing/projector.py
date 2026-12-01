"""Pure-Python 3D ray-DEM georeferencing solver (WGS84 <-> ENU + Brown-Conrady)."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Optional, Tuple

WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)


@dataclass(frozen=True)
class CameraIntrinsics:
    width_px: int
    height_px: int
    fx: float
    fy: float
    cx: float
    cy: float
    k1: float = 0.0
    k2: float = 0.0
    p1: float = 0.0
    p2: float = 0.0
    k3: float = 0.0


def geodetic_to_ecef(lat_deg: float, lon_deg: float, alt_m: float) -> Tuple[float, float, float]:
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    sin_lon, cos_lon = math.sin(lon), math.cos(lon)
    n_val = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    return (
        (n_val + alt_m) * cos_lat * cos_lon,
        (n_val + alt_m) * cos_lat * sin_lon,
        (n_val * (1.0 - WGS84_E2) + alt_m) * sin_lat,
    )


def ecef_to_geodetic(x: float, y: float, z: float) -> Tuple[float, float, float]:
    p = math.hypot(x, y)
    lon = math.atan2(y, x)
    lat = math.atan2(z, p * (1.0 - WGS84_E2))
    alt = 0.0
    for _ in range(8):
        sin_lat = math.sin(lat)
        n_val = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
        alt = p / math.cos(lat) - n_val
        lat = math.atan2(z, p * (1.0 - WGS84_E2 * (n_val / (n_val + alt))))
    return math.degrees(lat), math.degrees(lon), alt


def geodetic_to_enu(
    lat_deg: float, lon_deg: float, alt_m: float, ref_lat: float, ref_lon: float, ref_alt: float
) -> Tuple[float, float, float]:
    px, py, pz = geodetic_to_ecef(lat_deg, lon_deg, alt_m)
    rx, ry, rz = geodetic_to_ecef(ref_lat, ref_lon, ref_alt)
    dx, dy, dz = px - rx, py - ry, pz - rz
    lat0, lon0 = math.radians(ref_lat), math.radians(ref_lon)
    sl, cl = math.sin(lat0), math.cos(lat0)
    so, co = math.sin(lon0), math.cos(lon0)
    return (
        -so * dx + co * dy,
        -sl * co * dx - sl * so * dy + cl * dz,
        cl * co * dx + cl * so * dy + sl * dz,
    )


def enu_to_geodetic(
    e: float, n: float, u: float, ref_lat: float, ref_lon: float, ref_alt: float
) -> Tuple[float, float, float]:
    rx, ry, rz = geodetic_to_ecef(ref_lat, ref_lon, ref_alt)
    lat0, lon0 = math.radians(ref_lat), math.radians(ref_lon)
    sl, cl = math.sin(lat0), math.cos(lat0)
    so, co = math.sin(lon0), math.cos(lon0)
    dx = -so * e - sl * co * n + cl * co * u
    dy = co * e - sl * so * n + cl * so * u
    dz = cl * n + sl * u
    return ecef_to_geodetic(rx + dx, ry + dy, rz + dz)


def undistort_pixel(u_px: float, v_px: float, cam: CameraIntrinsics) -> Tuple[float, float]:
    xd = (u_px - cam.cx) / cam.fx
    yd = (v_px - cam.cy) / cam.fy
    xn, yn = xd, yd
    for _ in range(20):
        r2 = xn * xn + yn * yn
        r4 = r2 * r2
        radial = 1.0 + cam.k1 * r2 + cam.k2 * r4 + cam.k3 * r4 * r2
        ex = xn * radial + 2.0 * cam.p1 * xn * yn + cam.p2 * (r2 + 2.0 * xn * xn)
        ey = yn * radial + cam.p1 * (r2 + 2.0 * yn * yn) + 2.0 * cam.p2 * xn * yn
        dx, dy = xd - ex, yd - ey
        xn += dx
        yn += dy
        if abs(dx) < 1e-12 and abs(dy) < 1e-12:
            break
    return xn, yn


def georeference_pixel(
    u_px: float,
    v_px: float,
    uav_lat: float,
    uav_lon: float,
    uav_alt_msl: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    cam: CameraIntrinsics,
    ref_lat: float,
    ref_lon: float,
    datum_elev_m: float,
    dem_fn: Optional[Callable[[float, float], float]] = None,
) -> Tuple[float, float, float]:
    xn, yn = undistort_pixel(u_px, v_px, cam)
    rlen = math.sqrt(xn * xn + yn * yn + 1.0)
    rx_c, ry_c, rz_c = xn / rlen, yn / rlen, 1.0 / rlen

    yaw, pitch, roll = math.radians(yaw_deg), math.radians(pitch_deg), math.radians(roll_deg)
    hf = (math.sin(yaw), math.cos(yaw), 0.0)
    hr = (math.cos(yaw), -math.sin(yaw), 0.0)
    cp, sp = math.cos(pitch), math.sin(pitch)
    fwd0 = (cp * hf[0], cp * hf[1], sp)
    down0 = (
        fwd0[1] * hr[2] - fwd0[2] * hr[1],
        fwd0[2] * hr[0] - fwd0[0] * hr[2],
        fwd0[0] * hr[1] - fwd0[1] * hr[0],
    )
    cr, sr = math.cos(roll), math.sin(roll)
    right = (
        cr * hr[0] + sr * down0[0],
        cr * hr[1] + sr * down0[1],
        cr * hr[2] + sr * down0[2],
    )
    down = (
        -sr * hr[0] + cr * down0[0],
        -sr * hr[1] + cr * down0[1],
        -sr * hr[2] + cr * down0[2],
    )

    ray = (
        rx_c * right[0] + ry_c * down[0] + rz_c * fwd0[0],
        rx_c * right[1] + ry_c * down[1] + rz_c * fwd0[1],
        rx_c * right[2] + ry_c * down[2] + rz_c * fwd0[2],
    )
    if ray[2] >= -0.05:
        raise ValueError("Ray does not intersect ground plane")

    cx_e, cy_e, cz_e = geodetic_to_enu(uav_lat, uav_lon, uav_alt_msl, ref_lat, ref_lon, datum_elev_m)
    gz = 0.0
    hx, hy = cx_e, cy_e
    for _ in range(5):
        t = (gz - cz_e) / ray[2]
        hx = cx_e + t * ray[0]
        hy = cy_e + t * ray[1]
        if dem_fn is not None:
            gz = dem_fn(hx, hy)
        else:
            break
    return enu_to_geodetic(hx, hy, gz, ref_lat, ref_lon, datum_elev_m)
