import type { ResourcePlanReport } from '../engine/resourcePlanning';
import type { RoadStatus, SpatialAnalysisReport } from '../engine/spatial';

interface SpatialPlanViewProps {
  spatial: SpatialAnalysisReport;
  plan: ResourcePlanReport;
  roadOverrides: Record<string, RoadStatus>;
  boatCountOverride: number;
  onToggleRoad: (roadId: string, nextStatus: RoadStatus) => void;
  onChangeBoats: (count: number) => void;
  onResetWhatIf: () => void;
}

const KEY_WHAT_IF_ROADS = ['RD-01', 'RD-05', 'RD-09', 'RD-10', 'RD-13'];

function statusTextClass(status: string): string {
  switch (status) {
    case 'open':
      return 'text-emerald-400';
    case 'degraded':
      return 'text-amber-400';
    case 'water_only':
    case 'flooded':
      return 'text-cyan-400';
    default:
      return 'text-rose-400';
  }
}

export function SpatialPlanView({
  spatial,
  plan,
  roadOverrides,
  boatCountOverride,
  onToggleRoad,
  onChangeBoats,
  onResetWhatIf,
}: SpatialPlanViewProps) {
  return (
    <div className="flex flex-col gap-6">
      {/* What-If Constraint Tester + Network Bottleneck Summary */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 border border-slate-800 bg-[#131822] rounded-md p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                What-If Corridor & Fleet Constraints
              </h2>
              <p className="text-xs text-slate-400">
                Toggle bridge/arterial passability or boat fleet size to recompute Dijkstra routes & unit dispatch
              </p>
            </div>
            <button
              type="button"
              onClick={onResetWhatIf}
              className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded whitespace-nowrap"
            >
              Reset Baseline
            </button>
          </div>

          <div className="divide-y divide-slate-800/70 border border-slate-800 rounded bg-[#0F141D]">
            {spatial.effective_roads
              .filter((r) => KEY_WHAT_IF_ROADS.includes(r.id))
              .map((r) => {
                const current = roadOverrides[r.id] ?? r.status;
                return (
                  <div key={r.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-200">
                        {r.id} · {r.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.length_m.toFixed(0)} m · {r.speed_kmh} km/h nominal
                      </div>
                    </div>
                    <select
                      value={current}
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

          <div className="p-3.5 border border-slate-800 rounded bg-[#0F141D] flex items-center justify-between gap-4 text-xs">
            <div>
              <div className="font-medium text-slate-200">Swiftwater Boat Alpha (RES-BOAT-01)</div>
              <div className="text-[11px] text-slate-400">Amphibious units at Coast Guard Slip B</div>
            </div>
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <button
                type="button"
                onClick={() => onChangeBoats(Math.max(0, boatCountOverride - 1))}
                className="w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 text-slate-100"
              >
                -
              </button>
              <span className="w-6 text-center text-cyan-300 font-semibold">{boatCountOverride}</span>
              <button
                type="button"
                onClick={() => onChangeBoats(Math.min(6, boatCountOverride + 1))}
                className="w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 text-slate-100"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Zone Spatial Accessibility & Nearest Facilities */}
        <div className="xl:col-span-7 border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Zone Road Accessibility, Isolation & Facility Reachability
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Isolated: {spatial.isolated_zone_ids.length > 0 ? spatial.isolated_zone_ids.join(', ') : 'None'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Zone</th>
                  <th className="px-4 py-2.5 font-medium text-right">Exposed Pop</th>
                  <th className="px-4 py-2.5 font-medium">Access Status</th>
                  <th className="px-4 py-2.5 font-medium">Nearest Hospital</th>
                  <th className="px-4 py-2.5 font-medium">Nearest Shelter</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {spatial.zone_profiles.map((z) => (
                  <tr key={z.zone_id}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100">
                        {z.zone_id} · {z.zone_name}
                      </div>
                      <div className="text-[11px] text-slate-400 max-w-xs">{z.isolation_reason}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                      {z.population_exposed.toLocaleString()}
                      <div className="text-[11px] text-slate-400">{z.elderly_population} senior</div>
                    </td>
                    <td className={`px-4 py-2.5 font-mono font-semibold ${statusTextClass(z.accessibility_status)}`}>
                      {z.accessibility_status}
                    </td>
                    <td className="px-4 py-2.5 text-slate-300 font-mono tabular-nums">
                      {z.nearest_hospital?.reachable
                        ? `${z.nearest_hospital.facility_name} (${z.nearest_hospital.travel_time_min.toFixed(1)} min)`
                        : 'Road Blocked'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-300 font-mono tabular-nums">
                      {z.nearest_shelter?.reachable
                        ? `${z.nearest_shelter.facility_name} (${z.nearest_shelter.travel_time_min.toFixed(1)} min)`
                        : 'Road Blocked'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Optimized Resource Deployment Plan */}
      <section className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Constraint-Aware Emergency Resource Dispatch Plan
            </h2>
            <p className="text-xs text-slate-400">
              {plan.solver_name} · Mean ETA {plan.mean_eta_min.toFixed(2)} min vs. {plan.baseline_unoptimized_eta_min.toFixed(2)} min naive baseline (-{plan.eta_improvement_pct}%)
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-cyan-300">
            {plan.total_units_deployed}/{plan.total_units_available} units deployed · {plan.weighted_coverage_pct}% need-weighted coverage
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Dispatch</th>
                <th className="px-4 py-2.5 font-medium">Resource & Origin</th>
                <th className="px-4 py-2.5 font-medium">Target Zone</th>
                <th className="px-4 py-2.5 font-medium">Route Segments</th>
                <th className="px-4 py-2.5 font-medium text-right">ETA</th>
                <th className="px-4 py-2.5 font-medium text-right">Cap Served</th>
                <th className="px-4 py-2.5 font-medium">Constraint Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {plan.allocations.map((a) => (
                <tr key={a.assignment_id}>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-cyan-300 whitespace-nowrap">
                    {a.assignment_id}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-100">
                      {a.units_assigned}x {a.asset_name}
                    </div>
                    <div className="text-[11px] text-slate-400">{a.base_name}</div>
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-200 whitespace-nowrap">
                    {a.target_zone_id} · {a.target_zone_name}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300">
                    {a.mode === 'water_corridor'
                      ? 'Marine/Surge Water Corridor'
                      : a.route_road_ids.join(' → ') || 'Local Junction'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400 whitespace-nowrap">
                    {a.eta_min.toFixed(1)} min
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {a.capacity_served}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300 max-w-sm">{a.rationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {plan.unassigned_resources.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-800 bg-rose-950/20 text-xs text-rose-300">
            Unassigned Blocked Units:{' '}
            {plan.unassigned_resources
              .map((u) => `${u.unused_units}x ${u.asset_name} (${u.reason})`)
              .join(' | ')}
          </div>
        )}
      </section>

      {/* Per-Zone Need Coverage */}
      <section className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800">
          <h2 className="text-sm font-semibold text-slate-100">
            Zone Need-Coverage & Engineering Clearance Priorities
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Zone</th>
                <th className="px-4 py-2.5 font-medium text-right">Need Score</th>
                <th className="px-4 py-2.5 font-medium text-right">Est. Demand</th>
                <th className="px-4 py-2.5 font-medium text-right">Assigned Cap</th>
                <th className="px-4 py-2.5 font-medium text-right">Coverage</th>
                <th className="px-4 py-2.5 font-medium">Deployed Assets & Clearance Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {plan.zone_coverage.map((zc) => (
                <tr key={zc.zone_id}>
                  <td className="px-4 py-2.5 font-medium text-slate-100">
                    {zc.zone_id} · {zc.zone_name}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-300">
                    {zc.need_score.toFixed(3)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                    {zc.estimated_rescue_demand_people} ppl
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-cyan-300">
                    {zc.assigned_capacity_people} ppl
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-100">
                    {zc.coverage_pct}%
                  </td>
                  <td className="px-4 py-2.5 text-slate-300">
                    <div>{zc.assigned_assets.length > 0 ? zc.assigned_assets.join(', ') : 'None reachable'}</div>
                    {zc.clearance_recommendation && (
                      <div className="text-[11px] text-amber-300 mt-0.5">{zc.clearance_recommendation}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
