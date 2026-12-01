import unittest
from pathlib import Path

from disaster_ai.agents import run_langgraph_style_orchestration, verify_tool_grounding
from disaster_ai.ingestion import load_geojson_roads

ROOT = Path(__file__).resolve().parents[2]


class TestM6Agents(unittest.TestCase):
    def test_six_agent_orchestration_and_why_not_explainability(self) -> None:
        roads = load_geojson_roads(ROOT / "data/sample_coastal_corridor/osm_roads.geo.json")
        zones = [
            {
                "zone_id": "Z-01",
                "zone_name": "Harbor District",
                "severity_index": 0.80,
                "population_exposed": 1160,
                "vulnerability_index": 0.82,
                "road_accessible": True,
                "time_criticality": 0.90,
            },
            {
                "zone_id": "Z-03",
                "zone_name": "East Beach Estates",
                "severity_index": 0.94,
                "population_exposed": 1470,
                "vulnerability_index": 0.88,
                "road_accessible": False,
                "time_criticality": 0.85,
            },
            {
                "zone_id": "Z-04",
                "zone_name": "Bayou Industrial Spur",
                "severity_index": 0.62,
                "population_exposed": 340,
                "vulnerability_index": 0.45,
                "road_accessible": True,
                "time_criticality": 0.55,
            },
        ]
        state = run_langgraph_style_orchestration("coastal_surge_alpha", zones, roads, [])
        self.assertEqual(len(state.trace), 6)
        self.assertTrue(state.grounding_passed)
        self.assertEqual(state.rankings[0]["zone_id"], "Z-03")
        self.assertIn("Ranked #3", str(state.rankings[2]["why_not"]))

    def test_tool_grounding_rejects_hallucinated_ids(self) -> None:
        ok, rejected = verify_tool_grounding(
            ["Send crew to Z-77 via RD-99."],
            {"Z-01", "Z-03"},
            {"RD-01", "RD-04"},
        )
        self.assertFalse(ok)
        self.assertEqual(len(rejected), 2)


if __name__ == "__main__":
    unittest.main()
