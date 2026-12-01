import json
import unittest

from disaster_ai.outputs import CSV_COLUMNS, detections_to_csv, detections_to_geojson, dump_geojson
from disaster_ai.perception import ByteTracker, FrameDetection


class TestM2Perception(unittest.TestCase):
    def test_bytetrack_two_stage_association(self) -> None:
        tracker = ByteTracker()
        f0 = tracker.update(
            0,
            [
                FrameDetection("d0", 0, "2026-11-30T14:15:00Z", "building", 0.88, (200, 200, 320, 300), "major"),
            ],
        )
        self.assertEqual(len(f0), 1)
        tid = f0[0].track_id

        # Low-confidence detection in frame 1 should be recovered under the same track_id
        f1 = tracker.update(
            1,
            [
                FrameDetection("d1", 1, "2026-11-30T14:15:00.5Z", "building", 0.30, (205, 204, 325, 304), "major"),
            ],
        )
        self.assertEqual(len(f1), 1)
        self.assertEqual(f1[0].track_id, tid)
        self.assertTrue(f1[0].low_conf_recovered)

    def test_geojson_and_csv_schemas(self) -> None:
        records = [
            {
                "id": "DET-001",
                "class": "building",
                "confidence": 0.91,
                "bbox_px": [100, 120, 240, 260],
                "latitude": 29.3085,
                "longitude": -94.7945,
                "timestamp": "2026-11-30T14:15:00Z",
                "frame_id": 0,
                "track_id": 1,
                "damage_level": "major",
                "source": "UAV",
                "georef_error_estimate": 6.4,
            }
        ]
        fc = detections_to_geojson(records)
        self.assertEqual(fc["type"], "FeatureCollection")
        self.assertEqual(len(fc["features"]), 1)
        parsed = json.loads(dump_geojson(records))
        self.assertEqual(parsed["features"][0]["properties"]["track_id"], 1)

        csv_text = detections_to_csv(records)
        lines = csv_text.strip().splitlines()
        self.assertEqual(lines[0], ",".join(CSV_COLUMNS))
        self.assertEqual(len(lines), 2)


if __name__ == "__main__":
    unittest.main()
