import unittest
from pathlib import Path

from disaster_ai.ingestion import load_geojson_roads, load_resources
from disaster_ai.resource_planning import optimize_unit_dispatch
from disaster_ai.spatial import build_road_graph

ROOT = Path(__file__).resolve().parents[2]


class TestM5SpatialAndPlanning(unittest.TestCase):
    def test_road_graph_excludes_flooded_and_blocked_and_detects_isolation(self) -> None:
        roads = load_geojson_roads(ROOT / "data/sample_coastal_corridor/osm_roads.geo.json")
        graph = build_road_graph(roads)

        # East Beach Estates (Z-03: 29.2950, -94.7795) is road-isolated from Fire Station 1 (29.3052, -94.7890)
        z3_route = graph.shortest_path(29.3052, -94.7890, 29.2950, -94.7795)
        self.assertFalse(z3_route.reachable)

        # Opening RD-10 under What-If unlocks road access
        graph_whatif = build_road_graph(roads, {"RD-10": "open"})
        z3_unlocked = graph_whatif.shortest_path(29.3052, -94.7890, 29.2950, -94.7795)
        self.assertTrue(z3_unlocked.reachable)
        self.assertIn("RD-10", z3_unlocked.road_ids)

    def test_python_optimizer_routes_boats_to_isolated_zone(self) -> None:
        assets = load_resources(ROOT / "config/resources.json")
        zones = [
            {"zone_id": "Z-01", "need_score": 0.90, "demand_people": 40},
            {"zone_id": "Z-03", "need_score": 1.45, "demand_people": 50},
        ]
        reachability = {}
        for a in assets:
            for z in zones:
                if a["water_capable"]:
                    reachability[(a["id"], z["zone_id"])] = (True, 3.2, "water_corridor")
                else:
                    reachability[(a["id"], z["zone_id"])] = (
                        z["zone_id"] != "Z-03",
                        4.5,
                        "road",
                    )

        assignments = optimize_unit_dispatch(assets, zones, reachability)
        boat_to_z3 = [x for x in assignments if x.asset_id == "RES-BOAT-01" and x.zone_id == "Z-03"]
        self.assertEqual(len(boat_to_z3), 1)
        self.assertEqual(boat_to_z3[0].mode, "water_corridor")


if __name__ == "__main__":
    unittest.main()
