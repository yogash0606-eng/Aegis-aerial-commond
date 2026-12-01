import math
import unittest

from disaster_ai.georeferencing import (
    CameraIntrinsics,
    enu_to_geodetic,
    geodetic_to_enu,
    georeference_pixel,
)


class TestM3Georeferencing(unittest.TestCase):
    def test_nadir_and_oblique_projection(self) -> None:
        cam = CameraIntrinsics(
            width_px=1920,
            height_px=1080,
            fx=920.0,
            fy=920.0,
            cx=960.0,
            cy=540.0,
            k1=-0.042,
            k2=0.015,
            p1=0.0005,
            p2=-0.0004,
        )
        ref_lat, ref_lon, datum = 29.3013, -94.7977, 2.1

        # Nadir principal point should project directly below UAV
        lat, lon, alt = georeference_pixel(
            960.0, 540.0,
            ref_lat, ref_lon, datum + 120.0,
            yaw_deg=0.0, pitch_deg=-90.0, roll_deg=0.0,
            cam=cam, ref_lat=ref_lat, ref_lon=ref_lon, datum_elev_m=datum,
        )
        self.assertAlmostEqual(lat, ref_lat, places=6)
        self.assertAlmostEqual(lon, ref_lon, places=6)
        self.assertAlmostEqual(alt, datum, places=2)

        # 45 deg off-nadir looking East (yaw=90, pitch=-45) at 120m AGL -> ~120m East
        lat_e, lon_e, _ = georeference_pixel(
            960.0, 540.0,
            ref_lat, ref_lon, datum + 120.0,
            yaw_deg=90.0, pitch_deg=-45.0, roll_deg=0.0,
            cam=cam, ref_lat=ref_lat, ref_lon=ref_lon, datum_elev_m=datum,
        )
        e, n, _ = geodetic_to_enu(lat_e, lon_e, datum, ref_lat, ref_lon, datum)
        self.assertTrue(abs(e - 120.0) < 0.2)
        self.assertTrue(abs(n) < 0.2)
        back_lat, back_lon, _ = enu_to_geodetic(e, n, 0.0, ref_lat, ref_lon, datum)
        self.assertAlmostEqual(back_lat, lat_e, places=6)
        self.assertAlmostEqual(back_lon, lon_e, places=6)


if __name__ == "__main__":
    unittest.main()
