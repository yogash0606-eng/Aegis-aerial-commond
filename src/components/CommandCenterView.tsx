import type { AgentOrchestrationReport } from '../engine/agents';
import type { DamageAssessmentReport } from '../engine/damageAssessment';
import type { ResourcePlanReport } from '../engine/resourcePlanning';
import type { RoadStatus, SpatialAnalysisReport } from '../engine/spatial';
import type {
  DetectionRecord,
  FacilityFeature,
  ObjectClass,
  PopulationCell,
} from '../types/disaster';
import { OperationsMap } from './OperationsMap';

interface TrackSummaryPoint {
  track_id: number;
  class: ObjectClass;
  damage_level: DetectionRecord['damage_level'];
  mean_confidence: number;
  latitude: number;
  longitude: number;
  zone_id?: string;
}

interface CommandCenterViewProps {
  centerLat: number;
  centerLon: number;
  spatial: SpatialAnalysisReport;
  damage: DamageAssessmentReport;
  resourcePlan: ResourcePlanReport;
  agents: AgentOrchestrationReport;
  tracks: TrackSummaryPoint[];
  facilities: FacilityFeature[];
  populationGrid: PopulationCell[];
  roadOverrides: Record<string, RoadStatus>;
  boatCountOverride: number;
  whatIfLatencyMs: number | null;
  onToggleRoad: (roadId: string, nextStatus: RoadStatus) => void;
  onChangeBoats: (count: number) => void;
  onResetWhatIf: () => void;
}

const KEY_CORRIDORS = ['RD-01', 'RD-05', 'RD-09', 'RD-10', 'RD-13'];

export function CommandCenterView({
  centerLat,
  centerLon,
  spatial,
  damage,
  resourcePlan,
  agents,
  tracks,
  facilities,
  populationGrid,
  roadOverrides,
  boatCountOverride,
  whatIfLatencyMs,
  onToggleRoad,
  onChangeBoats,
  onResetWhatIf,
}: CommandCenterViewProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-8 flex flex-col gap-5">
        <OperationsMap
          centerLat={centerLat}
          centerLon={centerLon}
          spatial={spatial}
          damage={damage}
          resourcePlan={resourcePlan}
          priorities={agents.priority_rankings}
          tracks={tracks}
          facilities={facilities}
          populationGrid={populationGrid}
          onToggleRoadFromMap={onToggleRoad}
        />

        {/* Active Executive Summary + Dispatch Snapshot */}
        <div className="border border-slate-800 bg-[#131822] rounded-md p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Live Orchestrator Advisory &amp; Grounded Dispatch ({resourcePlan.total_units_deployed}/{resourcePlan.total_units_available} Units)
            </h2>
            <span className="text-xs font-mono text-emerald-400">
              {agents.grounding_audit.passed ? 'TOOL-GROUNDING VERIFIED' : 'GROUNDING WARNING'}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{agents.executive_summary}</p>
        </div>
      </div>

      {/* Live What-If Re-Planning & Priority Queue Rail */}
      <div className="xl:col-span-4 flex flex-col gap-5">
        <div className="border border-slate-800 bg-[#131822] rounded-md p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Live What-If Re-Planning</h2>
              <p className="text-[11px] text-slate-400">
                {whatIfLatencyMs !== null
                  ? `Last replan roundtrip: ${whatIfLatencyMs.toFixed(0)} ms`
                  : 'Mutate corridor states or boat fleet'}
              </p>
            </div>
            <button
              type="button"
              onClick={onResetWhatIf}
              className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
            >
              Reset
            </button>
          </div>

          <div className="divide-y divide-slate-800/70 border border-slate-800 rounded bg-[#0F141D]">
            {spatial.effective_roads
              .filter((r) => KEY_CORRIDORS.includes(r.id))
              .map((r) => {
                const cur = roadOverrides[r.id] ?? r.status;
                return (
                  <div key={r.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="truncate">
                      <span className="font-mono text-cyan-300">{r.id}</span>{' '}
                      <span className="text-slate-200">{r.name}</span>
                    </div>
                    <select
                      value={cur}
                      onChange={(e) => onToggleRoad(r.id, e.target.value as RoadStatus)}
                      className="bg-[#0B0E14] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200"
                    >
                      <option value="open">open</option>
                      <option value="degraded">degraded</option>
                      <option value="flooded">flooded</option>
                      <option value="blocked">blocked</option>
                    </select>
                  </div>
                );
              })}
          </div>

          <div className="px-3 py-2 border border-slate-800 rounded bg-[#0F141D] flex items-center justify-between text-xs">
            <span className="text-slate-200">Swiftwater Boats (RES-BOAT-01)</span>
            <div className="flex items-center gap-2 font-mono">
              <button
                type="button"
                onClick={() => onChangeBoats(Math.max(0, boatCountOverride - 1))}
                className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-100"
              >
                -
              </button>
              <span className="w-5 text-center text-cyan-300 font-semibold">{boatCountOverride}</span>
              <button
                type="button"
                onClick={() => onChangeBoats(Math.min(6, boatCountOverride + 1))}
                className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-100"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Ranked Priority Zones */}
        <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Priority Triage Queue</h2>
            <span className="text-xs font-mono text-slate-400">
              Mean ETA {resourcePlan.mean_eta_min.toFixed(1)} min
            </span>
          </div>
          <div className="divide-y divide-slate-800/70 max-h-[340px] overflow-y-auto">
            {agents.priority_rankings.map((z) => {
              const tierCls =
                z.tier === 'P1_CRITICAL'
                  ? 'text-rose-400'
                  : z.tier === 'P2_HIGH'
                  ? 'text-orange-400'
                  : z.tier === 'P3_ELEVATED'
                  ? 'text-amber-400'
                  : 'text-emerald-400';
              return (
                <div key={z.zone_id} className="p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      #{z.rank} {z.zone_id} · {z.zone_name}
                    </span>
                    <span className={`font-mono font-semibold ${tierCls}`}>
                      {z.composite_score.toFixed(3)} · {z.tier}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">{z.recommended_action}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
