import { Check, Copy, Download, Printer } from 'lucide-react';
import { useState } from 'react';
import type { AgentOrchestrationReport } from '../engine/agents';
import type { DamageAssessmentReport } from '../engine/damageAssessment';
import type { GeorefEvaluationReport } from '../engine/georefEval';
import type { ResourcePlanReport } from '../engine/resourcePlanning';
import type { SituationReportBundle } from '../engine/situationReport';
import type { SpatialAnalysisReport } from '../engine/spatial';

interface SituationReportViewProps {
  sitrep: SituationReportBundle;
  agents: AgentOrchestrationReport;
  spatial: SpatialAnalysisReport;
  damage: DamageAssessmentReport;
  georefEval: GeorefEvaluationReport;
  resourcePlan: ResourcePlanReport;
  scenarioId: string;
}

export function SituationReportView({
  sitrep,
  agents,
  spatial,
  damage,
  georefEval,
  resourcePlan,
  scenarioId,
}: SituationReportViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyMarkdown = async () => {
    await navigator.clipboard.writeText(sitrep.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="border border-slate-800 bg-[#131822] rounded-md p-6 flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <div className="text-xs font-mono text-cyan-300 mb-1">
              OFFICIAL INCIDENT SITUATION REPORT · {sitrep.generated_at_iso}
            </div>
            <h2 className="text-xl font-semibold text-slate-100">{sitrep.title}</h2>
            <p className="text-xs text-slate-400 mt-1">
              Provider: {agents.provider_used} · Tool Grounding:{' '}
              {agents.grounding_audit.passed ? 'PASS' : 'FAILED'} (
              {agents.grounding_audit.valid_entities_cited.length} verified entities)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-700 bg-[#0F141D] hover:bg-slate-800 rounded text-xs text-slate-200"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
              {copied ? 'Copied Markdown' : 'Copy Markdown'}
            </button>
            <a
              href={`/api/scenarios/${scenarioId}/export/report`}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-700 bg-[#0F141D] hover:bg-slate-800 rounded text-xs text-slate-200"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              Download .md
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-semibold rounded text-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>

        {/* Executive Brief */}
        <section>
          <h3 className="text-sm font-semibold text-slate-100 mb-2">
            1. Executive Command Briefing
          </h3>
          <p className="text-sm text-slate-300 leading-relaxed bg-[#0F141D] p-4 border border-slate-800 rounded">
            {agents.executive_summary}
          </p>
        </section>

        {/* Verified Quantitative Benchmarks */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 border border-slate-800 bg-[#0F141D] rounded">
            <div className="text-slate-400">Georeferencing Mean Error</div>
            <div className="text-lg font-mono font-semibold text-emerald-400 mt-1">
              {georefEval.synthetic_flight_noisy.mean_m.toFixed(2)} m
            </div>
            <div className="text-slate-500">Target &le; 10.0 m (synthetic flight)</div>
          </div>
          <div className="p-3.5 border border-slate-800 bg-[#0F141D] rounded">
            <div className="text-slate-400">xBD 4-Class Macro-F1</div>
            <div className="text-lg font-mono font-semibold text-cyan-300 mt-1">
              {damage.confusion_matrix.macro_f1.toFixed(3)}
            </div>
            <div className="text-slate-500">
              {(damage.confusion_matrix.accuracy * 100).toFixed(1)}% accuracy (synthetic tiles)
            </div>
          </div>
          <div className="p-3.5 border border-slate-800 bg-[#0F141D] rounded">
            <div className="text-slate-400">Units Dispatched</div>
            <div className="text-lg font-mono font-semibold text-slate-100 mt-1">
              {resourcePlan.total_units_deployed} / {resourcePlan.total_units_available}
            </div>
            <div className="text-slate-500">
              Mean ETA {resourcePlan.mean_eta_min.toFixed(1)} min (-{resourcePlan.eta_improvement_pct}%)
            </div>
          </div>
          <div className="p-3.5 border border-slate-800 bg-[#0F141D] rounded">
            <div className="text-slate-400">Road-Isolated Zones</div>
            <div className="text-lg font-mono font-semibold text-rose-400 mt-1">
              {spatial.isolated_zone_ids.length > 0 ? spatial.isolated_zone_ids.join(', ') : 'None'}
            </div>
            <div className="text-slate-500">
              {spatial.road_network_summary.blocked} blocked · {spatial.road_network_summary.flooded} flooded
            </div>
          </div>
        </section>

        {/* Priority Ranking Table */}
        <section>
          <h3 className="text-sm font-semibold text-slate-100 mb-2">
            2. Priority Zones & Deprioritization Log
          </h3>
          <div className="overflow-x-auto border border-slate-800 rounded">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#0F141D] text-slate-400">
                <tr>
                  <th className="px-3 py-2">Rank</th>
                  <th className="px-3 py-2">Zone</th>
                  <th className="px-3 py-2 text-right">Score</th>
                  <th className="px-3 py-2">Why Prioritized</th>
                  <th className="px-3 py-2">Why Not Ranked Higher</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {agents.priority_rankings.map((r) => (
                  <tr key={r.zone_id}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-100">
                      #{r.rank} {r.tier}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-200">
                      {r.zone_id} · {r.zone_name}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-cyan-300">
                      {r.composite_score.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 text-slate-300">{r.why_prioritized}</td>
                    <td className="px-3 py-2 text-slate-400">{r.why_not_explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Dispatch Orders Table */}
        <section>
          <h3 className="text-sm font-semibold text-slate-100 mb-2">
            3. Resource Deployment Schedule
          </h3>
          <div className="overflow-x-auto border border-slate-800 rounded">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#0F141D] text-slate-400">
                <tr>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Asset</th>
                  <th className="px-3 py-2">Destination</th>
                  <th className="px-3 py-2">Corridor</th>
                  <th className="px-3 py-2 text-right">ETA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {resourcePlan.allocations.map((a) => (
                  <tr key={a.assignment_id}>
                    <td className="px-3 py-2 font-mono text-cyan-300">{a.assignment_id}</td>
                    <td className="px-3 py-2 text-slate-200">
                      {a.units_assigned}x {a.asset_name} ({a.base_name})
                    </td>
                    <td className="px-3 py-2 text-slate-200">
                      {a.target_zone_id} · {a.target_zone_name}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-300">
                      {a.mode === 'water_corridor'
                        ? 'Marine/Surge Water Corridor'
                        : a.route_road_ids.join(' -> ') || 'Local'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-400">
                      {a.eta_min.toFixed(1)} min
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Explicit Data Assumptions & Limitations */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          <div className="p-4 border border-slate-800 bg-[#0F141D] rounded">
            <h4 className="font-semibold text-slate-200 mb-2">Data Assumptions</h4>
            <ul className="space-y-1.5 text-slate-400 list-disc pl-4">
              {sitrep.assumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
          <div className="p-4 border border-slate-800 bg-[#0F141D] rounded">
            <h4 className="font-semibold text-slate-200 mb-2">Limitations & Operational Caveats</h4>
            <ul className="space-y-1.5 text-slate-400 list-disc pl-4">
              {sitrep.limitations.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
