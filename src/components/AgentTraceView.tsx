import {
  DEFAULT_PRIORITY_WEIGHTS,
  type AgentOrchestrationReport,
  type AgentProviderMode,
  type PriorityWeights,
} from '../engine/agents';

interface AgentTraceViewProps {
  report: AgentOrchestrationReport;
  weights: PriorityWeights;
  busy: boolean;
  onChangeProvider: (mode: AgentProviderMode) => void;
  onChangeWeights: (nextWeights: PriorityWeights) => void;
}

function tierColor(tier: string): string {
  switch (tier) {
    case 'P1_CRITICAL':
      return 'text-rose-400';
    case 'P2_HIGH':
      return 'text-orange-400';
    case 'P3_ELEVATED':
      return 'text-amber-400';
    default:
      return 'text-emerald-400';
  }
}

export function AgentTraceView({
  report,
  weights,
  busy,
  onChangeProvider,
  onChangeWeights,
}: AgentTraceViewProps) {
  const weightItems: Array<{ key: keyof PriorityWeights; label: string }> = [
    { key: 'damage_severity', label: 'Damage Severity' },
    { key: 'population_exposure', label: 'Population Exposure' },
    { key: 'vulnerability', label: 'Vulnerability Index' },
    { key: 'accessibility_penalty', label: 'Road Isolation' },
    { key: 'time_criticality', label: 'Time Criticality' },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Executive Command Brief + Provider Switch */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 border border-slate-800 bg-[#131822] rounded-md p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Orchestrator Command Briefing & Grounding Audit
              </h2>
              <p className="text-xs text-slate-400">
                Provider active: <span className="font-mono text-cyan-300">{report.provider_used}</span>
                {' · '}Trace latency {report.total_orchestration_ms.toFixed(1)} ms
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onChangeProvider('deterministic')}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                  report.provider_requested === 'deterministic'
                    ? 'bg-cyan-400 text-slate-950 font-semibold'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Deterministic Engine
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onChangeProvider('gemini')}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                  report.provider_requested === 'gemini'
                    ? 'bg-cyan-400 text-slate-950 font-semibold'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {busy && report.provider_requested === 'gemini'
                  ? 'Synthesizing...'
                  : 'Gemini 4 Hydrogen'}
              </button>
            </div>
          </div>

          <div className="p-4 border border-slate-800 bg-[#0F141D] rounded text-sm text-slate-200 leading-relaxed">
            {report.executive_summary}
          </div>

          {report.gemini_error && (
            <div className="p-3 border border-amber-900/60 bg-amber-950/30 rounded text-xs text-amber-300">
              Gemini provider notice: {report.gemini_error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
            <span className={report.grounding_audit.passed ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
              Strict Tool-Grounding Gate: {report.grounding_audit.passed ? 'PASS' : 'REJECTED'} ·{' '}
              {report.grounding_audit.audit_note}
            </span>
            <span className="font-mono text-slate-400">
              {report.grounding_audit.valid_entities_cited.length} grounded IDs cited
            </span>
          </div>
        </div>

        {/* Configurable Priority Weights */}
        <div className="xl:col-span-4 border border-slate-800 bg-[#131822] rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Triage Formula Weights</h2>
            <button
              type="button"
              onClick={() => onChangeWeights({ ...DEFAULT_PRIORITY_WEIGHTS })}
              className="px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
            >
              Reset
            </button>
          </div>
          <div className="flex flex-col gap-2.5">
            {weightItems.map((item) => {
              const normPct = Math.round(report.weights_used[item.key] * 100);
              return (
                <label key={item.key} className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>{item.label}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{normPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(weights[item.key] * 100)}
                    onChange={(e) =>
                      onChangeWeights({
                        ...weights,
                        [item.key]: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-cyan-400"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* Decomposed Priority Matrix with Why & Why-Not */}
      <section className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Zone Priority Decomposition & Deprioritization (&ldquo;Why Not&rdquo;) Audit
          </h2>
          <span className="text-xs text-slate-400">Sorted by weighted urgency score</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Rank</th>
                <th className="px-4 py-2.5 font-medium">Zone</th>
                <th className="px-4 py-2.5 font-medium text-right">Score</th>
                <th className="px-4 py-2.5 font-medium">Factor Contribution</th>
                <th className="px-4 py-2.5 font-medium">Why Prioritized / Why Not Higher</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {report.priority_rankings.map((z) => (
                <tr key={z.zone_id} className="align-top">
                  <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                    <div className="text-slate-100 font-semibold">#{z.rank}</div>
                    <div className={`text-[11px] font-semibold ${tierColor(z.tier)}`}>{z.tier}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">
                      {z.zone_id} · {z.zone_name}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{z.recommended_action}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-cyan-300 font-semibold">
                    {z.composite_score.toFixed(3)}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[11px] text-slate-300 whitespace-nowrap">
                    <div>Dmg: +{z.weighted_contributions.damage.toFixed(3)}</div>
                    <div>Pop: +{z.weighted_contributions.population.toFixed(3)}</div>
                    <div>Vul: +{z.weighted_contributions.vulnerability.toFixed(3)}</div>
                    <div>Iso: +{z.weighted_contributions.accessibility.toFixed(3)}</div>
                    <div>Urg: +{z.weighted_contributions.time_criticality.toFixed(3)}</div>
                  </td>
                  <td className="px-4 py-3 max-w-md">
                    <div className="text-slate-200">{z.why_prioritized}</div>
                    <div className="text-slate-400 mt-1">
                      <span className="text-amber-300 font-medium">Why not higher: </span>
                      {z.why_not_explanation}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6-Agent Execution Timeline */}
      <section className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Cooperating 6-Agent Reasoning Trace
          </h2>
          <span className="text-xs font-mono text-slate-400">Shared State Pipeline · 6 steps</span>
        </div>
        <div className="divide-y divide-slate-800/70">
          {report.agent_trace.map((step) => (
            <div key={step.agent_id} className="p-4 flex flex-col md:flex-row gap-4 justify-between">
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="font-mono text-xs text-cyan-300 font-semibold">
                    [{step.step_index}/6] {step.agent_id}
                  </span>
                  <span className="text-sm font-semibold text-slate-100">{step.agent_name}</span>
                  <span className="text-xs text-slate-400">· {step.role}</span>
                </div>
                <ul className="text-xs text-slate-300 space-y-1 list-disc pl-4">
                  {step.observations.map((obs, idx) => (
                    <li key={idx}>{obs}</li>
                  ))}
                </ul>
                <div className="text-xs text-slate-400 mt-2">
                  Handoff: <span className="text-slate-200">{step.handoff_summary}</span>
                </div>
              </div>

              <div className="md:w-56 shrink-0 flex flex-col items-start md:items-end justify-between text-xs font-mono">
                <span className={step.grounding_verified ? 'text-emerald-400' : 'text-rose-400'}>
                  {step.grounding_verified ? 'GROUNDING VERIFIED' : 'GROUNDING FAILED'}
                </span>
                <div className="text-[11px] text-slate-400 md:text-right mt-2">
                  Tools: {step.tools_invoked.join(', ')}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">{step.execution_ms.toFixed(2)} ms</div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
