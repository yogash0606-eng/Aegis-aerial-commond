import { haversineMeters } from './mathGeo.ts';
import type {
  FacilityFeature,
  IngestedScenarioData,
  PopulationCell,
  RoadSegment,
  ZoneConfig,
} from '../types/disaster.ts';

export type RoadStatus = RoadSegment['status'];

export interface SpatialOverrides {
  road_status_overrides?: Record<string, RoadStatus>;
}

export interface GraphNode {
  id: string;
  lat: number;
  lon: number;
}

export interface RouteResult {
  reachable: boolean;
  mode: 'road' | 'water_corridor' | 'unreachable';
  from_id: string;
  to_id: string;
  distance_m: number;
  travel_time_min: number;
  risk_score: number;
  road_ids: string[];
  road_names: string[];
  uses_degraded: boolean;
  /** Polyline coordinates in [lat, lon] order for Leaflet/UI rendering */
  coords: [number, number][];
}

export interface FacilityReachability {
  facility_id: string;
  facility_name: string;
  facility_type: FacilityFeature['facility_type'];
  reachable: boolean;
  distance_m: number;
  travel_time_min: number;
  road_ids: string[];
}

export interface ZoneSpatialProfile {
  zone_id: string;
  zone_name: string;
  center_lat: number;
  center_lon: number;
  radius_m: number;
  population_exposed: number;
  elderly_population: number;
  elderly_ratio: number;
  vulnerability_index: number;
  time_criticality: number;
  road_accessible: boolean;
  water_accessible: boolean;
  accessibility_status: 'open' | 'degraded' | 'water_only' | 'isolated';
  accessibility_penalty: number;
  isolation_reason: string;
  nearest_hospital: FacilityReachability | null;
  nearest_shelter: FacilityReachability | null;
  /** Best route from each base facility ID */
  routes_from_facility: Record<string, RouteResult>;
  safest_vs_fastest_delta_min: number;
}

export interface SpatialAnalysisReport {
  scenario_id: string;
  road_network_summary: {
    total_segments: number;
    open: number;
    degraded: number;
    flooded: number;
    blocked: number;
  };
  effective_roads: RoadSegment[];
  isolated_zone_ids: string[];
  zone_profiles: ZoneSpatialProfile[];
  critical_bottlenecks: Array<{
    road_id: string;
    name: string;
    status: RoadStatus;
    impact_note: string;
  }>;
}

interface InternalEdge {
  to: string;
  road_id: string;
  road_name: string;
  status: RoadStatus;
  length_m: number;
  speed_kmh: number;
  coords_lat_lon: [number, number][];
}

function nodeKey(lon: number, lat: number): string {
  return `${lon.toFixed(4)},${lat.toFixed(4)}`;
}

function effectiveEdgeCost(
  edge: InternalEdge,
  policy: 'fastest' | 'safest'
): { cost: number; timeMin: number; risk: number } {
  if (edge.status === 'blocked' || edge.status === 'flooded') {
    return { cost: Infinity, timeMin: Infinity, risk: 1.0 };
  }
  const baseMin = (edge.length_m / 1000 / Math.max(10, edge.speed_kmh)) * 60;
  if (edge.status === 'degraded') {
    const timeMin = baseMin * 2.25;
    const risk = 0.4;
    const cost = policy === 'safest' ? timeMin * 2.4 : timeMin;
    return { cost, timeMin, risk };
  }
  return { cost: baseMin, timeMin: baseMin, risk: 0.05 };
}

class RoadGraph {
  readonly nodes = new Map<string, GraphNode>();
  readonly adj = new Map<string, InternalEdge[]>();

  constructor(roads: RoadSegment[]) {
    for (const road of roads) {
      if (road.coordinates.length < 2) continue;
      for (let i = 0; i < road.coordinates.length - 1; i++) {
        const start = road.coordinates[i];
        const end = road.coordinates[i + 1];
        const u = nodeKey(start[0], start[1]);
        const v = nodeKey(end[0], end[1]);
        if (!this.nodes.has(u)) {
          this.nodes.set(u, { id: u, lat: start[1], lon: start[0] });
        }
        if (!this.nodes.has(v)) {
          this.nodes.set(v, { id: v, lat: end[1], lon: end[0] });
        }
        const segLen = Math.max(10, haversineMeters(start[1], start[0], end[1], end[0]));
        const fwdCoords: [number, number][] = [
          [start[1], start[0]],
          [end[1], end[0]],
        ];
        const revCoords: [number, number][] = [
          [end[1], end[0]],
          [start[1], start[0]],
        ];
        const forwardEdge: InternalEdge = {
          to: v,
          road_id: road.id,
          road_name: road.name,
          status: road.status,
          length_m: segLen,
          speed_kmh: road.speed_kmh,
          coords_lat_lon: fwdCoords,
        };
        const reverseEdge: InternalEdge = {
          to: u,
          road_id: road.id,
          road_name: road.name,
          status: road.status,
          length_m: segLen,
          speed_kmh: road.speed_kmh,
          coords_lat_lon: revCoords,
        };
        this.adj.set(u, [...(this.adj.get(u) ?? []), forwardEdge]);
        this.adj.set(v, [...(this.adj.get(v) ?? []), reverseEdge]);
      }
    }
  }

  nearestNodeId(lat: number, lon: number): { nodeId: string; snapDistM: number } {
    let bestId = '';
    let bestDist = Infinity;
    for (const [id, node] of this.nodes.entries()) {
      const d = haversineMeters(lat, lon, node.lat, node.lon);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return { nodeId: bestId, snapDistM: bestDist };
  }

  shortestPath(
    fromLat: number,
    fromLon: number,
    fromId: string,
    toLat: number,
    toLon: number,
    toId: string,
    policy: 'fastest' | 'safest',
    vehicleSpeedKmh?: number
  ): RouteResult {
    const startSnap = this.nearestNodeId(fromLat, fromLon);
    const endSnap = this.nearestNodeId(toLat, toLon);

    if (!startSnap.nodeId || !endSnap.nodeId) {
      return {
        reachable: false,
        mode: 'unreachable',
        from_id: fromId,
        to_id: toId,
        distance_m: Infinity,
        travel_time_min: Infinity,
        risk_score: 1,
        road_ids: [],
        road_names: [],
        uses_degraded: false,
        coords: [],
      };
    }

    const dist = new Map<string, number>();
    const prevEdge = new Map<string, { from: string; edge: InternalEdge; timeMin: number; risk: number }>();
    const visited = new Set<string>();

    for (const id of this.nodes.keys()) dist.set(id, Infinity);
    dist.set(startSnap.nodeId, 0);

    while (visited.size < this.nodes.size) {
      let current: string | null = null;
      let bestCost = Infinity;
      for (const [id, c] of dist.entries()) {
        if (!visited.has(id) && c < bestCost) {
          bestCost = c;
          current = id;
        }
      }
      if (!current || !Number.isFinite(bestCost)) break;
      if (current === endSnap.nodeId) break;
      visited.add(current);

      for (const edge of this.adj.get(current) ?? []) {
        if (visited.has(edge.to)) continue;
        const { cost, timeMin, risk } = effectiveEdgeCost(edge, policy);
        if (!Number.isFinite(cost)) continue;
        const alt = bestCost + cost;
        if (alt < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, alt);
          prevEdge.set(edge.to, { from: current, edge, timeMin, risk });
        }
      }
    }

    if (!Number.isFinite(dist.get(endSnap.nodeId) ?? Infinity)) {
      return {
        reachable: false,
        mode: 'unreachable',
        from_id: fromId,
        to_id: toId,
        distance_m: Infinity,
        travel_time_min: Infinity,
        risk_score: 1,
        road_ids: [],
        road_names: [],
        uses_degraded: false,
        coords: [],
      };
    }

    const chain: Array<{ edge: InternalEdge; timeMin: number; risk: number }> = [];
    let cursor = endSnap.nodeId;
    while (cursor !== startSnap.nodeId) {
      const step = prevEdge.get(cursor);
      if (!step) break;
      chain.push({ edge: step.edge, timeMin: step.timeMin, risk: step.risk });
      cursor = step.from;
    }
    chain.reverse();

    const coords: [number, number][] = [];
    if (startSnap.snapDistM > 5) coords.push([fromLat, fromLon]);
    let totalDist = startSnap.snapDistM + endSnap.snapDistM;
    let totalTimeMin = ((startSnap.snapDistM + endSnap.snapDistM) / 1000 / 35) * 60;
    let maxRisk = 0.05;
    let usesDegraded = false;
    const roadIds: string[] = [];
    const roadNames: string[] = [];

    for (const step of chain) {
      totalDist += step.edge.length_m;
      if (vehicleSpeedKmh) {
        const penalty = step.edge.status === 'degraded' ? 2.25 : 1.0;
        const effSpeed = Math.min(vehicleSpeedKmh, step.edge.speed_kmh);
        totalTimeMin += ((step.edge.length_m / 1000) / Math.max(10, effSpeed)) * 60 * penalty;
      } else {
        totalTimeMin += step.timeMin;
      }
      if (step.risk > maxRisk) maxRisk = step.risk;
      if (step.edge.status === 'degraded') usesDegraded = true;
      if (roadIds[roadIds.length - 1] !== step.edge.road_id) {
        roadIds.push(step.edge.road_id);
        roadNames.push(step.edge.road_name);
      }
      for (const pt of step.edge.coords_lat_lon) {
        const last = coords[coords.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          coords.push(pt);
        }
      }
    }
    if (endSnap.snapDistM > 5) coords.push([toLat, toLon]);
    if (coords.length === 0) coords.push([fromLat, fromLon], [toLat, toLon]);

    return {
      reachable: true,
      mode: 'road',
      from_id: fromId,
      to_id: toId,
      distance_m: Number(totalDist.toFixed(1)),
      travel_time_min: Number((totalTimeMin + 0.8).toFixed(2)), // +0.8 min dispatch scramble
      risk_score: Number(maxRisk.toFixed(2)),
      road_ids: roadIds,
      road_names: roadNames,
      uses_degraded: usesDegraded,
      coords,
    };
  }
}

function mapPopulationToZones(
  zones: ZoneConfig[],
  cells: PopulationCell[]
): Map<string, { population: number; elderly: number }> {
  const map = new Map<string, { population: number; elderly: number }>();
  for (const z of zones) map.set(z.id, { population: 0, elderly: 0 });

  for (const cell of cells) {
    let bestZoneId = zones[0]?.id ?? '';
    let bestDist = Infinity;
    for (const z of zones) {
      const d = haversineMeters(cell.lat, cell.lon, z.center_lat, z.center_lon);
      if (d < bestDist) {
        bestDist = d;
        bestZoneId = z.id;
      }
    }
    if (bestZoneId) {
      const cur = map.get(bestZoneId)!;
      cur.population += cell.population;
      cur.elderly += Math.round(cell.population * cell.elderly_ratio);
    }
  }
  return map;
}

export function computeWaterCorridorRoute(
  fromLat: number,
  fromLon: number,
  fromId: string,
  toLat: number,
  toLon: number,
  toId: string,
  speedKmh = 34
): RouteResult {
  const directDist = haversineMeters(fromLat, fromLon, toLat, toLon);
  const maritimeDist = directDist * 1.18; // realistic coastal harbor bend factor
  const travelMin = ((maritimeDist / 1000) / Math.max(10, speedKmh)) * 60 + 1.5; // +1.5 min launch
  return {
    reachable: true,
    mode: 'water_corridor',
    from_id: fromId,
    to_id: toId,
    distance_m: Number(maritimeDist.toFixed(1)),
    travel_time_min: Number(travelMin.toFixed(2)),
    risk_score: 0.25,
    road_ids: [],
    road_names: ['Coastal / Flooded Surge Corridor'],
    uses_degraded: false,
    coords: [
      [fromLat, fromLon],
      [(fromLat + toLat) / 2 + 0.0012, (fromLon + toLon) / 2 + 0.001],
      [toLat, toLon],
    ],
  };
}

export function runSpatialAnalysis(
  ingested: IngestedScenarioData,
  overrides: SpatialOverrides = {}
): SpatialAnalysisReport {
  const effectiveRoads: RoadSegment[] = ingested.roads.map((r) => ({
    ...r,
    status: overrides.road_status_overrides?.[r.id] ?? r.status,
  }));

  const graph = new RoadGraph(effectiveRoads);
  const popByZone = mapPopulationToZones(ingested.scenario.zones, ingested.population_grid);

  const uniqueBases = new Map<string, { id: string; name: string; lat: number; lon: number; waterCapable: boolean }>();
  for (const res of ingested.resources) {
    uniqueBases.set(res.base_facility_id, {
      id: res.base_facility_id,
      name: res.base_name,
      lat: res.base_lat,
      lon: res.base_lon,
      waterCapable: res.water_capable,
    });
  }

  const hospitals = ingested.facilities.filter((f) => f.facility_type === 'hospital');
  const shelters = ingested.facilities.filter((f) => f.facility_type === 'shelter');

  const zoneProfiles: ZoneSpatialProfile[] = ingested.scenario.zones.map((z) => {
    const popStats = popByZone.get(z.id) ?? { population: 0, elderly: 0 };
    const elderlyRatio = popStats.population > 0 ? popStats.elderly / popStats.population : 0;

    // Evaluate nearest hospital and shelter via road network
    const bestFacilityRoute = (candidates: FacilityFeature[]): FacilityReachability | null => {
      let best: FacilityReachability | null = null;
      for (const fac of candidates) {
        const route = graph.shortestPath(
          z.center_lat,
          z.center_lon,
          z.id,
          fac.lat,
          fac.lon,
          fac.id,
          'fastest'
        );
        if (!best || (route.reachable && (!best.reachable || route.travel_time_min < best.travel_time_min))) {
          best = {
            facility_id: fac.id,
            facility_name: fac.name,
            facility_type: fac.facility_type,
            reachable: route.reachable,
            distance_m: route.reachable ? route.distance_m : -1,
            travel_time_min: route.reachable ? route.travel_time_min : -1,
            road_ids: route.road_ids,
          };
        }
      }
      return best;
    };

    const nearestHospital = bestFacilityRoute(hospitals);
    const nearestShelter = bestFacilityRoute(shelters);

    const routesFromFacility: Record<string, RouteResult> = {};
    let anyRoadBaseReaches = false;
    let fastestRoadMin = Infinity;
    let safestRoadMin = Infinity;
    let usesDegradedOnly = false;

    for (const [facId, base] of uniqueBases.entries()) {
      const fastest = graph.shortestPath(
        base.lat,
        base.lon,
        facId,
        z.center_lat,
        z.center_lon,
        z.id,
        'fastest'
      );
      const safest = graph.shortestPath(
        base.lat,
        base.lon,
        facId,
        z.center_lat,
        z.center_lon,
        z.id,
        'safest'
      );
      routesFromFacility[facId] = fastest;
      if (fastest.reachable && !base.waterCapable) {
        anyRoadBaseReaches = true;
        if (fastest.travel_time_min < fastestRoadMin) {
          fastestRoadMin = fastest.travel_time_min;
          usesDegradedOnly = fastest.uses_degraded;
        }
        if (safest.reachable && safest.travel_time_min < safestRoadMin) {
          safestRoadMin = safest.travel_time_min;
        }
      }
    }

    // Coastal / flood corridor accessibility for rescue boats
    const waterAccessible = z.id === 'Z-01' || z.id === 'Z-02' || z.id === 'Z-03' || z.id === 'Z-06';
    const roadAccessible = anyRoadBaseReaches || Boolean(nearestHospital?.reachable);

    let accessibilityStatus: ZoneSpatialProfile['accessibility_status'] = 'open';
    let accessibilityPenalty = 1.0;
    let isolationReason = 'Connected to emergency response network via open primary corridors.';

    // Inspect roads directly touching zone center node for human-readable explanation
    const zSnap = graph.nearestNodeId(z.center_lat, z.center_lon);
    const incidentEdges = graph.adj.get(zSnap.nodeId) ?? [];
    const blockedOrFloodedIncident = incidentEdges.filter(
      (e) => e.status === 'blocked' || e.status === 'flooded'
    );

    if (!roadAccessible && waterAccessible) {
      accessibilityStatus = 'water_only';
      accessibilityPenalty = 1.45;
      const blockers = blockedOrFloodedIncident.map((e) => `${e.road_id} (${e.status})`).join(', ');
      isolationReason = blockers
        ? `Road-isolated: all adjacent approaches (${blockers}) are impassable to wheeled vehicles; reachable by Swiftwater Rescue Boat only.`
        : 'Road-isolated from mainland/island depots; accessible via coastal water corridor only.';
    } else if (!roadAccessible && !waterAccessible) {
      accessibilityStatus = 'isolated';
      accessibilityPenalty = 1.65;
      isolationReason = 'Completely isolated from both road network and coastal water access; requires debris clearance or aerial support.';
    } else if (usesDegradedOnly || blockedOrFloodedIncident.length > 0) {
      accessibilityStatus = 'degraded';
      accessibilityPenalty = 1.22;
      const blockers = blockedOrFloodedIncident.map((e) => `${e.road_id} (${e.status})`).join(', ');
      isolationReason = blockers
        ? `Partially degraded access: ${blockers} closed, forcing reroute with degraded speed penalty.`
        : 'Degraded corridor: primary bridge/arterial requires 2.25x caution travel multiplier.';
    }

    const deltaMin =
      Number.isFinite(fastestRoadMin) && Number.isFinite(safestRoadMin)
        ? Number(Math.max(0, safestRoadMin - fastestRoadMin).toFixed(2))
        : 0;

    return {
      zone_id: z.id,
      zone_name: z.name,
      center_lat: z.center_lat,
      center_lon: z.center_lon,
      radius_m: z.radius_m,
      population_exposed: popStats.population,
      elderly_population: popStats.elderly,
      elderly_ratio: Number(elderlyRatio.toFixed(3)),
      vulnerability_index: z.vulnerability_index,
      time_criticality: z.time_criticality,
      road_accessible: roadAccessible,
      water_accessible: waterAccessible,
      accessibility_status: accessibilityStatus,
      accessibility_penalty: accessibilityPenalty,
      isolation_reason: isolationReason,
      nearest_hospital: nearestHospital,
      nearest_shelter: nearestShelter,
      routes_from_facility: routesFromFacility,
      safest_vs_fastest_delta_min: deltaMin,
    };
  });

  const roadSummary = {
    total_segments: effectiveRoads.length,
    open: effectiveRoads.filter((r) => r.status === 'open').length,
    degraded: effectiveRoads.filter((r) => r.status === 'degraded').length,
    flooded: effectiveRoads.filter((r) => r.status === 'flooded').length,
    blocked: effectiveRoads.filter((r) => r.status === 'blocked').length,
  };

  const criticalBottlenecks = effectiveRoads
    .filter((r) => r.status !== 'open')
    .map((r) => ({
      road_id: r.id,
      name: r.name,
      status: r.status,
      impact_note:
        r.id === 'RD-01'
          ? 'Main I-45 causeway degraded (2.25x ETA penalty); forces Mainland Supply Convoys onto RD-13 if blocked.'
          : r.id === 'RD-09' || r.id === 'RD-10' || r.id === 'RD-14'
          ? 'East Beach approach severed; contributes directly to Z-03 road isolation.'
          : r.id === 'RD-03'
          ? 'Harbor Blvd inundated; Coast Guard Slip B road egress blocked (boats unaffected).'
          : `${r.name} marked ${r.status}; excluded from standard road vehicle routing.`,
    }));

  return {
    scenario_id: ingested.scenario.scenario_id,
    road_network_summary: roadSummary,
    effective_roads: effectiveRoads,
    isolated_zone_ids: zoneProfiles.filter((z) => !z.road_accessible).map((z) => z.zone_id),
    zone_profiles: zoneProfiles,
    critical_bottlenecks: criticalBottlenecks,
  };
}

export function routeForResourceAsset(
  ingested: IngestedScenarioData,
  effectiveRoads: RoadSegment[],
  asset: {
    base_facility_id: string;
    base_lat: number;
    base_lon: number;
    water_capable: boolean;
    speed_kmh: number;
  },
  zone: ZoneSpatialProfile
): RouteResult {
  if (asset.water_capable && zone.water_accessible) {
    return computeWaterCorridorRoute(
      asset.base_lat,
      asset.base_lon,
      asset.base_facility_id,
      zone.center_lat,
      zone.center_lon,
      zone.zone_id,
      asset.speed_kmh
    );
  }
  const graph = new RoadGraph(effectiveRoads);
  return graph.shortestPath(
    asset.base_lat,
    asset.base_lon,
    asset.base_facility_id,
    zone.center_lat,
    zone.center_lon,
    zone.zone_id,
    'fastest',
    asset.speed_kmh
  );
}
