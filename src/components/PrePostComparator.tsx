import { useState } from 'react';
import type { DamageAssessmentReport } from '../engine/damageAssessment';

interface PrePostComparatorProps {
  report: DamageAssessmentReport;
}

export function PrePostComparator({ report }: PrePostComparatorProps) {
  const [swipePct, setSwipePct] = useState(55);
  const [selectedZoneId, setSelectedZoneId] = useState(
    report.zone_summaries[0]?.zone_id ?? 'Z-01'
  );

  const selectedZone =
    report.zone_summaries.find((z) => z.zone_id === selectedZoneId) ??
    report.zone_summaries[0];

  const zoneBuildings = report.building_assessments.filter(
    (b) => b.zone_id === selectedZone?.zone_id
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Pre/Post Split Orthophoto Comparator */}
        <div className="xl:col-span-7 border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Pre-Event vs. Post-Event Change Detection ({selectedZone?.zone_name})
              </h2>
              <p className="text-xs text-slate-400">
                Synthetic coastal orthophoto pair · Drag slider to compare structural edge loss and surge inundation
              </p>
            </div>
            <select
              value={selectedZoneId}
              onChange={(e) => setSelectedZoneId(e.target.value)}
              className="bg-[#0B0E14] border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200"
            >
              {report.zone_summaries.map((z) => (
                <option key={z.zone_id} value={z.zone_id}>
                  {z.zone_id} · {z.zone_name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative h-[340px] bg-[#0B0E14] overflow-hidden select-none">
            {/* Pre-disaster crisp urban grid */}
            <svg viewBox="0 0 800 340" className="w-full h-full block">
              <rect width="800" height="340" fill="#17242d" />
              <path d="M0 190 H800 M0 90 H800 M210 0 V340 M520 0 V340" stroke="#334155" strokeWidth="16" />
              <path d="M0 190 H800 M0 90 H800 M210 0 V340 M520 0 V340" stroke="#64748b" strokeWidth="1.5" strokeDasharray="8 8" />
              {zoneBuildings.map((b, i) => {
                const bx = 90 + (i % 4) * 165;
                const by = 45 + Math.floor(i / 4) * 145;
                return (
                  <g key={b.target_id}>
                    <rect x={bx} y={by} width="84" height="58" rx="3" fill="#475569" stroke="#94a3b8" strokeWidth="1.5" />
                    <text x={bx + 6} y={by + 18} fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">
                      {b.target_id} (Pre)
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Post-disaster clipped layer */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 0 0 ${swipePct}%)` }}
            >
              <svg viewBox="0 0 800 340" className="w-full h-full block">
                <rect width="800" height="340" fill="#0f1d28" />
                {/* Floodwater surge */}
                <path
                  d={`M0 ${250 - (selectedZone?.flooded_coverage_pct ?? 40)} Q 280 120, 520 175 T 800 130 L 800 340 L 0 340 Z`}
                  fill="rgba(6, 182, 212, 0.28)"
                />
                <path d="M0 190 H800 M0 90 H800 M210 0 V340 M520 0 V340" stroke="#1e293b" strokeWidth="16" />
                {zoneBuildings.map((b, i) => {
                  const bx = 90 + (i % 4) * 165;
                  const by = 45 + Math.floor(i / 4) * 145;
                  const fill =
                    b.predicted_damage === 'destroyed'
                      ? 'rgba(220, 38, 38, 0.55)'
                      : b.predicted_damage === 'major'
                      ? 'rgba(234, 88, 12, 0.52)'
                      : b.predicted_damage === 'minor'
                      ? 'rgba(217, 119, 6, 0.45)'
                      : 'rgba(22, 163, 74, 0.45)';
                  const stroke =
                    b.predicted_damage === 'destroyed'
                      ? '#EF4444'
                      : b.predicted_damage === 'major'
                      ? '#F97316'
                      : b.predicted_damage === 'minor'
                      ? '#F59E0B'
                      : '#22C55E';
                  return (
                    <g key={b.target_id}>
                      <rect
                        x={bx}
                        y={by}
                        width="84"
                        height="58"
                        rx="3"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth="2"
                        strokeDasharray={b.predicted_damage === 'destroyed' ? '5 3' : undefined}
                      />
                      <text x={bx + 6} y={by + 18} fill="#f8fafc" fontSize="10" fontFamily="JetBrains Mono">
                        {b.target_id}
                      </text>
                      <text x={bx + 6} y={by + 36} fill={stroke} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono">
                        {b.predicted_damage.toUpperCase()}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Split divider line */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 pointer-events-none"
              style={{ left: `${swipePct}%` }}
            />
            <div className="absolute top-3 left-3 px-2 py-1 bg-[#0B0E14]/85 border border-slate-700 rounded text-[11px] font-mono text-slate-200">
              PRE-EVENT BASELINE
            </div>
            <div className="absolute top-3 right-3 px-2 py-1 bg-[#0B0E14]/85 border border-slate-700 rounded text-[11px] font-mono text-cyan-300">
              POST-EVENT CHANGE MASK
            </div>
          </div>

          <div className="px-5 py-3 border-t border-slate-800 flex items-center gap-4 bg-[#0F141D]">
            <span className="text-xs text-slate-400 whitespace-nowrap">Pre / Post Split</span>
            <input
              type="range"
              min={5}
              max={95}
              value={swipePct}
              onChange={(e) => setSwipePct(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
            <span className="text-xs font-mono tabular-nums text-slate-300 w-12 text-right">
              {swipePct}%
            </span>
          </div>
        </div>

        {/* 4x4 Confusion Matrix & Per-Class F1 */}
        <div className="xl:col-span-5 border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              xBD 4-Class Confusion Matrix (Synthetic Eval)
            </h2>
            <span className="text-xs font-mono tabular-nums text-emerald-400">
              Macro-F1 {report.confusion_matrix.macro_f1.toFixed(3)} · Acc {(report.confusion_matrix.accuracy * 100).toFixed(1)}%
            </span>
          </div>

          <div className="p-4 overflow-x-auto">
            <table className="w-full text-xs text-center font-mono tabular-nums mb-4">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-left">GT \ Pred</th>
                  {report.confusion_matrix.labels.map((l) => (
                    <th key={l} className="py-2 px-2">
                      {l.replace('_', ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.confusion_matrix.matrix.map((row, ri) => (
                  <tr key={report.confusion_matrix.labels[ri]}>
                    <td className="py-2 text-left text-slate-300 font-sans">
                      {report.confusion_matrix.labels[ri]}
                    </td>
                    {row.map((val, ci) => (
                      <td
                        key={ci}
                        className={`py-2 px-2 ${
                          ri === ci && val > 0
                            ? 'text-cyan-300 font-semibold bg-cyan-950/30'
                            : val > 0
                            ? 'text-amber-300'
                            : 'text-slate-600'
                        }`}
                      >
                        {val}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            <table className="w-full text-xs font-mono tabular-nums border-t border-slate-800">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-left font-sans">Class</th>
                  <th className="py-2 text-right">Precision</th>
                  <th className="py-2 text-right">Recall</th>
                  <th className="py-2 text-right">F1</th>
                  <th className="py-2 text-right">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.confusion_matrix.labels.map((lbl) => {
                  const m = report.confusion_matrix.per_class[lbl];
                  return (
                    <tr key={lbl}>
                      <td className="py-1.5 text-left text-slate-200 font-sans">{lbl}</td>
                      <td className="py-1.5 text-right text-slate-300">{m.precision.toFixed(3)}</td>
                      <td className="py-1.5 text-right text-slate-300">{m.recall.toFixed(3)}</td>
                      <td className="py-1.5 text-right text-cyan-300">{m.f1.toFixed(3)}</td>
                      <td className="py-1.5 text-right text-slate-400">{m.support}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Zone-Level Damage Aggregation */}
      <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Zone-Level Pre/Post Damage & Flood Change Summary
          </h2>
          <span className="text-xs text-slate-400">{report.total_assessed_structures} structures evaluated</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Zone</th>
                <th className="px-4 py-2.5 font-medium text-right">No Dmg</th>
                <th className="px-4 py-2.5 font-medium text-right">Minor</th>
                <th className="px-4 py-2.5 font-medium text-right">Major</th>
                <th className="px-4 py-2.5 font-medium text-right">Destroyed</th>
                <th className="px-4 py-2.5 font-medium text-right">Severity Index</th>
                <th className="px-4 py-2.5 font-medium text-right">Edge Loss</th>
                <th className="px-4 py-2.5 font-medium text-right">Flood Proxy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
              {report.zone_summaries.map((z) => (
                <tr key={z.zone_id}>
                  <td className="px-4 py-2.5 font-sans font-medium text-slate-100">
                    {z.zone_id} · {z.zone_name}
                  </td>
                  <td className="px-4 py-2.5 text-right text-emerald-400">{z.counts.no_damage}</td>
                  <td className="px-4 py-2.5 text-right text-amber-400">{z.counts.minor}</td>
                  <td className="px-4 py-2.5 text-right text-orange-400">{z.counts.major}</td>
                  <td className="px-4 py-2.5 text-right text-rose-400">{z.counts.destroyed}</td>
                  <td className="px-4 py-2.5 text-right text-slate-100">{z.severity_index.toFixed(3)}</td>
                  <td className="px-4 py-2.5 text-right text-slate-300">{z.mean_edge_loss_pct.toFixed(1)}%</td>
                  <td className="px-4 py-2.5 text-right text-cyan-300">{z.flooded_coverage_pct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
