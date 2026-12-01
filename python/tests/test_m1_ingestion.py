import unittest
from pathlib import Path

from disaster_ai.ingestion import (
    HyperspectralMaterialLayerStub,
    SarBackscatterLayerStub,
    load_geojson_facilities,
    load_geojson_roads,
    load_population_grid,
    load_resources,
    parse_csv_telemetry,
    parse_srt_telemetry,
)

ROOT = Path(__file__).resolve().parents[2]


class TestM1Ingestion(unittest.TestCase):
    def test_bundled_coastal_corridor_loads(self) -> None:
        roads = load_geojson_roads(ROOT / "data/sample_coastal_corridor/osm_roads.geo.json")
        facilities = load_geojson_facilities(ROOT / "data/sample_coastal_corridor/facilities.geo.json")
        pop = load_population_grid(ROOT / "data/sample_coastal_corridor/population_grid.json")
        resources = load_resources(ROOT / "config/resources.json")

        self.assertEqual(len(roads), 14)
        self.assertEqual(len(facilities), 6)
        self.assertEqual(len(pop), 12)
        self.assertEqual(len(resources), 5)
        self.assertTrue(all(r["length_m"] > 0 for r in roads))
        self.assertEqual(pop[0]["source_label"], "SYNTHETIC_WORLDPOP_PROXY")

    def test_telemetry_parsers_and_sensor_stubs(self) -> None:
        csv_sample = (
            "frame_id,timestamp,elapsed_s,lat,lon,alt_msl_m,alt_agl_m,yaw_deg,pitch_deg,roll_deg\n"
            "0,2026-11-30T14:15:00.000Z,0.0,29.3025,-94.815,122.1,120.0,62.5,-65.0,1.2\n"
        )
        srt_sample = (
            "1\n00:00:00,000 --> 00:00:00,500\n"
            "FrameCnt: 0, 2026-11-30T14:15:00.000Z\n"
            "[latitude: 29.3025] [longitude: -94.815] [alt_msl: 122.1] [alt_agl: 120.0] "
            "[yaw: 62.5] [pitch: -65.0] [roll: 1.2]\n"
        )
        csv_rows = parse_csv_telemetry(csv_sample)
        srt_rows = parse_srt_telemetry(srt_sample)
        self.assertEqual(len(csv_rows), 1)
        self.assertEqual(len(srt_rows), 1)
        self.assertAlmostEqual(csv_rows[0].lat, srt_rows[0].lat, places=4)

        sar = SarBackscatterLayerStub(acquisition_time="2026-11-30T14:15:00.000Z")
        hyp = HyperspectralMaterialLayerStub()
        self.assertEqual(sar.status, "STUB_INTERFACE_READY")
        self.assertEqual(hyp.spectral_bands, 239)


if __name__ == "__main__":
    unittest.main()
