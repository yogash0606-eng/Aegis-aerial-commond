"""Penalized OSM road network routing, shortest/safest path selection, and isolated-zone detection."""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


@dataclass(frozen=True)
class RoadEdge:
    road_id: str
    name: str
    to_node: str
    length_m: float
    speed_kmh: float
    status: str  # open | degraded | flooded | blocked


@dataclass(frozen=True)
class RouteOutcome:
    reachable: bool
    distance_m: float
    travel_time_min: float
    road_ids: Tuple[str, ...]
    uses_degraded: bool


class RoadGraph:
    def __init__(self) -> None:
        self.nodes: Dict[str, Tuple[float, float]] = {}  # node_id -> (lat, lon)
        self.adj: Dict[str, List[RoadEdge]] = {}

    @staticmethod
    def _node_key(lon: float, lat: float) -> str:
        return f"{lon:.4f},{lat:.4f}"

    def add_road(self, road: Dict[str, object]) -> None:
        coords = road.get("coordinates") or []
        if not isinstance(coords, list) or len(coords) < 2:
            return
        road_id = str(road["id"])
        name = str(road["name"])
        speed_kmh = float(road["speed_kmh"])
        status = str(road["status"])

        for i in range(len(coords) - 1):
            start = coords[i]
            end = coords[i + 1]
            u = self._node_key(float(start[0]), float(start[1]))
            v = self._node_key(float(end[0]), float(end[1]))
            self.nodes.setdefault(u, (float(start[1]), float(start[0])))
            self.nodes.setdefault(v, (float(end[1]), float(end[0])))
            seg_len = max(10.0, haversine_distance_m(float(start[1]), float(start[0]), float(end[1]), float(end[0])))
            self.adj.setdefault(u, []).append(RoadEdge(road_id, name, v, seg_len, speed_kmh, status))
            self.adj.setdefault(v, []).append(RoadEdge(road_id, name, u, seg_len, speed_kmh, status))

    def nearest_node(self, lat: float, lon: float) -> Tuple[str, float]:
        best_id = ""
        best_dist = float("inf")
        for nid, (nlat, nlon) in self.nodes.items():
            d = haversine_distance_m(lat, lon, nlat, nlon)
            if d < best_dist:
                best_dist = d
                best_id = nid
        return best_id, best_dist

    def shortest_path(
        self,
        from_lat: float,
        from_lon: float,
        to_lat: float,
        to_lon: float,
        policy: str = "fastest",
    ) -> RouteOutcome:
        start_id, start_snap = self.nearest_node(from_lat, from_lon)
        end_id, end_snap = self.nearest_node(to_lat, to_lon)
        if not start_id or not end_id:
            return RouteOutcome(False, float("inf"), float("inf"), (), False)

        dist: Dict[str, float] = {nid: float("inf") for nid in self.nodes}
        dist[start_id] = 0.0
        prev: Dict[str, Tuple[str, RoadEdge, float]] = {}
        heap: List[Tuple[float, str]] = [(0.0, start_id)]

        while heap:
            cost, cur = heapq.heappop(heap)
            if cost > dist[cur]:
                continue
            if cur == end_id:
                break
            for edge in self.adj.get(cur, []):
                if edge.status in ("blocked", "flooded"):
                    continue
                base_min = (edge.length_m / 1000.0 / max(10.0, edge.speed_kmh)) * 60.0
                if edge.status == "degraded":
                    t_min = base_min * 2.25
                    edge_cost = t_min * (2.4 if policy == "safest" else 1.0)
                else:
                    t_min = base_min
                    edge_cost = base_min
                alt = cost + edge_cost
                if alt < dist[edge.to_node]:
                    dist[edge.to_node] = alt
                    prev[edge.to_node] = (cur, edge, t_min)
                    heapq.heappush(heap, (alt, edge.to_node))

        if math.isinf(dist[end_id]):
            return RouteOutcome(False, float("inf"), float("inf"), (), False)

        chain: List[Tuple[RoadEdge, float]] = []
        cursor = end_id
        while cursor != start_id and cursor in prev:
            p_node, edge, t_min = prev[cursor]
            chain.append((edge, t_min))
            cursor = p_node
        chain.reverse()

        total_dist = start_snap + end_snap + sum(e.length_m for e, _ in chain)
        total_time = ((start_snap + end_snap) / 1000.0 / 35.0) * 60.0 + sum(t for _, t in chain) + 0.8
        uses_degraded = any(e.status == "degraded" for e, _ in chain)
        return RouteOutcome(
            True,
            round(total_dist, 1),
            round(total_time, 2),
            tuple(e.road_id for e, _ in chain),
            uses_degraded,
        )


def build_road_graph(
    roads: List[Dict[str, object]],
    status_overrides: Optional[Dict[str, str]] = None,
) -> RoadGraph:
    graph = RoadGraph()
    overrides = status_overrides or {}
    for road in roads:
        copy = dict(road)
        rid = str(copy["id"])
        if rid in overrides:
            copy["status"] = overrides[rid]
        graph.add_road(copy)
    return graph
