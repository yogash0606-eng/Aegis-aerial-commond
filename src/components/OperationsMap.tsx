import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type { ZonePriorityDecision } from '../engine/agents';
import type { DamageAssessmentReport } from '../engine/damageAssessment';
import type { ResourcePlanReport } from '../engine/resourcePlanning';
import type { RoadStatus, SpatialAnalysisReport } from '../engine/spatial';
import type {
  DetectionRecord,
  FacilityFeature,
  ObjectClass,
  PopulationCell,
} from '../types/disaster';

interface TrackSummaryPoint {
  track_id: number;
  class: ObjectClass;
  damage_level: DetectionRecord['damage_level'];
  mean_confidence: number;
  latitude: number;
  longitude: number;
  zone_id?: string;
}

interface OperationsMapProps {
  centerLat: number;
  centerLon: number;
  spatial: SpatialAnalysisReport;
  damage: DamageAssessmentReport;
  resourcePlan: ResourcePlanReport;
  priorities: ZonePriorityDecision[];
  tracks: TrackSummaryPoint[];
  facilities: FacilityFeature[];
  populationGrid: PopulationCell[];
  onToggleRoadFromMap?: (roadId: string, nextStatus: RoadStatus) => void;
}

/**
 * Custom offline-safe Leaflet tactical grid + shoreline GridLayer so the map
 * works cleanly with zero internet access (`offline_mode: true`).
 */
function createOfflineTacticalGridLayer(): L.GridLayer {
  const TacticalLayer = L.GridLayer.extend({
    createTile: function (coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx) return tile;

      ctx.fillStyle = '#0B111A';
      ctx.fillRect(0, 0, size.x, size.y);

      // Subtle tactical coastal grid
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.35)';
      ctx.lineWidth = 1;
      const step = 32;
      for (let x = 0; x <= size.x; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size.y);
        ctx.stroke();
      }
      for (let y = 0; y <= size.y; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size.x, y);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(100, 116, 139, 0.35)';
      ctx.font = '10px monospace';
      ctx.fillText(`z${coords.z}/${coords.x}/${coords.y}`, 8, 16);
      return tile;
    },
  });
  return new (TacticalLayer as unknown as { new (): L.GridLayer })();
}

export function OperationsMap({
  centerLat,
  centerLon,
  spatial,
  damage,
  resourcePlan,
  priorities,
  tracks,
  facilities,
  populationGrid,
  onToggleRoadFromMap,
}: OperationsMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapRef = useRef<L.Layer | null>(null);
  const layerGroupsRef = useRef<{
    zones: L.LayerGroup;
    roads: L.LayerGroup;
    routes: L.LayerGroup;
    detections: L.LayerGroup;
    facilities: L.LayerGroup;
    population: L.LayerGroup;
  } | null>(null);

  const [useOsmOnline, setUseOsmOnline] = useState(false);
  const [timelineMode, setTimelineMode] = useState<'post' | 'pre'>('post');
  const [layers, setLayers] = useState({
    zones: true,
    roads: true,
    routes: true,
    detections: true,
    facilities: true,
    population: false,
  });

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLon],
      zoom: 13.5,
      zoomControl: true,
      attributionControl: true,
    });

    const baseLayer = createOfflineTacticalGridLayer();
    baseLayer.addTo(map);
    basemapRef.current = baseLayer;

    // Subtle Galveston harbor bay / barrier island land silhouette overlay (works 100% offline)
    L.polygon(
      [
        [29.322, -94.828],
        [29.322, -94.765],
        [29.308, -94.772],
        [29.298, -94.776],
        [29.286, -94.792],
        [29.283, -94.812],
        [29.298, -94.824],
      ],
      {
        color: '#1e293b',
        weight: 1,
        fillColor: '#131d2b',
        fillOpacity: 0.72,
        interactive: false,
      }
    ).addTo(map);

    const groups = {
      population: L.layerGroup().addTo(map),
      zones: L.layerGroup().addTo(map),
      roads: L.layerGroup().addTo(map),
      routes: L.layerGroup().addTo(map),
      detections: L.layerGroup().addTo(map),
      facilities: L.layerGroup().addTo(map),
    };
    layerGroupsRef.current = groups;
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupsRef.current = null;
    };
  }, [centerLat, centerLon]);

  // Toggle offline vector grid vs online OSM Carto dark tiles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (basemapRef.current) {
      map.removeLayer(basemapRef.current);
    }
    const nextLayer = useOsmOnline
      ? L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          attribution: '&copy; OpenStreetMap &copy; CARTO',
          maxZoom: 19,
        })
      : createOfflineTacticalGridLayer();
    nextLayer.addTo(map);
    nextLayer.bringToBack();
    basemapRef.current = nextLayer;
  }, [useOsmOnline]);

  // Render dynamic layers whenever pipeline data, timeline, or toggles update
  useEffect(() => {
    const map = mapRef.current;
    const g = layerGroupsRef.current;
    if (!map || !g) return;

    Object.values(g).forEach((group) => group.clearLayers());

    // 1. Population exposure proxy circles
    if (layers.population) {
      for (const cell of populationGrid) {
        L.circle([cell.lat, cell.lon], {
          radius: Math.max(90, Math.sqrt(cell.population) * 5.2),
          color: '#a855f7',
          weight: 1,
          fillColor: '#a855f7',
          fillOpacity: 0.16,
        })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>${cell.cell_id}</strong> (${cell.source_label})<br/>
              Population: <b>${cell.population}</b><br/>
              Elderly ratio: ${(cell.elderly_ratio * 100).toFixed(0)}%
            </div>`
          )
          .addTo(g.population);
      }
    }

    // 2. Priority & Damage Zones
    if (layers.zones) {
      for (const zp of spatial.zone_profiles) {
        const pr = priorities.find((p) => p.zone_id === zp.zone_id);
        const dmg = damage.zone_summaries.find((d) => d.zone_id === zp.zone_id);
        const color =
          timelineMode === 'pre'
            ? '#38bdf8'
            : pr?.tier === 'P1_CRITICAL'
            ? '#ef4444'
            : pr?.tier === 'P2_HIGH'
            ? '#f97316'
            : pr?.tier === 'P3_ELEVATED'
            ? '#f59e0b'
            : '#22c55e';

        L.circle([zp.center_lat, zp.center_lon], {
          radius: zp.radius_m,
          color,
          weight: pr?.rank === 1 ? 2.5 : 1.5,
          dashArray: timelineMode === 'post' && !zp.road_accessible ? '6 4' : undefined,
          fillColor: color,
          fillOpacity: timelineMode === 'pre' ? 0.08 : 0.18,
        })
          .bindPopup(
            `<div style="font-size:12px;max-width:260px;">
              <div style="font-weight:700;margin-bottom:4px;">#${pr?.rank ?? '?'} ${zp.zone_id} · ${zp.zone_name}</div>
              <div>Tier: <b>${pr?.tier ?? 'N/A'}</b> · Score: <b>${pr?.composite_score.toFixed(3) ?? '-'}</b></div>
              <div>Access: <b>${zp.accessibility_status}</b> · Pop: <b>${zp.population_exposed.toLocaleString()}</b></div>
              <div>Destroyed/Major: <b>${(dmg?.counts.destroyed ?? 0) + (dmg?.counts.major ?? 0)}</b> · Flood: <b>${dmg?.flooded_coverage_pct.toFixed(0) ?? 0}%</b></div>
              <div style="margin-top:6px;color:#cbd5e1;">${pr?.why_prioritized ?? ''}</div>
            </div>`
          )
          .addTo(g.zones);
      }
    }

    // 3. OSM Road Network segments
    if (layers.roads) {
      for (const road of spatial.effective_roads) {
        const effectiveStatus = timelineMode === 'pre' ? 'open' : road.status;
        const color =
          effectiveStatus === 'open'
            ? '#22c55e'
            : effectiveStatus === 'degraded'
            ? '#f59e0b'
            : effectiveStatus === 'flooded'
            ? '#06b6d4'
            : '#ef4444';
        const line = L.polyline(
          road.coordinates.map(([lon, lat]) => [lat, lon] as [number, number]),
          {
            color,
            weight: effectiveStatus === 'blocked' || effectiveStatus === 'open' ? 4 : 3.5,
            dashArray:
              effectiveStatus === 'open'
                ? undefined
                : effectiveStatus === 'degraded'
                ? '8 5'
                : '4 6',
            opacity: 0.9,
          }
        );

        const nextToggle: RoadStatus = effectiveStatus === 'open' ? 'blocked' : 'open';
        const popupEl = document.createElement('div');
        popupEl.style.fontSize = '12px';
        popupEl.innerHTML = `
          <div><strong>${road.id} · ${road.name}</strong></div>
          <div>Class: ${road.road_class} · ${road.length_m.toFixed(0)} m</div>
          <div>Status: <b style="color:${color}">${effectiveStatus.toUpperCase()}</b></div>
        `;
        if (onToggleRoadFromMap && timelineMode === 'post') {
          const btn = document.createElement('button');
          btn.textContent = `What-If: Set ${nextToggle}`;
          btn.style.cssText =
            'margin-top:6px;padding:4px 8px;background:#22d3ee;color:#020617;border:none;border-radius:4px;font-weight:600;cursor:pointer;font-size:11px;';
          btn.onclick = () => {
            onToggleRoadFromMap(road.id, nextToggle);
            map.closePopup();
          };
          popupEl.appendChild(btn);
        }
        line.bindPopup(popupEl).addTo(g.roads);
      }
    }

    // 4. Recommended Resource Dispatch Routes
    if (layers.routes && timelineMode === 'post') {
      for (const alloc of resourcePlan.allocations) {
        if (alloc.route_coords.length < 2) continue;
        const isWater = alloc.mode === 'water_corridor';
        L.polyline(alloc.route_coords, {
          color: isWater ? '#38bdf8' : '#e879f9',
          weight: 3.5,
          dashArray: isWater ? '7 6' : undefined,
          opacity: 0.95,
        })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>${alloc.assignment_id} · ${alloc.units_assigned}x ${alloc.asset_name}</strong><br/>
              From ${alloc.base_name} &rarr; ${alloc.target_zone_id}<br/>
              ETA: <b>${alloc.eta_min.toFixed(1)} min</b> (${alloc.distance_m.toFixed(0)} m)<br/>
              ${alloc.rationale}
            </div>`
          )
          .addTo(g.routes);
      }
    }

    // 5. Georeferenced ByteTrack UAV Detections
    if (layers.detections && timelineMode === 'post') {
      for (const trk of tracks) {
        const dotColor =
          trk.class === 'person'
            ? '#facc15'
            : trk.class === 'blocked_road'
            ? '#ef4444'
            : trk.class === 'flooded_area'
            ? '#06b6d4'
            : trk.damage_level === 'destroyed'
            ? '#f87171'
            : '#94a3b8';

        L.circleMarker([trk.latitude, trk.longitude], {
          radius: trk.class === 'person' ? 5 : 4,
          color: '#0b0e14',
          weight: 1,
          fillColor: dotColor,
          fillOpacity: 0.92,
        })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>TRK-${String(trk.track_id).padStart(3, '0')} · ${trk.class}</strong><br/>
              Damage: ${trk.damage_level} · Conf ${(trk.mean_confidence * 100).toFixed(0)}%<br/>
              ${trk.latitude.toFixed(5)}, ${trk.longitude.toFixed(5)}
            </div>`
          )
          .addTo(g.detections);
      }
    }

    // 6. Critical Facilities & Resource Depots
    if (layers.facilities) {
      for (const fac of facilities) {
        const badge =
          fac.facility_type === 'hospital'
            ? 'H'
            : fac.facility_type === 'fire_station'
            ? 'F'
            : fac.facility_type === 'boat_depot'
            ? 'B'
            : 'S';
        const bg =
          fac.facility_type === 'hospital'
            ? '#ef4444'
            : fac.facility_type === 'boat_depot'
            ? '#06b6d4'
            : fac.facility_type === 'fire_station'
            ? '#f97316'
            : '#22c55e';

        const icon = L.divIcon({
          className: 'custom-facility-icon',
          html: `<div style="width:22px;height:22px;border-radius:4px;background:${bg};color:#090d14;font-weight:700;font-size:11px;display:flex;align-items:center;justify-content:center;border:1.5px solid #f8fafc;font-family:monospace;">${badge}</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });

        L.marker([fac.lat, fac.lon], { icon })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>${fac.id} · ${fac.name}</strong><br/>
              Type: ${fac.facility_type} · Capacity: ${fac.capacity ?? '—'}
            </div>`
          )
          .addTo(g.facilities);
      }
    }
  }, [spatial, damage, resourcePlan, priorities, tracks, facilities, populationGrid, layers, timelineMode, onToggleRoadFromMap]);

  return (
    <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden flex flex-col">
      {/* Map Header Controls */}
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-slate-100">Tactical Operations Map</span>
          <div className="flex items-center gap-1 bg-[#0B0E14] p-0.5 rounded border border-slate-800">
            <button
              type="button"
              onClick={() => setTimelineMode('post')}
              className={`px-2 py-0.5 rounded ${
                timelineMode === 'post' ? 'bg-cyan-400 text-slate-950 font-semibold' : 'text-slate-400'
              }`}
            >
              Post-Disaster
            </button>
            <button
              type="button"
              onClick={() => setTimelineMode('pre')}
              className={`px-2 py-0.5 rounded ${
                timelineMode === 'pre' ? 'bg-cyan-400 text-slate-950 font-semibold' : 'text-slate-400'
              }`}
            >
              Pre-Event
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useOsmOnline}
              onChange={(e) => setUseOsmOnline(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Online CARTO Tiles</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
          {(
            [
              ['zones', 'Zones'],
              ['roads', 'OSM Roads'],
              ['routes', 'Dispatch Routes'],
              ['detections', 'UAV Tracks'],
              ['facilities', 'Facilities'],
              ['population', 'Population'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                className="accent-cyan-400"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Leaflet Canvas */}
      <div ref={mapContainerRef} className="w-full h-[500px] z-0" />

      {/* Legend Bar */}
      <div className="px-4 py-2.5 border-t border-slate-800 bg-[#0F141D] flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" /> Open Road
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" /> Degraded Road
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#06b6d4]" /> Flooded Road
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" /> Blocked / P1 Critical
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#e879f9]" /> Road Dispatch
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#38bdf8]" /> Boat Corridor
          </span>
        </div>
        <span className="font-mono text-slate-500">Click any road or zone on map to inspect / toggle</span>
      </div>
    </div>
  );
}
